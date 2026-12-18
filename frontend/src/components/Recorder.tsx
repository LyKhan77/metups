"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { ChunkUploader, type UploaderState } from "@/lib/chunkUploader";
import { formatTimer } from "@/lib/format";
import { captureSupport, captureNotice, micMessage } from "@/lib/mic";
import Button from "./Button";
import Icon from "./Icon";
import Tag from "./Tag";
import s from "./Recorder.module.css";
import { useT } from "@/i18n/provider";

const SLICE_MS = 10_000;
const BARS = 48;
const LEVEL_TICK_MS = 150;
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

type Phase = "idle" | "starting" | "recording" | "paused" | "finishing" | "done";

const retryable = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status === 408 || e.status === 429;

/** Rekam di browser: potongan ±10 detik diunggah selagi merekam, jadi rekaman tak hilang bila koneksi putus atau tab tertutup.
 * `startAt`: nomor potongan pertama; rekaman yang dilanjutkan memakai nomor setelah yang sudah ada di server (nomor yang sama akan menimpanya). */
export default function Recorder({ meetingId, startAt = 0, onFinished }: { meetingId: number; startAt?: number; onFinished: (meetingId: number) => void }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("idle");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [upload, setUpload] = useState<UploaderState>({ pending: 0, failed: false });
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const uploader = useRef<ChunkUploader | null>(null);
  const counter = useRef(0);
  const clock = useRef({ accumulated: 0, since: 0 });
  const audioCtx = useRef<AudioContext | null>(null);

  const support = captureSupport();
  const active = phase === "recording" || phase === "paused" || phase === "finishing" || upload.pending > 0;

  // Peringatan sebelum menutup tab selama merekam atau selama masih ada potongan yang belum terkirim.
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  // Koneksi pulih: lanjutkan potongan yang tertunda.
  useEffect(() => {
    if (!active) return;
    const resume = () => void uploader.current?.flush().catch(() => {});
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, [active]);

  // Penghitung waktu: hanya menghitung saat merekam (jeda tidak dihitung).
  useEffect(() => {
    if (phase !== "recording") return;
    const id = setInterval(() => setElapsedMs(clock.current.accumulated + (Date.now() - clock.current.since)), 250);
    return () => clearInterval(id);
  }, [phase]);

  const releaseDevices = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  }, []);

  // Keluar dari halaman: matikan mikrofon dan hentikan perekam tanpa menyelesaikan rapat.
  useEffect(
    () => () => {
      const r = recorder.current;
      if (r && r.state !== "inactive") {
        r.ondataavailable = null;
        r.onstop = null;
        r.stop();
      }
      releaseDevices();
    },
    [releaseDevices],
  );

  function watchLevel(media: MediaStream) {
    const Ctx = typeof AudioContext !== "undefined" ? AudioContext : undefined;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(media).connect(analyser);
      audioCtx.current = ctx;
      const data = new Uint8Array(analyser.fftSize);
      const id = setInterval(() => {
        if (recorder.current?.state !== "recording") return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / data.length) * 4);
        setLevels((prev) => [...prev.slice(1), level]);
      }, LEVEL_TICK_MS);
      media.addEventListener?.("inactive", () => clearInterval(id));
      ctx.addEventListener?.("statechange", () => ctx.state === "closed" && clearInterval(id));
    } catch {
      /* indikator sinyal hanya pelengkap; rekaman tetap jalan tanpanya */
    }
  }

  async function start() {
    setError(null);
    setPhase("starting");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError(micMessage(e));
      setPhase("idle");
      return;
    }
    stream.current = media;
    const type = PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
    const rec = new MediaRecorder(media, type ? { mimeType: type } : undefined);
    recorder.current = rec;
    counter.current = startAt;
    uploader.current = new ChunkUploader(
      meetingId,
      (n, blob) =>
        apiFetch(`/meetings/${meetingId}/chunks/${n}`, { method: "PUT", body: blob, headers: { "Content-Type": "application/octet-stream" } }),
      { retries: 4, backoffMs: 1000, shouldRetry: retryable, onChange: setUpload },
    );
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) uploader.current?.enqueue(counter.current++, e.data);
    };
    rec.onstop = () => {
      releaseDevices();
      void complete();
    };
    rec.start(SLICE_MS);
    clock.current = { accumulated: 0, since: Date.now() };
    setElapsedMs(0);
    watchLevel(media);
    setPhase("recording");
  }

  function pause() {
    recorder.current?.pause();
    clock.current.accumulated += Date.now() - clock.current.since;
    setElapsedMs(clock.current.accumulated);
    setPhase("paused");
  }

  function resume() {
    recorder.current?.resume();
    clock.current.since = Date.now();
    setPhase("recording");
  }

  function stop() {
    setPhase("finishing");
    recorder.current?.stop(); // memicu potongan terakhir, lalu onstop -> complete()
  }

  async function complete() {
    setPhase("finishing");
    setError(null);
    try {
      await uploader.current?.flush();
    } catch {
      setError(t("recorder.flush_failed"));
      return;
    }
    try {
      await apiFetch(`/meetings/${meetingId}/finish`, { method: "POST" });
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : t("recorder.finish_failed"));
      return;
    }
    setPhase("done");
    onFinished(meetingId);
  }

  if (support !== "ok") {
    return (
      <p className={s.notice} role="note">
        {captureNotice(support)}
        <Button size="lg" disabled className={s.start}>
          <Icon name="mic" size={18} />
          {t("recorder.mulai_merekam")}
        </Button>
      </p>
    );
  }

  if (phase === "idle" || phase === "starting") {
    return (
      <div className={s.idle}>
        <label className={s.consent}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>{t("recorder.semua_peserta_sudah_diberi_tahu")}</span>
        </label>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {phase === "starting" && (
          <p className={s.note} role="status">
            {t("recorder.menunggu_izin_mikrofon_dari_browser")}
          </p>
        )}
        <Button size="lg" disabled={!consent} loading={phase === "starting"} onClick={start} className={s.start}>
          <Icon name="mic" size={18} />
          {t("recorder.mulai_merekam")}
        </Button>
      </div>
    );
  }

  const live = phase === "recording" || phase === "paused";
  return (
    <div className={s.panel}>
      <div className={s.top}>
        <Tag tone="danger">
          {phase === "recording" && <i className={s.dot} aria-hidden="true" />}
          {phase === "paused" ? t("recorder.phase_paused") : phase === "finishing" ? t("recorder.phase_finishing") : t("recorder.phase_recording")}
        </Tag>
        <span className={s.sync} role="status">
          {upload.failed ? t("recorder.sync_retrying") : upload.pending > 0 ? t("recorder.sending", { count: upload.pending }) : t("recorder.sync_done")}
        </span>
      </div>
      {live && (
        <>
          <div className={`${s.timer} num`} role="timer" aria-label={t("recorder.durasi_rekaman")}>
            {formatTimer(elapsedMs / 1000)}
          </div>
          <div className={s.wave} aria-hidden="true">
            {levels.map((l, i) => (
              <i key={i} style={{ height: `${Math.max(6, l * 100)}%` }} />
            ))}
          </div>
          <div className={s.foot}>
            <p className={s.note}>{t("recorder.rekaman_dikirim_per_potongan_jadi")}</p>
            <div className={s.actions}>
              {phase === "recording" ? (
                <Button variant="ghost" aria-label={t("recorder.jeda_rekaman")} onClick={pause}>
                  <Icon name="pause" />
                </Button>
              ) : (
                <Button variant="ghost" aria-label={t("recorder.lanjutkan_rekaman")} onClick={resume}>
                  <Icon name="play" />
                </Button>
              )}
              <Button size="lg" onClick={stop}>
                <Icon name="stop" size={18} />
                {t("recorder.selesai_proses")}
              </Button>
            </div>
          </div>
        </>
      )}
      {phase === "finishing" && (
        <div className={s.foot}>
          {error ? (
            <>
              <p className={s.error} role="alert">
                {error}
              </p>
              <Button size="lg" onClick={() => void complete()}>
                {t("recorder.coba_lagi")}
              </Button>
            </>
          ) : (
            <p className={s.note}>{t("recorder.mengirim_potongan_terakhir_dan_memulai")}</p>
          )}
        </div>
      )}
    </div>
  );
}
