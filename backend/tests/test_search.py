import math
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import Segment, SpeakerCluster
from metups.pipeline.stages import EmbedStage, StageContext, default_stages
from metups.providers import Providers
from metups.providers.embeddings import HashingTextEmbedder, get_text_embedder
from metups.providers.fakes import FakeASR, FakeDiarizer, FakeTextEmbedder
from metups.services import search as search_mod
from metups.services.meetings import create_meeting
from metups.services.search import SegmentHit, search_segments

MON = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # Senin 14-12-2026 10:00 WIB
MON_NIGHT = datetime(2026, 12, 14, 17, 30, tzinfo=UTC)  # Selasa 15-12-2026 00:30 WIB
DIM = 1024


def axis(i: int) -> list[float]:
    v = [0.0] * DIM
    v[i] = 1.0
    return v


class OrthogonalEmbedder:
    """Setiap teks mendapat sumbu sendiri: kemiripan vektor selalu nol, jadi hanya kata kunci yang bisa menemukan sesuatu."""

    def __init__(self):
        self.n = 0

    def embed_texts(self, texts):
        out = []
        for _ in texts:
            self.n += 1
            out.append(axis(self.n % DIM))
        return out


class BrokenEmbedder:
    def embed_texts(self, texts):
        raise RuntimeError("model tak termuat")


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def add_meeting(db, owner, title, started_at, texts, participants=(), embedder=None):
    """Rapat dengan satu segmen per teks; bila `embedder` diberikan, segmen langsung berindeks."""
    m = create_meeting(db, owner, title, started_at, [p.id for p in participants])
    cluster = SpeakerCluster(meeting_id=m.id, label="Pembicara 1", user_id=owner.id)
    db.add(cluster)
    db.flush()
    vectors = embedder.embed_texts(texts) if embedder else [None] * len(texts)
    segs = [
        Segment(meeting_id=m.id, cluster_id=cluster.id, start_s=i * 5.0, end_s=i * 5.0 + 4, text=t, embedding=vectors[i])
        for i, t in enumerate(texts)
    ]
    db.add_all(segs)
    db.flush()
    m.segs = segs
    return m


# --- HashingTextEmbedder -----------------------------------------------------------------------

def cos(a, b):
    return sum(x * y for x, y in zip(a, b))


def test_hashing_embedder_gives_unit_vectors_of_the_schema_dimension():
    (v,) = HashingTextEmbedder().embed_texts(["Kita rilis hari Jumat"])
    assert len(v) == DIM and math.isclose(cos(v, v), 1.0, rel_tol=1e-9)


def test_hashing_embedder_is_deterministic_and_prefers_shared_words():
    e = HashingTextEmbedder()
    a, a2, near, far = e.embed_texts(["rilis hari Jumat", "rilis hari Jumat", "jadwal rilis Jumat depan", "kuota server uji"])
    assert a == a2
    assert cos(a, near) > cos(a, far)


def test_hashing_embedder_ignores_case_and_punctuation():
    a, b = HashingTextEmbedder().embed_texts(["Rilis, Jumat!", "rilis jumat"])
    assert math.isclose(cos(a, b), 1.0, rel_tol=1e-9)


def test_hashing_embedder_text_without_words_gives_a_zero_vector_not_nan():
    (v,) = HashingTextEmbedder().embed_texts(["... ?!"])
    assert not any(math.isnan(x) for x in v) and not any(v)


def test_demo_mode_has_a_text_embedder_and_real_mode_without_the_model_has_none():
    assert isinstance(get_text_embedder(get_settings().model_copy(update={"providers_mode": "demo"})), HashingTextEmbedder)
    assert get_text_embedder(get_settings().model_copy(update={"providers_mode": "real"})) is None  # bge-m3 tak terpasang di lingkungan ini


# --- search_segments ----------------------------------------------------------------------------

def test_search_never_returns_invisible_meeting(db, member, other_member):
    add_meeting(db, other_member, "Anggaran Q1", MON, ["Usulan anggaran naik sepuluh persen"])
    assert search_segments(db, member, "anggaran", None, None, embedder=None) == []
    assert len(search_segments(db, other_member, "anggaran", None, None, embedder=None)) == 1  # kontrol: tesnya memang bisa menemukan


def test_search_invisible_even_when_the_vector_matches_exactly(db, member, other_member):
    e = FakeTextEmbedder({"anggaran": axis(3), "Usulan dana tahunan": axis(3)})
    add_meeting(db, other_member, "Rahasia", MON, ["Usulan dana tahunan"], embedder=e)
    assert search_segments(db, member, "anggaran", None, None, embedder=e) == []


def test_admin_sees_every_meeting_member_only_their_own(db, member, other_member, admin):
    add_meeting(db, other_member, "Q1", MON, ["kuota server"])
    assert len(search_segments(db, admin, "kuota", None, None, embedder=None)) == 1
    assert search_segments(db, member, "kuota", None, None, embedder=None) == []


