import Link from "next/link";
import { formatMeetingTime } from "@/lib/dates";
import { initials } from "@/lib/names";
import { speakerKeyFor } from "@/lib/speakers";
import type { MeetingListItem } from "@/lib/types";
import Avatar from "./Avatar";
import MeetingStatus from "./MeetingStatus";
import s from "./MeetingCard.module.css";

const MAX_AVATARS = 5;

import { t } from "@/i18n/core";
import { useLocale } from "@/i18n/provider";

/** Baris bawah kartu: hitungan keputusan dan tugas, atau alasan belum ada rekap. */
function footerOf(m: MeetingListItem): string {
  if (!m.recap && m.status !== "done") {
    if (m.status === "uploading") return t("meetingCard.no_audio");
    if (m.status === "failed") return t("meetingCard.failed");
    return t("meetingCard.recap_pending");
  }
  const parts = [m.decision_count > 0 && t("meetingCard.decisions", { count: m.decision_count }), m.task_count > 0 && t("meetingCard.tasks", { count: m.task_count })].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : m.recap ? "" : t("meetingCard.no_recap");
}

/** Satu rapat di umpan Beranda. Seluruh kartu bisa diklik lewat satu tautan (judul) yang direntangkan. */
export default function MeetingCard({ meeting: m }: { meeting: MeetingListItem }) {
  useLocale(); // berlangganan agar teks dari footerOf ikut berganti saat bahasa diubah
  const shown = m.participants.slice(0, MAX_AVATARS);
  const extra = m.participants.length - shown.length;
  const footer = footerOf(m);
  return (
    <article className={s.card}>
      <div className={s.top}>
        <div className={s.heading}>
          <Link href={`/meetings/${m.id}`} className={s.title}>
            {m.title}
          </Link>
          <div className={`${s.meta} num`}>{formatMeetingTime(m.started_at, m.duration_s)}</div>
        </div>
        <MeetingStatus meeting={m} />
      </div>
      {m.recap && <p className={s.recap}>{m.recap}</p>}
      <div className={s.foot}>
        <span className={s.counts}>{footer}</span>
        <span className={s.stack}>
          {shown.map((p) => (
            <Avatar key={p.id} speaker={speakerKeyFor(p.id)} initials={initials(p.name)} label={p.name} />
          ))}
          {extra > 0 && <span className={s.more}>+{extra}</span>}
        </span>
      </div>
    </article>
  );
}
