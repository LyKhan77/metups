"use client";

import { useRef, useState, type DragEvent } from "react";
import { ApiError, apiUpload } from "@/lib/api";
import { formatBytes, formatProgressBytes } from "@/lib/format";
import Button from "./Button";
import Icon from "./Icon";
import Progress from "./Progress";
import s from "./UploadDrop.module.css";
import { t } from "@/i18n/core";
import { useT } from "@/i18n/provider";

const EXTENSIONS = [".mp3", ".wav", ".m4a", ".mp4", ".webm", ".ogg", ".opus", ".flac", ".aac"];
const ACCEPT = ["audio/*", "video/mp4", "video/webm", ...EXTENSIONS].join(",");

/** Pemeriksaan awal di klien agar salah pilih cepat ketahuan; keputusan sebenarnya tetap di server (ffprobe). */
function problemWith(file: File): string | null {
  if (file.size === 0) return t("uploadDrop.empty");
  const name = file.name.toLowerCase();
  const looksAudio = file.type.startsWith("audio/") || ["video/mp4", "video/webm"].includes(file.type) || EXTENSIONS.some((e) => name.endsWith(e));
  return looksAudio ? null : t("uploadDrop.unsupported");
}

type Phase =
  | { kind: "idle" }
  | { kind: "chosen"; file: File }
  | { kind: "uploading"; file: File; loaded: number; total: number }
  | { kind: "error"; file: File; message: string }
  | { kind: "done"; file: File };

export default function UploadDrop({ meetingId, onUploaded }: { meetingId: number; onUploaded: () => void }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);

  function pick(file: File | undefined) {
    if (!file) return;
    const issue = problemWith(file);
    setProblem(issue);
    setPhase(issue ? { kind: "idle" } : { kind: "chosen", file });
  }

  async function start(file: File) {
    const ctl = new AbortController();
    controller.current = ctl;
    setProblem(null);
    setPhase({ kind: "uploading", file, loaded: 0, total: file.size });
    try {
      await apiUpload(`/meetings/${meetingId}/audio`, file, {
        signal: ctl.signal,
        onProgress: (loaded, total) => setPhase({ kind: "uploading", file, loaded, total }),
      });
      setPhase({ kind: "done", file });
      onUploaded();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setPhase({ kind: "chosen", file });
      else setPhase({ kind: "error", file, message: e instanceof ApiError ? e.detail : t("common.generic_error") });
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (phase.kind === "idle") pick(e.dataTransfer?.files?.[0]);
  }

  const file = phase.kind === "idle" ? null : phase.file;
  const percent = phase.kind === "uploading" && phase.total > 0 ? (phase.loaded / phase.total) * 100 : 0;

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = ""; // memilih berkas yang sama lagi tetap memicu change
        }}
      />

      {phase.kind === "idle" && (
        <div
          className={s.drop}
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <Icon name="upload" size={28} />
          <div className={s.title}>{t("uploadDrop.seret_file_rekaman_ke_sini")}</div>
          <p className={s.hint}>{t("uploadDrop.mp3_wav_m4a_mp4_webm")}</p>
          <Button variant="ghost" onClick={() => input.current?.click()}>
            {t("uploadDrop.pilih_file")}
          </Button>
        </div>
      )}

      {file && (
        <div className={s.file}>
          <span className={s.badge} aria-hidden="true">
            <Icon name="voice" size={18} />
          </span>
          <div className={s.info}>
            <div className={s.name}>{file.name}</div>
            {phase.kind === "uploading" ? (
              <>
                <Progress value={percent} label={t("uploadDrop.progres_upload")} />
                <div className={`${s.meta} num`}>{t("uploadDrop.uploading", { progress: formatProgressBytes(phase.loaded, phase.total) })}</div>
              </>
            ) : phase.kind === "done" ? (
              <div className={s.meta}>{t("uploadDrop.selesai_diunggah_memulai_pemrosesan")}</div>
            ) : (
              <div className={`${s.meta} num`}>{formatBytes(file.size)}</div>
            )}
          </div>
          {phase.kind === "uploading" && (
            <Button variant="ghost" size="sm" onClick={() => controller.current?.abort()}>
              {t("uploadDrop.batalkan")}
            </Button>
          )}
        </div>
      )}

      {(problem || phase.kind === "error") && (
        <p className={s.error} role="alert">
          {problem ?? (phase.kind === "error" ? phase.message : "")}
        </p>
      )}

      {(phase.kind === "chosen" || phase.kind === "error") && (
        <div className={s.actions}>
          <Button variant="ghost" onClick={() => input.current?.click()}>
            {t("uploadDrop.ganti_file")}
          </Button>
          <Button size="lg" onClick={() => start(phase.file)}>
            {phase.kind === "error" ? t("uploadDrop.coba_lagi") : t("uploadDrop.mulai_proses")}
          </Button>
        </div>
      )}
    </div>
  );
}
