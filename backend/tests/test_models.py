import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from metups.db.models import Base, Job, Meeting, MeetingParticipant, Segment, SpeakerCluster, User, VoiceProfile

EXPECTED_TABLES = {
    "users", "auth_sessions", "voice_profiles", "meetings", "meeting_participants", "jobs",
    "speaker_clusters", "segments", "summaries", "action_items", "chat_sessions", "chat_messages", "app_settings",
}


def test_all_tables_exist(db):
    names = {r[0] for r in db.execute(text("select tablename from pg_tables where schemaname='public'"))}
    assert EXPECTED_TABLES <= names


def test_segment_vector_roundtrip(db, meeting):
    db.add(Segment(meeting_id=meeting.id, start_s=0, end_s=1, text="halo", embedding=[0.1] * 1024))
    db.flush()
    assert db.scalar(select(func.count()).select_from(Segment)) == 1
    stored = list(db.scalar(select(Segment.embedding)))
    assert len(stored) == 1024 and stored[0] == pytest.approx(0.1)


def test_segment_embedding_is_optional_and_cluster_links(db, meeting):
    c = SpeakerCluster(meeting_id=meeting.id, label="Pembicara 1")
    db.add(c)
    db.flush()
    db.add(Segment(meeting_id=meeting.id, cluster_id=c.id, start_s=0, end_s=2, text="tanpa embedding"))
    db.flush()
    assert db.scalar(select(Segment.embedding)) is None


def test_voice_profile_embedding_is_plain_float_array(db, user):
    db.add(VoiceProfile(user_id=user.id, embedding=[0.25, -0.5, 1.0], sample_count=1))
    db.flush()
    assert db.scalar(select(VoiceProfile.embedding)) == [0.25, -0.5, 1.0]


def test_meeting_defaults_and_participants_relationship(db, meeting, user):
    assert meeting.status == "uploading" and meeting.audio_deleted_at is None
    meeting.participants.append(MeetingParticipant(user_id=user.id))
    db.flush()
    assert {p.user_id for p in meeting.participants} == {user.id}


def test_job_defaults_and_meeting_relationship(db, meeting):
    j = Job(meeting_id=meeting.id)
    db.add(j)
    db.flush()
    assert (j.kind, j.state, j.attempts, j.progress, j.stage) == ("process", "queued", 0, 0.0, None)
    assert j.meeting.id == meeting.id


@pytest.mark.parametrize(
    "make",
    [
        lambda meeting, user: Meeting(title="x", started_at=meeting.started_at, created_by=user.id, status="basi"),
        lambda meeting, user: Job(meeting_id=meeting.id, state="basi"),
        lambda meeting, user: User(email="a@b.test", name="A", password_hash="x", role="superuser"),
    ],
    ids=["meeting.status", "job.state", "user.role"],
)
def test_enum_columns_reject_unknown_values(db, meeting, user, make):
    db.add(make(meeting, user))
    with pytest.raises(IntegrityError):
        db.flush()


def test_user_email_is_unique(db, user):
    db.add(User(email=user.email, name="Kembar", password_hash="x", role="member"))
    with pytest.raises(IntegrityError):
        db.flush()


def test_deleting_meeting_removes_its_children(db, meeting, user):
    meeting.participants.append(MeetingParticipant(user_id=user.id))
    db.add_all([Job(meeting_id=meeting.id), Segment(meeting_id=meeting.id, start_s=0, end_s=1, text="a")])
    db.flush()
    db.execute(text("delete from meetings where id = :i"), {"i": meeting.id})
    for table in ("jobs", "segments", "meeting_participants"):
        assert db.scalar(text(f"select count(*) from {table}")) == 0


def test_migration_matches_models(engine):
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == []
