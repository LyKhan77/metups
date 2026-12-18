from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from helpers import login, make, recap
from sqlalchemy import event

from metups.db.models import SpeakerCluster, Summary, VoiceProfile

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # Senin 14 Des, 10:00 WIB


def at(days: int = 0, hours: int = 0) -> datetime:
    return T0 + timedelta(days=days, hours=hours)


def api(client, user) -> TestClient:
    other = TestClient(client.app)
    assert login(other, user).status_code == 200
    return other


def listing(client, user, **params):
    r = api(client, user).get("/api/meetings", params=params)
    assert r.status_code == 200, r.text
    return r.json(), int(r.headers["X-Total-Count"])


def titles(client, user, **params) -> list[str]:
    return [m["title"] for m in listing(client, user, **params)[0]]


# --- bentuk dan akses -----------------------------------------------------------------------------

def test_list_stays_an_array_with_the_old_fields_plus_new_ones_and_a_total(client, db, member):
    make(db, member, "Satu", at(), texts=["halo"])
    items, total = listing(client, member)
    assert total == 1 and isinstance(items, list)
    assert {"id", "title", "started_at", "duration_s", "status", "created_by", "has_audio", "participants"} <= set(items[0])
    assert {"recap", "decision_count", "task_count", "unnamed_speakers"} <= set(items[0])


def test_invisible_meetings_are_neither_listed_nor_counted_nor_found_by_their_transcript(client, db, member, other_member):
    make(db, member, "Milik member", at(), texts=["rencana anggaran rahasia"])
    make(db, other_member, "Rapat tim lain", at(1), texts=["anggaran rahasia tim lain", "anggaran lagi"])
    items, total = listing(client, member, q="anggaran")
    assert [m["title"] for m in items] == ["Milik member"] and total == 1
    assert listing(client, member)[1] == 1


def test_admin_sees_everything(client, db, admin, member, other_member):
    make(db, member, "A", at())
    make(db, other_member, "B", at(1))
    assert listing(client, admin)[1] >= 2


# --- saringan -------------------------------------------------------------------------------------

def test_status_filter_takes_several_values_and_rejects_unknown_ones(client, db, member):
    done = make(db, member, "Selesai", at())
    failed = make(db, member, "Gagal", at(1))
    failed.status = "failed"
    proc = make(db, member, "Diproses", at(2))
    proc.status = "processing"
    db.flush()
    assert set(titles(client, member, status=["done", "failed"])) == {"Selesai", "Gagal"}
    assert titles(client, member, status="processing") == ["Diproses"]
    assert api(client, member).get("/api/meetings", params={"status": "bukan-status"}).status_code == 422
    assert done.status == "done"


def test_mine_means_created_or_attended_and_differs_from_admin_visibility(client, db, admin, member):
    make(db, admin, "Dibuat admin", at())
    make(db, member, "Dibuat member, admin tak ikut", at(1))
    make(db, member, "Admin ikut", at(2), participants=[admin])
    assert set(titles(client, admin, mine="true")) == {"Dibuat admin", "Admin ikut"}
    assert {"Dibuat member, admin tak ikut"} <= set(titles(client, admin))


def test_participant_filter(client, db, admin, member, other_member):
    make(db, admin, "Dengan other", at(), participants=[other_member])
    make(db, admin, "Tanpa other", at(1))
    assert titles(client, admin, participant_id=other_member.id) == ["Dengan other"]


def enrol_someone(db, user):
    db.add(VoiceProfile(user_id=user.id, embedding=[0.1, 0.2], sample_count=1))
    db.flush()


def test_review_means_failed_or_has_an_unnamed_speaker(client, db, member):
    enrol_someone(db, member)
    make(db, member, "Beres", at())
    gagal = make(db, member, "Gagal", at(1))
    gagal.status = "failed"
    belum = make(db, member, "Belum dikenali", at(2))
    db.add(SpeakerCluster(meeting_id=belum.id, label="Pembicara 2", user_id=None))
    db.flush()
    assert set(titles(client, member, review="true")) == {"Gagal", "Belum dikenali"}
    assert listing(client, member, review="true")[1] == 2


def test_without_any_enrolled_voice_an_unnamed_speaker_is_not_a_reason_to_check(client, db, member):
    # Ruling 2026-12-16: tanpa satu pun suara terdaftar, sistem tak bisa mengenali siapa pun, jadi "belum dikenali" hanyalah derau.
    make(db, member, "Beres", at())
    gagal = make(db, member, "Gagal", at(1))
    gagal.status = "failed"
    belum = make(db, member, "Belum dikenali", at(2))
    db.add(SpeakerCluster(meeting_id=belum.id, label="Pembicara 2", user_id=None))
    db.flush()
    assert titles(client, member, review="true") == ["Gagal"]
    assert {x["title"]: x["unnamed_speakers"] for x in listing(client, member)[0]}["Belum dikenali"] == 0


def test_date_range_still_works_with_inclusive_end(client, db, member):
    make(db, member, "Senin", at())
    make(db, member, "Selasa", at(1))
    make(db, member, "Rabu", at(2))
    assert set(titles(client, member, **{"from": "2026-12-15", "to": "2026-12-15"})) == {"Selasa"}
    assert listing(client, member, **{"from": "2026-12-14", "to": "2026-12-15"})[1] == 2


# --- pencarian ------------------------------------------------------------------------------------

