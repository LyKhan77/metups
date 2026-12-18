"use client";

import { t, type MessageKey } from "@/i18n/core";
import { stageLabel } from "@/lib/stages";
import type { MeetingStatus as Status } from "@/lib/types";
import { useJobStatus, type JobStatus } from "@/lib/useJobStatus";
import Icon from "./Icon";
import Progress from "./Progress";
import Tag, { type TagTone } from "./Tag";
import s from "./MeetingStatus.module.css";
import { useT } from "@/i18n/provider";

const STATUS: Record<Status, { label: MessageKey; tone: TagTone }> = {
  uploading: { label: "status.uploading", tone: "neutral" },
  queued: { label: "status.queued", tone: "neutral" },
  processing: { label: "status.processing", tone: "neutral" },
  done: { label: "status.done", tone: "success" },
  failed: { label: "status.failed", tone: "danger" },
};

export const STATUS_LABEL_KEY: Record<Status, MessageKey> = { uploading: "status.uploading", queued: "status.queued", processing: "status.processing", done: "status.done", failed: "status.failed" };

export const statusOf = (status: Status) => ({ label: t(STATUS[status].label), tone: STATUS[status].tone });

/** Status yang ditampilkan: kabar terbaru dari job menimpa status saat halaman dimuat. */
export function effectiveStatus(base: Status, job: JobStatus | null): Status {
  switch (job?.state) {
    case "queued":
      return "queued";
    case "running":
      return "processing";
    case "done":
      return "done";
    case "failed":
      return "failed";
    default:
      return base;
  }
}

type Props = { meeting: { id: number; status: Status; unnamed_speakers: number } };

/**
 * Keadaan sebuah rapat dalam satu sel: kemajuan pemrosesan (menanyakan status job tiap 3 detik selama diproses),
 * "N belum dikenali" bila selesai tetapi ada pembicara tanpa nama, atau label status biasa.
 */
export default function MeetingStatus({ meeting: m }: Props) {
  const t = useT();
  const polled = m.status === "queued" || m.status === "processing";
  const job = useJobStatus(m.id, polled);
  const current = effectiveStatus(m.status, job);
  if (current === "processing" && job) {
    const percent = Math.max(0, Math.min(100, Math.round(job.progress * 100)));
    return (
      <span className={s.proc}>
        <span>
          {stageLabel(job.stage)} · <span className="num">{percent}%</span>
        </span>
        <Progress value={percent} label={t("meetingStatus.progres_pemrosesan")} />
      </span>
    );
  }
  if (current === "done" && m.unnamed_speakers > 0) {
    return (
      <Tag tone="warning">
        <Icon name="alert" size={12} />
        {t("meetingStatus.unnamed", { count: m.unnamed_speakers })}
      </Tag>
    );
  }
  const status = statusOf(current);
  return (
    <Tag tone={status.tone}>
      {current === "done" && <Icon name="tick" size={12} />}
      {status.label}
    </Tag>
  );
}
