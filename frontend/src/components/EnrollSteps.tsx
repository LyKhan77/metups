"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatClock } from "@/lib/format";
import { captureSupport, captureNotice, micMessage } from "@/lib/mic";
import Button from "./Button";
import Icon from "./Icon";
import Tag from "./Tag";
import s from "./EnrollSteps.module.css";
import { translate } from "@/i18n/core";
import { useT } from "@/i18n/provider";

/** Kalimat yang dibacakan pengguna saat mendaftarkan suara; versi Inggris disediakan agar pembaca Inggris tak membaca bahasa Indonesia. */
const ENROLL_SENTENCE_KEYS = ["enroll.sentence_1", "enroll.sentence_2", "enroll.sentence_3"] as const;
export const ENROLL_SENTENCES = ENROLL_SENTENCE_KEYS.map((k) => translate("id", k));

const MAX_SENTENCE_MS = 20_000;
const MIN_SENTENCE_MS = 1_500;

type Props = {
  samples: (Blob | null)[];
  onSample: (index: number, blob: Blob) => void;
  disabled?: boolean;
};

/** Tiga kalimat untuk dibacakan, satu rekaman per kalimat. Rekaman disimpan di memori sampai pengguna menyimpan voice print. */
export default function EnrollSteps({ samples, onSample, disabled }: Props) {
  const t = useT();
  const [active, setActive] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const media = useRef<MediaStream | null>(null);
  const startedAt = useRef(0);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const support = captureSupport();

  const release = useCallback(() => {
    if (limit.current) clearTimeout(limit.current);
    media.current?.getTracks().forEach((t) => t.stop());
    media.current = null;
  }, []);

  useEffect(() => {
    if (active === null) return;
    const id = setInterval(() => setElapsedMs(Date.now() - startedAt.current), 250);
    return () => clearInterval(id);
  }, [active]);

  useEffect(
    () => () => {
      const r = recorder.current;
      if (r && r.state !== "inactive") {
        r.ondataavailable = null;
        r.onstop = null;
        r.stop();
      }
      release();
    },
    [release],
  );

  async function start(index: number) {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError(micMessage(e));
      return;
    }
    media.current = stream;
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    rec.onstop = () => {
      const took = Date.now() - startedAt.current;
      release();
      recorder.current = null;
      setActive(null);
      if (took < MIN_SENTENCE_MS) {
        setError(t("enrollSteps.too_short"));
        return;
      }
      onSample(index, new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
    };
    recorder.current = rec;
    startedAt.current = Date.now();
    setElapsedMs(0);
    rec.start();
    limit.current = setTimeout(() => rec.state !== "inactive" && rec.stop(), MAX_SENTENCE_MS);
    setActive(index);
  }

  function stop() {
    recorder.current?.stop();
  }

  return (
    <div>
      {support !== "ok" && (
        <p className={s.notice} role="note">
          {captureNotice(support)}
        </p>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <ol className={s.steps}>
        {ENROLL_SENTENCE_KEYS.map((sentenceKey, i) => {
          const n = i + 1;
          const done = samples[i] !== null && samples[i] !== undefined;
          const recording = active === i;
          const next = !done && !recording && samples.findIndex((x) => !x) === i;
          return (
            <li key={sentenceKey} className={s.step} data-state={recording ? "recording" : done ? "done" : next ? "next" : "wait"}>
              <span className={done ? `${s.dot} ${s.ok}` : recording || next ? `${s.dot} ${s.now}` : s.dot} aria-hidden="true">
                {done ? <Icon name="tick" size={14} /> : n}
              </span>
              <div className={s.sent}>{t(sentenceKey)}</div>
              <div className={s.control}>
                {recording ? (
                  <>
                    <Tag tone="danger">
                      <i className={s.recDot} aria-hidden="true" />
                      {t("enrollSteps.merekam")}
                    </Tag>
                    <span className="num">{formatClock(elapsedMs / 1000)}</span>
                    <Button onClick={stop}>
                      <Icon name="stop" size={16} />
                      {t("enrollSteps.selesai_kalimat_ini")}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant={done ? "ghost" : "primary"}
                    size="sm"
                    disabled={disabled || active !== null || support !== "ok"}
                    onClick={() => void start(i)}
                  >
                    {done ? t("enrollSteps.rerecord", { n }) : t("enrollSteps.record", { n })}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
