import Link from "next/link";
import { formatMeetingMeta } from "@/lib/dates";
import type { CitationDto } from "@/lib/types";
import Icon from "./Icon";
import s from "./SourcesRail.module.css";
import { useT } from "@/i18n/provider";

type Group = { id: number; title: string; startedAt?: string; segments: Set<number> };

/** "Sen, 14 Des", atau null bila tanggalnya tak ada atau tak terbaca (kutipan tersimpan sebelum field itu ada). */
function shortDate(iso?: string): string | null {
  return iso && !Number.isNaN(Date.parse(iso)) ? formatMeetingMeta(iso, null).split(" · ")[0] : null;
}

/** Rapat-rapat yang dikutip dalam percakapan ini, berurutan menurut kemunculan pertama. */
export default function SourcesRail({ citations }: { citations: CitationDto[] }) {
  const t = useT();
  const groups = new Map<number, Group>();
  for (const c of citations) {
    const g = groups.get(c.meeting_id) ?? { id: c.meeting_id, title: c.meeting_title, startedAt: c.meeting_started_at, segments: new Set<number>() };
    g.startedAt ??= c.meeting_started_at;
    g.segments.add(c.segment_id);
    groups.set(c.meeting_id, g);
  }
  return (
    <aside className={s.rail} aria-label={t("sourcesRail.sumber_jawaban")}>
      <h2 className={s.heading}>{t("sourcesRail.sumber_jawaban")}</h2>
      {groups.size === 0 ? (
        <p className={s.empty}>{t("sourcesRail.rapat_yang_dikutip_comi_akan")}</p>
      ) : (
        <div className={s.rows}>
          {[...groups.values()].map((g) => (
            <Link key={g.id} href={`/meetings/${g.id}`} className={s.row}>
              <span>
                <span className={s.title}>{g.title}</span>
                <span className={`${s.meta} num`}>
                  {[shortDate(g.startedAt), t("sourcesRail.quotes", { count: g.segments.size })].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Icon name="chev" size={14} />
            </Link>
          ))}
        </div>
      )}
      <p className={s.note}>
        <Icon name="shield" size={18} />
        <span>{t("sourcesRail.comi_hanya_membaca_rapat_yang")}</span>
      </p>
    </aside>
  );
}
