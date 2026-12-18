import json
import logging
import os
import subprocess
import wave
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Protocol

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from metups.config import Settings
from metups.db.models import ActionItem, Meeting, MeetingParticipant, Segment, SpeakerCluster, Summary, VoiceProfile
from metups.media import ffmpeg_to_wav
from metups.pipeline.align import KeptSpeaker, assign_clusters, carry_over_names
from metups.providers.base import AsrSegment, Turn
from metups.providers.embeddings import get_text_embedder
from metups.services.asr_settings import effective as effective_asr
from metups.services.settings import get_llm_client
from metups.services.summary import summarize_meeting
from metups.voicematch import best_match, mean_unit


log = logging.getLogger(__name__)
EMBED_BATCH = 64
KEEP_FILE = "keep.json"  # ditulis API saat proses ulang; dibaca AlignStage


@dataclass
class StageContext:
    db: Session
    meeting: Meeting
    workdir: Path  # data_dir/work/{meeting_id}; dibersihkan setelah job selesai, dipertahankan bila gagal agar bisa dilanjutkan
    settings: Settings
    providers: Any = None


class Stage(Protocol):
    """Satu langkah pipeline. `run` harus idempoten: ia bisa dijalankan ulang setelah gagal atau setelah proses mati."""

    name: str
    max_attempts: int  # 3 untuk tahap non-LLM, 2 untuk tahap LLM

    def run(self, ctx: StageContext) -> None: ...


class ConvertStage:
    """Mengubah audio unggahan apa pun menjadi WAV 16 kHz mono PCM di folder kerja, masukan bagi ASR dan diarization."""

    name = "convert"
    max_attempts = 3
    TIMEOUT_S = 3600
    SESSION_GAP_S = 1.0  # selisih durasi dekode terhadap ffprobe yang dianggap sesi tambahan (bukan pembulatan)

    def run(self, ctx: StageContext) -> None:
        if not ctx.meeting.audio_path:
            raise FileNotFoundError("Rapat ini tidak punya berkas audio.")
        source = ctx.settings.data_dir / ctx.meeting.audio_path
        if not source.is_file():
            raise FileNotFoundError(f"Berkas audio rapat tidak ditemukan: {ctx.meeting.audio_path}")
        wav = ctx.workdir / "audio.wav"
        ffmpeg_to_wav(source, wav, timeout=self.TIMEOUT_S)
        with wave.open(str(wav), "rb") as w:  # sumber kebenaran durasi: ffprobe hanya melihat sesi pertama pada rekaman WebM yang disambung
            seconds = round(w.getnframes() / w.getframerate(), 4)
        probed, ctx.meeting.duration_s = ctx.meeting.duration_s, seconds
        if ctx.meeting.audio_mime == "audio/webm" and probed is not None and seconds - probed > self.SESSION_GAP_S:
            self._join_sessions(ctx, source, wav)

    def _join_sessions(self, ctx: StageContext, source: Path, wav: Path) -> None:
        """Rekaman yang dilanjutkan = beberapa sesi WebM yang disambung. ffmpeg mendekode semuanya, tetapi peramban memutarnya hanya sampai
        sesi pertama dan tak bisa digeser melewatinya (terukur di Chromium). Dikodekan ulang dari WAV hasil dekode (bukan dari berkas
        sambungan: stempel waktu sesi kedua mulai dari nol lagi dan ffmpeg membuang bagian itu saat menyalin ke WebM) menjadi satu WebM
        utuh; berkas lama dihapus setelah basis data menunjuk yang baru. Suara 16 kHz mono cukup untuk rapat."""
        target = source.with_name("original.webm")
        tmp = target.with_name("original.tmp")
        r = subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-protocol_whitelist", "file", "-i", str(wav), "-c:a", "libopus", "-b:a", "32k", "-f", "webm", str(tmp)],
            capture_output=True, text=True, timeout=self.TIMEOUT_S, check=False,
        )
        if r.returncode != 0:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f"ffmpeg gagal menyatukan sesi rekaman: {r.stderr.strip()[-300:]}")
        os.replace(tmp, target)
        ctx.meeting.audio_path = target.relative_to(ctx.settings.data_dir).as_posix()
        ctx.meeting.audio_mime = "audio/webm"
        ctx.db.commit()
        source.unlink(missing_ok=True)


def _wav(ctx: StageContext) -> Path:
    wav = ctx.workdir / "audio.wav"
    if not wav.is_file():
        raise FileNotFoundError("audio.wav belum ada di folder kerja; tahap convert harus selesai lebih dulu.")
    return wav


def _providers(ctx: StageContext) -> Any:
    if ctx.providers is None:
        raise RuntimeError("Penyedia ASR/diarization tidak diberikan pada tahap ini.")
    return ctx.providers


def _write_json(path: Path, data: Any) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


