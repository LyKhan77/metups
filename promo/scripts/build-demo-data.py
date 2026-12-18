"""Menyusun demo/demo.json dari keluaran pipeline sungguhan (rapat demo diproses di Docker): segmen, pembicara, ringkasan berkutip, dan jawaban Comi.
Tak ada teks yang dikarang; yang dilakukan hanya memilih, memotong kalimat panjang, dan menata ulang kunci supaya cocok dengan adegan video.
  python scripts/build-demo-data.py demo/m5.raw.json demo/chat-answer.sse demo/chat-notfound.sse"""
import json
import re
import sys
from datetime import datetime, timedelta

raw = json.load(open(sys.argv[1], encoding="utf-8"))
sse_found = open(sys.argv[2], encoding="utf-8").read()
sse_missing = open(sys.argv[3], encoding="utf-8").read()

clusters = raw["clusters"]  # urutan klaster = urutan pembicara di layar
first = lambda full: full.split()[0]
speakers = [first(c["user_name"]) for c in clusters]
cluster_index = {c["id"]: i for i, c in enumerate(clusters)}
mmss = lambda s: f"{int(s) // 60:02d}:{int(s) % 60:02d}"
segments = [{"id": s["id"], "speaker": cluster_index[s["cluster_id"]], "t": mmss(s["start_s"]), "text": s["text"]} for s in raw["segments"]]

content = raw["summary"]["content"]
by_id = {a["pic"]: a for a in content["action_items"]}
actions = [{"owner": first(a["pic"]), "text": a["teks"], "due": a["tenggat"], "cites": a["segment_ids"]} for a in content["action_items"] if a["pic"]]


def parse(sse):
    return [(e, json.loads(d)) for e, d in re.findall(r"event: (\w+)\ndata: (.*)", sse)]


ev = parse(sse_found)
text = "".join(d["text"] for e, d in ev if e == "delta")
first_bullet = next(b for b in text.split("\n") if b.strip().startswith("-"))
cites = [int(i) for i in re.findall(r"\[S(\d+)\]", first_bullet)]
plain = re.sub(r"\[S\d+\]", "", re.sub(r"\*\*", "", text))
bullets = [re.sub(r"\s+", " ", b.strip("- ").strip()).strip() for b in plain.split("\n") if b.strip().startswith("-")]
answer = re.sub(r"\s+([.,])", r"\1", bullets[0])  # butir pertama jawaban asli (keputusan); kalimat pembuka dan butir lain tidak dipakai
first_cites = []
for i in cites[:4]:
    if i not in first_cites:
        first_cites.append(i)
missing = [d for e, d in parse(sse_missing) if e == "notfound"][0]["message"]
missing_one = re.split(r'(?<=\.) ', missing)[0]  # kalimat pertama saja (jawaban asli mengulang dua kali untuk dua kata kunci)

meta_dt = datetime.strptime(raw["meeting"]["started_at"], "%Y-%m-%dT%H:%M:%SZ") + timedelta(hours=7)  # zona waktu tumpukan: Asia/Jakarta
out = {
    "title": raw["meeting"]["title"],
    "meta": f"{meta_dt:%a, %d %b} · {meta_dt:%H:%M} · {round(raw['meeting']['duration_s'] / 60)} min",
    "language": "English",
    "speakers": speakers,
    "segments": segments,
    "showcase": [49, 52, 55, 56],
    "summary": content["ringkasan"],
    "decisions": [{"text": k["teks"], "cites": k["segment_ids"]} for k in content["keputusan"]],
    "actions": actions,
    "open": [{"text": q["teks"].split(";")[0], "cites": q["segment_ids"]} for q in content["pertanyaan_terbuka"]],  # klausa pertama (sebelum ";")
    "comi": [
        {"q": "What did we decide about onboarding?", "answer": answer, "cites": first_cites, "found": True},
        {"q": "What's the Q3 budget?", "answer": missing_one, "cites": [], "found": False},
    ],
}
json.dump(out, open("demo/demo.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("ok", out["meta"], speakers, len(segments), "segmen;", len(actions), "tugas;", first_cites)
print("jawaban:", answer[:200])
print("tak ketemu:", missing_one)
