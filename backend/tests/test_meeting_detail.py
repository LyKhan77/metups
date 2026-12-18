from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import login

from metups.db.models import Meeting, Segment, SpeakerCluster
from metups.services.meetings import create_meeting

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


@pytest.fixture
def processed(db, member, other_member):
    """Rapat selesai dengan tiga segmen dan dua klaster (satu sudah dinamai)."""
    m = create_meeting(db, member, "Rapat selesai", NOW, [other_member.id])
    c1 = SpeakerCluster(meeting_id=m.id, label="Pembicara 1", user_id=member.id, match_score=0.71)
    c2 = SpeakerCluster(meeting_id=m.id, label="Pembicara 2")
    db.add_all([c1, c2])
    db.flush()
    db.add_all(
        [
            Segment(meeting_id=m.id, cluster_id=c2.id, start_s=5, end_s=9, text="kedua", embedding=[0.1] * 1024),
            Segment(meeting_id=m.id, cluster_id=c1.id, start_s=0, end_s=5, text="pertama"),
            Segment(meeting_id=m.id, cluster_id=None, start_s=9, end_s=12, text="ketiga"),
        ]
    )
    m.status, m.duration_s = "done", 12.0
    db.commit()
    return m


def test_detail_has_meeting_segments_clusters_and_empty_summary_slots(client, member, processed):
    d = as_user(client, member).get(f"/api/meetings/{processed.id}").json()
    assert set(d) == {"meeting", "segments", "clusters", "summary", "action_items"}
    assert d["meeting"]["id"] == processed.id and d["meeting"]["title"] == "Rapat selesai"
    assert d["summary"] is None and d["action_items"] == []


def test_segments_come_in_time_order_with_only_the_fields_the_ui_needs(client, member, processed):
    segs = as_user(client, member).get(f"/api/meetings/{processed.id}").json()["segments"]
    assert [s["text"] for s in segs] == ["pertama", "kedua", "ketiga"]
    assert all(set(s) == {"id", "cluster_id", "start_s", "end_s", "text"} for s in segs)  # tanpa embedding
    assert segs[2]["cluster_id"] is None


def test_clusters_carry_label_and_identified_person_without_email(client, member, processed):
    clusters = as_user(client, member).get(f"/api/meetings/{processed.id}").json()["clusters"]
    by_label = {c["label"]: c for c in clusters}
    assert set(by_label["Pembicara 1"]) == {"id", "label", "user_id", "user_name", "match_score"}
    assert by_label["Pembicara 1"]["user_name"] == "Member" and by_label["Pembicara 1"]["match_score"] == pytest.approx(0.71)
    assert by_label["Pembicara 2"]["user_id"] is None and by_label["Pembicara 2"]["user_name"] is None


def test_non_participant_gets_404_and_no_transcript(client, db, admin, processed):
    outsider = None  # pengguna ketiga yang bukan peserta
    from metups.db.models import User
    from metups.security.passwords import hash_password
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    r = as_user(client, outsider).get(f"/api/meetings/{processed.id}")
    assert r.status_code == 404 and "pertama" not in r.text
    assert as_user(client, admin).get(f"/api/meetings/{processed.id}").status_code == 200


def test_a_meeting_still_in_progress_has_empty_transcript(client, db, member):
    m = create_meeting(db, member, "Belum diproses", NOW, [])
    d = as_user(client, member).get(f"/api/meetings/{m.id}").json()
    assert d["segments"] == [] and d["clusters"] == [] and d["summary"] is None


def test_other_meetings_transcripts_do_not_leak_in(client, db, member, processed):
    other = create_meeting(db, member, "Lain", NOW, [])
    db.add(Segment(meeting_id=other.id, start_s=0, end_s=1, text="rahasia rapat lain"))
    db.commit()
    assert "rahasia rapat lain" not in as_user(client, member).get(f"/api/meetings/{processed.id}").text


@pytest.mark.parametrize(
    "audio_path, deleted, expected",
    [(None, None, False), ("audio/1/original.bin", None, True), ("audio/1/original.bin", NOW, False)],
)
def test_has_audio_reflects_presence_and_retention(client, db, member, audio_path, deleted, expected):
    m = create_meeting(db, member, "Audio", NOW, [])
    m.audio_path, m.audio_deleted_at = audio_path, deleted
    db.commit()
    assert as_user(client, member).get(f"/api/meetings/{m.id}").json()["meeting"]["has_audio"] is expected


def test_list_rows_also_report_has_audio(client, db, member):
    m = create_meeting(db, member, "Audio", NOW, [])
    m.audio_path = "audio/1/original.bin"
    db.commit()
    assert as_user(client, member).get("/api/meetings").json()[0]["has_audio"] is True