def test_q_matches_title_participant_name_and_transcript_case_insensitively_and_once(client, db, admin, member, other_member):
    make(db, member, "Anggaran Q1", at(), texts=["bahas dana"])
    make(db, member, "Sinkron", at(1), texts=["Anggaran onboarding naik", "ANGGARAN lagi", "anggaran ketiga"])
    make(db, member, "Dengan Other", at(2), participants=[other_member])
    make(db, member, "Tak terkait", at(3), texts=["cuaca cerah"])
    assert set(titles(client, admin, q="anggaran")) == {"Anggaran Q1", "Sinkron"}
    assert listing(client, admin, q="anggaran")[1] == 2  # tiga segmen cocok, tetap satu rapat
    assert "Dengan Other" in titles(client, admin, q="other")


@pytest.mark.parametrize("q", ["100%", "a_b", "x\\y"])
def test_q_treats_like_wildcards_literally(client, db, member, q):
    make(db, member, "Cocok literal", at(), texts=[f"angka {q} persis"])
    make(db, member, "Cocok liar", at(1), texts=["angka 100 persis", "aXb", "xzy"])
    assert titles(client, member, q=q) == ["Cocok literal"]


# --- urut, halaman, total -------------------------------------------------------------------------

def test_default_order_is_newest_first_and_sort_title_duration_status_work(client, db, member):
    a = make(db, member, "b-kedua", at())
    b = make(db, member, "A-pertama", at(1))
    c = make(db, member, "c-ketiga", at(2))
    a.duration_s, b.duration_s, c.duration_s = 600.0, None, 60.0
    c.status = "failed"
    db.flush()
    assert titles(client, member) == ["c-ketiga", "A-pertama", "b-kedua"]
    assert titles(client, member, sort="title", order="asc") == ["A-pertama", "b-kedua", "c-ketiga"]
    assert titles(client, member, sort="duration", order="desc") == ["b-kedua", "c-ketiga", "A-pertama"]  # tanpa durasi paling akhir
    assert titles(client, member, sort="duration", order="asc") == ["c-ketiga", "b-kedua", "A-pertama"]
    assert titles(client, member, sort="status", order="desc")[0] == "c-ketiga"  # "failed" setelah "done"
    assert titles(client, member, sort="status", order="asc")[-1] == "c-ketiga"
    assert api(client, member).get("/api/meetings", params={"sort": "warna"}).status_code == 422


def test_offset_limit_and_total_are_consistent(client, db, member):
    for i in range(5):
        make(db, member, f"R{i}", at(i))
    items, total = listing(client, member, limit=2, offset=2)
    assert total == 5 and [m["title"] for m in items] == ["R2", "R1"]
    assert titles(client, member, limit=2, offset=4) == ["R0"]
    assert listing(client, member, limit=2, offset=40) == ([], 5)
    assert api(client, member).get("/api/meetings", params={"offset": -1}).status_code == 422


# --- cuplikan dan hitungan ------------------------------------------------------------------------

def test_recap_counts_and_unnamed_speakers(client, db, member):
    enrol_someone(db, member)
    m = make(db, member, "Lengkap", at(), texts=["a", "b"], summary=recap, items=[("Kirim notulen", None, None, False, [0]), ("Balas risiko", None, None, True, [1])])
    db.add(SpeakerCluster(meeting_id=m.id, label="Pembicara 2", user_id=None))
    make(db, member, "Kosong", at(1))
    db.flush()
    by = {x["title"]: x for x in listing(client, member)[0]}
    assert by["Lengkap"]["recap"] == "Rilis digeser ke Jumat."
    assert (by["Lengkap"]["decision_count"], by["Lengkap"]["task_count"], by["Lengkap"]["unnamed_speakers"]) == (1, 2, 1)
    assert (by["Kosong"]["recap"], by["Kosong"]["decision_count"], by["Kosong"]["task_count"]) == (None, 0, 0)


def test_recap_comes_from_the_latest_version(client, db, member):
    m = make(db, member, "Dua versi", at(), texts=["a", "b"], summary=recap)
    new = recap(m.segs) | {"ringkasan": "Versi baru yang disunting."}
    db.add(Summary(meeting_id=m.id, version=2, json=new))
    db.flush()
    assert listing(client, member)[0][0]["recap"] == "Versi baru yang disunting."


def test_long_recap_is_cut_at_a_word_boundary_with_an_ellipsis(client, db, member):
    long = " ".join(["abcdefghij"] * 40)  # batas 200 jatuh di tengah kata (200 = 18 x 11 + 2)
    make(db, member, "Panjang", at(), texts=["a", "b"], summary=lambda segs: recap(segs) | {"ringkasan": long})
    got = listing(client, member)[0][0]["recap"]
    assert len(got) <= 201 and got.endswith("…") and not got.endswith(" …") and got[:-1].split(" ")[-1] == "abcdefghij"


# --- efisiensi ------------------------------------------------------------------------------------

def test_query_count_does_not_grow_with_the_number_of_meetings(client, db, member):
    cli = api(client, member)
    counter = {"n": 0}
    bind = db.get_bind()

    def count(*_a, **_k):
        counter["n"] += 1

    def measure() -> int:
        counter["n"] = 0
        event.listen(bind, "before_cursor_execute", count)
        try:
            assert cli.get("/api/meetings").status_code == 200
        finally:
            event.remove(bind, "before_cursor_execute", count)
        return counter["n"]

    for i in range(3):
        make(db, member, f"R{i}", at(i), texts=["x", "y"], summary=recap, items=[("t", None, None, False, [0])])
    few = measure()
    for i in range(3, 20):
        make(db, member, f"R{i}", at(i), texts=["x", "y"], summary=recap, items=[("t", None, None, False, [0])])
    assert measure() == few