def test_search_respects_date_range_in_jakarta_time(db, member):
    a = add_meeting(db, member, "Senin pagi", MON, ["rilis hari Jumat"])
    b = add_meeting(db, member, "Selasa dini hari", MON_NIGHT, ["rilis hari Jumat juga"])
    monday = search_segments(db, member, "rilis", date(2026, 12, 14), date(2026, 12, 14), embedder=None)
    assert {h.meeting_id for h in monday} == {a.id}
    tuesday = search_segments(db, member, "rilis", date(2026, 12, 15), date(2026, 12, 15), embedder=None)
    assert {h.meeting_id for h in tuesday} == {b.id}  # 17:30 UTC sudah hari berikutnya di Jakarta
    both = search_segments(db, member, "rilis", date(2026, 12, 14), date(2026, 12, 15), embedder=None)
    assert {h.meeting_id for h in both} == {a.id, b.id}
    assert search_segments(db, member, "rilis", date(2026, 12, 16), None, embedder=None) == []
    assert {h.meeting_id for h in search_segments(db, member, "rilis", None, date(2026, 12, 14), embedder=None)} == {a.id}


def test_keyword_match_found_even_if_vector_weak(db, member):
    e = OrthogonalEmbedder()
    add_meeting(db, member, "Server", MON, ["Naikkan kuota server uji", "Kita makan siang dulu"], embedder=e)
    hits = search_segments(db, member, "kuota", None, None, embedder=e)
    assert [h.text for h in hits] == ["Naikkan kuota server uji"]


def test_vector_match_found_without_any_shared_word(db, member):
    e = FakeTextEmbedder({"jadwal peluncuran": axis(7), "Kita rilis hari Jumat": axis(7), "Kita makan siang": axis(9)})
    add_meeting(db, member, "Rilis", MON, ["Kita rilis hari Jumat", "Kita makan siang"], embedder=e)
    hits = search_segments(db, member, "jadwal peluncuran", None, None, embedder=e)
    assert [h.text for h in hits] == ["Kita rilis hari Jumat"]


def test_hit_with_both_signals_outranks_hits_with_one(db, member):
    e = FakeTextEmbedder({"kuota server": axis(1), "kuota server naik": axis(1), "kuota lain": axis(2), "aset server": axis(1)})
    add_meeting(db, member, "Campur", MON, ["kuota lain", "aset server", "kuota server naik"], embedder=e)
    hits = search_segments(db, member, "kuota server", None, None, embedder=e)
    assert hits[0].text == "kuota server naik"
    assert hits[0].score > hits[1].score >= hits[-1].score


def test_empty_index_returns_empty(db, member):
    assert search_segments(db, member, "apa saja", None, None, embedder=OrthogonalEmbedder()) == []


def test_blank_query_returns_empty_without_calling_the_embedder(db, member):
    e = FakeTextEmbedder({})
    add_meeting(db, member, "X", MON, ["apa pun"])
    assert search_segments(db, member, "   ", None, None, embedder=e) == []
    assert e.calls == []


def test_segments_without_a_vector_are_still_found_by_keyword(db, member):
    add_meeting(db, member, "Belum diindeks", MON, ["Naikkan kuota server uji"])  # embedding NULL
    hits = search_segments(db, member, "kuota", None, None, embedder=OrthogonalEmbedder())
    assert [h.text for h in hits] == ["Naikkan kuota server uji"]


def test_no_embedder_means_keyword_only(db, member, monkeypatch):
    monkeypatch.setattr(search_mod, "get_text_embedder", lambda settings: None)
    add_meeting(db, member, "X", MON, ["Naikkan kuota server uji"])
    assert len(search_segments(db, member, "kuota", None, None)) == 1


def test_a_failing_embedder_degrades_to_keyword_instead_of_failing_the_question(db, member):
    add_meeting(db, member, "X", MON, ["Naikkan kuota server uji"])
    assert len(search_segments(db, member, "kuota", None, None, embedder=BrokenEmbedder())) == 1


def test_keywords_match_whole_words_only(db, member):
    add_meeting(db, member, "X", MON, ["Kabarnya baik", "Apa kabar tim", "Kabar_lama arsip"])
    hits = search_segments(db, member, "kabar", None, None, embedder=None)
    assert [h.text for h in hits] == ["Apa kabar tim"]  # "Kabarnya" dan "Kabar_lama" adalah kata lain


def test_filler_words_alone_do_not_match_everything(db, member):
    add_meeting(db, member, "X", MON, ["Siapa yang hadir", "Apa kabar tim"])
    assert search_segments(db, member, "apa yang", None, None, embedder=None) == []


def test_like_wildcards_in_the_query_are_literal(db, member):
    add_meeting(db, member, "X", MON, ["Diskon 100% habis", "Rapat biasa saja"])
    assert [h.text for h in search_segments(db, member, "100%", None, None, embedder=None)] == ["Diskon 100% habis"]
    assert search_segments(db, member, "%", None, None, embedder=None) == []
    assert search_segments(db, member, "(", None, None, embedder=None) == []  # tanda regex tak membuat kueri error


def test_limit_caps_results_best_first(db, member):
    add_meeting(db, member, "X", MON, [f"kuota nomor {i}" for i in range(12)])
    hits = search_segments(db, member, "kuota", None, None, embedder=None, limit=5)
    assert len(hits) == 5
    assert len(search_segments(db, member, "kuota", None, None, embedder=None)) == 8  # bawaan 8


def test_hit_carries_what_comi_needs_to_cite(db, member):
    m = add_meeting(db, member, "Sinkron mingguan", MON, ["Naikkan kuota", "kuota server uji"])
    (first, *_) = search_segments(db, member, "kuota server", None, None, embedder=None)
    assert isinstance(first, SegmentHit)
    assert (first.segment_id, first.meeting_id, first.meeting_title, first.start_s) == (m.segs[1].id, m.id, "Sinkron mingguan", 5.0)
    assert first.speaker_label == member.name  # nama anggota, bukan "Pembicara 1"
    assert 0 < first.score <= 1


def test_speaker_label_falls_back_to_cluster_label_then_to_unknown(db, member):
    m = create_meeting(db, member, "X", MON, [])
    anon = SpeakerCluster(meeting_id=m.id, label="Pembicara 2")
    db.add(anon)
    db.flush()
    db.add_all([Segment(meeting_id=m.id, cluster_id=anon.id, start_s=0, end_s=1, text="kuota satu"), Segment(meeting_id=m.id, cluster_id=None, start_s=2, end_s=3, text="kuota dua")])
    db.flush()
    labels = {h.text: h.speaker_label for h in search_segments(db, member, "kuota", None, None, embedder=None)}
    assert labels == {"kuota satu": "Pembicara 2", "kuota dua": "Pembicara tak dikenal"}


# --- EmbedStage ---------------------------------------------------------------------------------

def ctx_for(db, meeting, embedder, tmp_path):
    return StageContext(db=db, meeting=meeting, workdir=tmp_path, settings=get_settings(), providers=Providers(asr=FakeASR([]), diarizer=FakeDiarizer([]), text_embedder=embedder))


def vector_of(db, seg):
    db.refresh(seg)
    return seg.embedding


def test_embed_stage_stores_a_vector_for_every_segment(db, member, tmp_path):
    m = add_meeting(db, member, "X", MON, ["satu dua", "tiga empat"])
    EmbedStage().run(ctx_for(db, m, HashingTextEmbedder(), tmp_path))
    assert all(vector_of(db, s) is not None and len(vector_of(db, s)) == DIM for s in m.segs)


def test_embed_stage_is_idempotent_and_refreshes_changed_text(db, member, tmp_path):
    m = add_meeting(db, member, "X", MON, ["satu dua"])
    stage = EmbedStage()
    stage.run(ctx_for(db, m, HashingTextEmbedder(), tmp_path))
    first = list(vector_of(db, m.segs[0]))
    m.segs[0].text = "tiga empat"
    stage.run(ctx_for(db, m, HashingTextEmbedder(), tmp_path))
    assert list(vector_of(db, m.segs[0])) != first
    assert db.scalar(select(Segment.id).where(Segment.meeting_id == m.id)) == m.segs[0].id  # tak ada baris ganda


def test_embed_stage_sends_texts_in_batches(db, member, tmp_path):
    m = add_meeting(db, member, "X", MON, [f"ucapan {i}" for i in range(150)])
    fake = FakeTextEmbedder({})
    EmbedStage().run(ctx_for(db, m, fake, tmp_path))
    assert [len(c) for c in fake.calls] == [64, 64, 22]


def test_embed_stage_leaves_wordless_segments_unindexed(db, member, tmp_path):
    m = add_meeting(db, member, "X", MON, ["... ?!", "ada kata"])
    EmbedStage().run(ctx_for(db, m, HashingTextEmbedder(), tmp_path))
    assert vector_of(db, m.segs[0]) is None and vector_of(db, m.segs[1]) is not None


def test_embed_stage_without_a_text_embedder_skips_instead_of_failing_the_meeting(db, member, tmp_path, monkeypatch):
    monkeypatch.setattr("metups.pipeline.stages.get_text_embedder", lambda settings: None)
    m = add_meeting(db, member, "X", MON, ["satu dua"])
    EmbedStage().run(ctx_for(db, m, None, tmp_path))
    assert vector_of(db, m.segs[0]) is None


def test_embed_stage_failure_is_a_stage_error_not_silence(db, member, tmp_path):
    m = add_meeting(db, member, "X", MON, ["satu dua"])
    with pytest.raises(RuntimeError, match="model tak termuat"):
        EmbedStage().run(ctx_for(db, m, BrokenEmbedder(), tmp_path))


def test_embed_runs_before_summarize_so_an_llm_outage_does_not_lose_the_index(db, member):
    names = [s.name for s in default_stages()]
    assert names.index("identify") < names.index("embed") < names.index("summarize")
    assert [s.max_attempts for s in default_stages() if s.name == "embed"] == [3]  # tahap non-LLM
