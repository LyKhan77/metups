"use client";

import { formatClock as clock } from "@/lib/format";
import { formatShortDate, todayInJakarta } from "@/lib/dates";
import { clusterName } from "@/lib/clusters";
import { initials } from "@/lib/names";
import { clusterKeyResolver, speakerKeyFor } from "@/lib/speakers";
import type { ActionItemDto, ClusterDto, SegmentDto, SummaryDto } from "@/lib/types";
import Avatar from "./Avatar";
import Citation from "./Citation";
import Icon from "./Icon";
import Tag from "./Tag";
import s from "./SummaryView.module.css";
import { useT } from "@/i18n/provider";

type Props = {
  summary: SummaryDto;
  items: ActionItemDto[];
  segments: SegmentDto[];
  clusters: ClusterDto[];
  onCite: (segmentId: number) => void;
  onSeek: (seconds: number) => void;
  onToggle: (item: ActionItemDto) => void;
};

const MAX_CITES = 3;
const firstName = (name: string) => name.trim().split(/\s+/)[0];
// Nama anggota dipendekkan ke nama depan; label bawaan ("Pembicara 2") dibiarkan utuh agar nomornya tetap terbaca.
const speakerLabel = (c: ClusterDto) => (c.user_name ? firstName(c.user_name) : clusterName(c));

/** Rekap berkutipan: tiap keputusan, tugas, dan pertanyaan menaut ke ucapan sumbernya. */
export default function SummaryView({ summary, items, segments, clusters, onCite, onSeek, onToggle }: Props) {
  const t = useT();
  const { content } = summary;
  const byId = new Map(segments.map((seg) => [seg.id, seg]));
  const clusterById = new Map(clusters.map((c) => [c.id, c]));
  const keyOf = clusterKeyResolver(clusters);
  const today = todayInJakarta();

  function Cites({ ids }: { ids: number[] }) {
    return (
      <>
        {ids
          .filter((id) => byId.has(id))
          .slice(0, MAX_CITES)
          .map((id) => {
            const seg = byId.get(id)!;
            const cluster = seg.cluster_id === null ? undefined : clusterById.get(seg.cluster_id);
            return (
              <Citation key={id} speaker={keyOf(seg.cluster_id)} time={clock(seg.start_s)} label={cluster ? speakerLabel(cluster) : undefined} onSelect={() => onCite(id)} />
            );
          })}
      </>
    );
  }

  const empty = !content.ringkasan && !content.topik.length && !content.keputusan.length && !items.length && !content.pertanyaan_terbuka.length;

  return (
    <article className={s.recap} aria-label={t("summaryView.rekap_rapat")}>
      {empty ? (
        <p className={s.muted}>{t("summaryView.tidak_ada_isi_yang_bisa")}</p>
      ) : (
        content.ringkasan && (
          <section className={s.sec}>
            <h2 className={s.h}>{t("summaryView.ringkasan")}</h2>
            <p className={s.prose}>{content.ringkasan}</p>
          </section>
        )
      )}

      {content.topik.length > 0 && (
        <section className={s.sec}>
          <h2 className={s.h}>{t("summaryView.topik")}</h2>
          <div className={s.topics}>
            {content.topik.map((t, i) => (
              <button key={i} type="button" className={s.topic} onClick={() => onSeek(t.mulai_s)}>
                <span className="num">
                  {clock(t.mulai_s)}–{clock(t.akhir_s)}
                </span>
                <span>{t.judul}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {content.keputusan.length > 0 && (
        <section className={s.sec}>
          <h2 className={s.h}>{t("summaryView.keputusan")}</h2>
          <ul className={s.list}>
            {content.keputusan.map((k, i) => (
              <li key={i}>
                <Icon name="tick" size={18} />
                <span>
                  {k.teks} <Cites ids={k.segment_ids} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {items.length > 0 && (
        <section className={s.sec}>
          <h2 className={s.h}>{t("summaryView.action_item")}</h2>
          <table className={s.table} aria-label={t("summaryView.action_item")}>
            <thead>
              <tr>
                <th>{t("summaryView.tugas")}</th>
                <th>{t("summaryView.pic")}</th>
                <th>{t("summaryView.tenggat")}</th>
                <th>{t("summaryView.sumber")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} data-done={it.done || undefined}>
                  <td>
                    <label className={s.task}>
                      <input type="checkbox" checked={it.done} aria-label={t("summaryView.done_aria", { text: it.text })} onChange={() => onToggle(it)} />
                      <span>{it.text}</span>
                    </label>
                  </td>
                  <td>
                    {it.owner_user_id !== null && it.owner_name ? (
                      <span className={s.who}>
                        <Avatar speaker={speakerKeyFor(it.owner_user_id)} initials={initials(it.owner_name)} />
                        {firstName(it.owner_name)}
                      </span>
                    ) : (
                      <span className={s.unclear}>
                        {it.owner_label && <span>{it.owner_label}</span>}
                        <Tag tone="warning">{t("summaryView.pic_belum_jelas")}</Tag>
                      </span>
                    )}
                  </td>
                  <td>
                    {it.due_date ? (
                      <span className={s.due}>
                        <span className="num">{formatShortDate(it.due_date)}</span>
                        {it.due_date === today && !it.done && <Tag tone="warning">{t("summaryView.hari_ini")}</Tag>}
                      </span>
                    ) : (
                      <span className={s.muted}>{t("summaryView.tanpa_tenggat")}</span>
                    )}
                  </td>
                  <td>
                    <Cites ids={it.source_segment_ids} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {content.pertanyaan_terbuka.length > 0 && (
        <section className={s.sec}>
          <h2 className={s.h}>{t("summaryView.pertanyaan_terbuka")}</h2>
          <ul className={s.list}>
            {content.pertanyaan_terbuka.map((q, i) => (
              <li key={i}>
                <Icon name="search" size={18} />
                <span>
                  {q.teks} <Cites ids={q.segment_ids} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.edited && <p className={s.caption}>{t("summaryView.edited", { version: summary.version })}</p>}
    </article>
  );
}
