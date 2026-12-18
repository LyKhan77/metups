from sqlalchemy import Select, select

from metups.db.models import Meeting, MeetingParticipant, User


def visible_meeting_ids(user: User) -> Select:
    """Satu-satunya aturan akses rapat: admin melihat semua, anggota hanya rapat tempat ia peserta.

    Dipakai API dan alat Comi; setiap kueri rapat wajib memfilter `Meeting.id.in_(visible_meeting_ids(user))`.
    """
    if user.role == "admin":
        return select(Meeting.id)
    return select(MeetingParticipant.meeting_id).where(MeetingParticipant.user_id == user.id)