class TranscribeStage:
    """Audio -> segmen teks bertanda waktu. Hasil antara disimpan di folder kerja agar tahap lain bisa diulang tanpa menghitung ulang."""

    name = "transcribe"
    max_attempts = 3

    def run(self, ctx: StageContext) -> None:
        asr = _providers(ctx).asr
        if hasattr(asr, "configure"):  # pilihan model oleh admin (S17); penyedia demo dan tiruan tak punya
            asr.configure(*effective_asr(ctx.db, ctx.settings))
        segments = asr.transcribe(_wav(ctx), ctx.meeting.language)
        ctx.meeting.detected_language = getattr(asr, "last_language", None)  # penyedia lama tanpa atribut ini: kosong
        _write_json(ctx.workdir / "asr.json", [asdict(s) for s in segments])


class DiarizeStage:
    """Audio -> giliran bicara per pembicara anonim."""

    name = "diarize"
    max_attempts = 3

    def run(self, ctx: StageContext) -> None:
        turns = _providers(ctx).diarizer.diarize(_wav(ctx))
        _write_json(ctx.workdir / "turns.json", [asdict(t) for t in turns])


class AlignStage:
    """Menggabungkan teks dan giliran bicara menjadi `Segment` dan `SpeakerCluster` ("Pembicara N" menurut kemunculan pertama).
    Idempoten: hasil sebelumnya untuk rapat ini dihapus lebih dulu, termasuk rekap dan tugas lama karena kutipannya menunjuk
    segmen yang diganti. Pada proses ulang dengan `keep.json` (dari API), nama pembicara lama diwariskan lewat tumpang tindih waktu."""

    name = "align"
    max_attempts = 3

    def run(self, ctx: StageContext) -> None:
        asr = [AsrSegment(**d) for d in json.loads((ctx.workdir / "asr.json").read_text(encoding="utf-8"))]
        turns = [Turn(**d) for d in json.loads((ctx.workdir / "turns.json").read_text(encoding="utf-8"))]
        cleaned = [
            AsrSegment(max(0.0, s.start_s), max(s.start_s, s.end_s, 0.0), s.text.strip()) for s in asr if s.text.strip()
        ]
        cleaned.sort(key=lambda s: (s.start_s, s.end_s))
        assigned = assign_clusters(cleaned, turns)

        mid = ctx.meeting.id
        ctx.db.execute(delete(Summary).where(Summary.meeting_id == mid))
        ctx.db.execute(delete(ActionItem).where(ActionItem.meeting_id == mid))
        ctx.db.execute(delete(Segment).where(Segment.meeting_id == mid))
        ctx.db.execute(delete(SpeakerCluster).where(SpeakerCluster.meeting_id == mid))

        clusters: dict[str, SpeakerCluster] = {}
        for _, speaker in assigned:
            if speaker is not None and speaker not in clusters:
                clusters[speaker] = SpeakerCluster(meeting_id=mid, label=f"Pembicara {len(clusters) + 1}")
                ctx.db.add(clusters[speaker])
        ctx.db.flush()
        self._restore_names(ctx, assigned, clusters)

        for seg, speaker in assigned:
            ctx.db.add(
                Segment(
                    meeting_id=mid,
                    cluster_id=clusters[speaker].id if speaker is not None else None,
                    start_s=seg.start_s,
                    end_s=seg.end_s,
                    text=seg.text,
                )
            )
        ctx.db.flush()


    @staticmethod
    def _restore_names(ctx: StageContext, assigned: list[tuple[AsrSegment, str | None]], clusters: dict[str, SpeakerCluster]) -> None:
        keep_file = ctx.workdir / KEEP_FILE
        if not keep_file.is_file():
            return
        kept = [KeptSpeaker(k["label"], k["user_id"], tuple((s, e) for s, e in k["spans"])) for k in json.loads(keep_file.read_text(encoding="utf-8"))]
        fresh: dict[str, list[tuple[float, float]]] = {}
        for seg, speaker in assigned:
            if speaker is not None:
                fresh.setdefault(speaker, []).append((seg.start_s, seg.end_s))
        participants = set(ctx.db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == ctx.meeting.id)))
        for key, old in carry_over_names(kept, fresh).items():
            clusters[key].label = old.label
            clusters[key].user_id = old.user_id if old.user_id in participants else None  # peserta yang sudah dilepas: label tetap, identitas tidak


