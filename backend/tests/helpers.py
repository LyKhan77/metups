from metups.db.models import ActionItem, Segment, SpeakerCluster, Summary
from metups.services.meetings import create_meeting

PASSWORD = "kata-sandi-aman-123"


def login(client, user, password: str = PASSWORD):
    return client.post("/api/auth/login", json={"email": user.email, "password": password})


def csrf_headers(client) -> dict[str, str]:
    """Header CSRF dari sesi yang sedang login (klien sungguhan mengambilnya dari /api/me)."""
    return {"X-CSRF-Token": client.get("/api/me").json()["csrf_token"]}


def create_user(client, **fields):
    body = {"email": "baru@example.test", "name": "Baru", "password": PASSWORD, "role": "member", **fields}
    return client.post("/api/admin/users", json=body, headers=csrf_headers(client))


def make(db, owner, title, started_at, texts=(), participants=(), summary=None, items=()):
    m = create_meeting(db, owner, title, started_at, [p.id for p in participants])
    cluster = SpeakerCluster(meeting_id=m.id, label="Pembicara 1", user_id=owner.id)
    db.add(cluster)
    db.flush()
    segs = [Segment(meeting_id=m.id, cluster_id=cluster.id, start_s=i * 5.0, end_s=i * 5.0 + 4, text=t) for i, t in enumerate(texts)]
    db.add_all(segs)
    db.flush()
    m.segs = segs
    m.status = "done"
    if summary:
        db.add(Summary(meeting_id=m.id, version=1, json=summary(segs) if callable(summary) else summary))
    for text, owner_user, due, done, src in items:
        db.add(ActionItem(meeting_id=m.id, text=text, owner_user_id=owner_user.id if owner_user else None, owner_label=owner_user.name if owner_user else None, due_date=due, done=done, source_segment_ids=[segs[i].id for i in src]))
    db.flush()
    return m


def recap(segs):
    return {
        "ringkasan": "Rilis digeser ke Jumat.",
        "topik": [{"judul": "Rilis", "mulai_s": 0, "akhir_s": 9}],
        "keputusan": [{"teks": "Rilis Jumat", "segment_ids": [segs[0].id]}],
        "action_items": [],
        "pertanyaan_terbuka": [{"teks": "Siapa menyetujui?", "segment_ids": [segs[1].id]}],
        "dibuang": 0,
    }