class IdentifyStage:
    """Mencocokkan tiap klaster pembicara dengan voice print peserta rapat ini (hanya mereka). Klaster yang sudah punya
    `user_id` (koreksi manual) tidak disentuh, dan satu orang tidak diberikan ke dua klaster: skor terbaik menang."""

    name = "identify"
    max_attempts = 3
    MAX_SEGMENTS = 15  # per klaster; yang terpanjang dulu
    MIN_SEGMENT_S = 1.0  # disukai
    MIN_EMBED_S = 0.5  # batas keras: jendela lebih pendek bukan suara yang bisa dicocokkan dan menimbulkan galat pada pengenal

    def run(self, ctx: StageContext) -> None:
        mid = ctx.meeting.id
        profiles = {
            p.user_id: list(p.embedding)
            for p in ctx.db.scalars(
                select(VoiceProfile)
                .join(MeetingParticipant, MeetingParticipant.user_id == VoiceProfile.user_id)
                .where(MeetingParticipant.meeting_id == mid)
            )
        }
        clusters = list(ctx.db.scalars(select(SpeakerCluster).where(SpeakerCluster.meeting_id == mid).order_by(SpeakerCluster.id)))
        todo = [c for c in clusters if c.user_id is None]
        if not profiles or not todo:
            return
        taken = {c.user_id for c in clusters if c.user_id is not None}
        providers = _providers(ctx)  # tak ada penyedia sama sekali = kesalahan pemrograman, tetap gagal keras
        try:
            embedder = providers.embedder
        except RuntimeError:
            embedder = None
        if embedder is None:  # mode nyata tanpa pyannote: pembicara tetap anonim dan bisa diberi nama manual; rapat tak boleh gagal karenanya
            log.warning("Rapat %s: pengenal suara tidak tersedia; pengenalan pembicara dilewati.", mid)
            return
        wav = _wav(ctx)

        found: list[tuple[float, int, SpeakerCluster]] = []
        for cluster in todo:
            segments = list(ctx.db.scalars(select(Segment).where(Segment.cluster_id == cluster.id)))
            long_enough = [s for s in segments if s.end_s - s.start_s >= self.MIN_EMBED_S]
            usable = [s for s in long_enough if s.end_s - s.start_s >= self.MIN_SEGMENT_S] or long_enough
            chosen = sorted(usable, key=lambda s: s.end_s - s.start_s, reverse=True)[: self.MAX_SEGMENTS]
            if not chosen:
                continue
            try:
                mean = mean_unit([embedder.embed(wav, s.start_s, s.end_s) for s in chosen])
            except Exception:  # noqa: BLE001 - satu klaster yang gagal dikenali tak boleh menghilangkan transkrip dan rekap seluruh rapat
                log.warning("Rapat %s: pengenalan suara klaster %s gagal; klaster dibiarkan tanpa nama.", mid, cluster.id, exc_info=True)
                continue
            if mean is None:
                continue
            match = best_match(mean, profiles, ctx.settings.voice_match_threshold, ctx.settings.voice_match_margin)
            if match:
                found.append((match[1], match[0], cluster))

        for score, user_id, cluster in sorted(found, key=lambda f: -f[0]):
            if user_id in taken:
                continue
            taken.add(user_id)
            cluster.user_id, cluster.match_score = user_id, score
        ctx.db.flush()


class EmbedStage:
    """Vektor teks tiap segmen untuk pencarian Comi. Tanpa penyedia embedding, tahap dilewati (pencarian jatuh ke kata kunci)
    agar rapat yang sudah punya transkrip dan rekap tidak gagal karenanya."""

    name = "embed"
    max_attempts = 3

    def run(self, ctx: StageContext) -> None:
        embedder = getattr(ctx.providers, "text_embedder", None) or get_text_embedder(ctx.settings)
        if embedder is None:
            log.warning("Rapat %s tidak diindeks: penyedia embedding teks tidak tersedia.", ctx.meeting.id)
            return
        segments = list(ctx.db.scalars(select(Segment).where(Segment.meeting_id == ctx.meeting.id).order_by(Segment.start_s, Segment.id)))
        for i in range(0, len(segments), EMBED_BATCH):
            chunk = segments[i : i + EMBED_BATCH]
            spoken = [s for s in chunk if s.text.strip()]
            vectors = embedder.embed_texts([s.text for s in spoken]) if spoken else []
            if len(vectors) != len(spoken):
                raise RuntimeError("Penyedia embedding mengembalikan jumlah vektor yang salah.")
            for s in chunk:
                s.embedding = None
            for s, v in zip(spoken, vectors):
                s.embedding = v if any(v) else None  # teks tanpa kata menghasilkan vektor nol: tak bisa dibandingkan, tak diindeks
        ctx.db.flush()


class SummarizeStage:
    """Rekap berkutipan dari transkrip lewat LLM. Gagal (LLM mati, JSON rusak) tidak menghapus transkrip; rekap bisa dibuat ulang."""

    name = "summarize"
    max_attempts = 2  # tahap LLM: dua percobaan

    def run(self, ctx: StageContext) -> None:
        llm = getattr(ctx.providers, "llm", None) or get_llm_client(ctx.db)
        summarize_meeting(ctx.db, llm, ctx.meeting.id)


def default_stages() -> list[Stage]:
    # embed sebelum summarize (spec menulis sebaliknya): tahap LLM paling mudah gagal, dan kegagalannya tak boleh menghilangkan indeks pencarian.
    return [ConvertStage(), TranscribeStage(), DiarizeStage(), AlignStage(), IdentifyStage(), EmbedStage(), SummarizeStage()]


def stages_for(kind: str) -> list[Stage]:
    """Tahap untuk jenis job: `summarize` hanya membuat ulang rekap; selain itu pemrosesan penuh."""
    return [SummarizeStage()] if kind == "summarize" else default_stages()
