"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatClock } from "@/lib/format";
import { clusterName } from "@/lib/clusters";
import { initials } from "@/lib/names";
import { clusterKeyResolver } from "@/lib/speakers";
import type { ClusterDto, SegmentDto } from "@/lib/types";
import Avatar from "./Avatar";
import s from "./TranscriptPane.module.css";
import { useT } from "@/i18n/provider";

const ESTIMATE_PX = 76; // tinggi baris sebelum diukur
const OVERSCAN_PX = 480;
const FALLBACK_VIEW_PX = 640; // bila tinggi area belum terukur (mis. jsdom)

type Props = {
  segments: SegmentDto[];
  clusters: ClusterDto[];
  activeSegmentId: number | null;
  onSelect: (segment: SegmentDto) => void;
};

/** Indeks terbesar i dengan offsets[i] <= y (dibatasi 0..n-1). */
function indexAt(offsets: number[], y: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

/** Transkrip berjendela: hanya baris di sekitar viewport yang dirender (ribuan segmen tetap ringan).
 *  Tinggi baris diukur setelah tampil; sebelum itu dipakai perkiraan. */
export default function TranscriptPane({ segments, clusters, activeSegmentId, onSelect }: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<number, HTMLElement>());
  const heights = useRef<number[]>([]);
  const [version, setVersion] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(FALLBACK_VIEW_PX);

  const clusterById = useMemo(() => new Map(clusters.map((c) => [c.id, c])), [clusters]);
  const keyOf = useMemo(() => clusterKeyResolver(clusters), [clusters]);
  const indexById = useMemo(() => new Map(segments.map((seg, i) => [seg.id, i])), [segments]);

  useEffect(() => {
    heights.current = [];
    setVersion((v) => v + 1);
  }, [segments]);

  const offsets = useMemo(() => {
    const out = new Array<number>(segments.length + 1);
    out[0] = 0;
    for (let i = 0; i < segments.length; i++) out[i + 1] = out[i] + (heights.current[i] || ESTIMATE_PX);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` memberi tahu bahwa tinggi terukur berubah
  }, [segments, version]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (el.clientHeight > 0) setViewH(el.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => el.clientHeight > 0 && setViewH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = segments.length;
  const first = n ? indexAt(offsets, Math.max(0, scrollTop - OVERSCAN_PX)) : 0;
  const last = n ? indexAt(offsets, scrollTop + viewH + OVERSCAN_PX) : -1;

  // Ukur baris yang tampil; tinggi yang berubah (>1px) memperbaiki perkiraan offset.
  useLayoutEffect(() => {
    let changed = false;
    rowEls.current.forEach((el, i) => {
      const h = el.offsetHeight;
      if (h > 0 && Math.abs((heights.current[i] || 0) - h) > 1) {
        heights.current[i] = h;
        changed = true;
      }
    });
    if (changed) setVersion((v) => v + 1);
  });

  // Segmen aktif di luar layar (kutipan atau posisi audio): gulirkan hingga terlihat.
  useEffect(() => {
    if (activeSegmentId === null) return;
    const i = indexById.get(activeSegmentId);
    const el = box.current;
    if (i === undefined || !el) return;
    const visibleTop = el.scrollTop;
    if (offsets[i] >= visibleTop && offsets[i + 1] <= visibleTop + viewH) return;
    const target = Math.max(0, offsets[i] - viewH / 3);
    el.scrollTop = target;
    setScrollTop(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya bereaksi pada perubahan segmen aktif, bukan saat pengguna menggulir
  }, [activeSegmentId]);

  const rows = [];
  for (let i = first; i <= last; i++) {
    const seg = segments[i];
    const cluster = seg.cluster_id === null ? undefined : clusterById.get(seg.cluster_id);
    const unknown = !cluster;
    const name = cluster ? clusterName(cluster) : t("transcriptPane.unknown_speaker");
    rows.push(
      <div
        key={seg.id}
        data-segment={seg.id}
        ref={(el) => {
          if (el) rowEls.current.set(i, el);
          else rowEls.current.delete(i);
        }}
        className={seg.id === activeSegmentId ? `${s.row} ${s.on}` : s.row}
      >
        <Avatar speaker={keyOf(seg.cluster_id)} initials={unknown ? "?" : initials(name)} unknown={unknown} />
        <div className={s.body}>
          <div className={s.who}>
            <b>{name}</b>
            <button type="button" className={`${s.time} num`} aria-label={t("transcriptPane.play_from", { time: formatClock(seg.start_s) })} onClick={() => onSelect(seg)}>
              {formatClock(seg.start_s)}
            </button>
          </div>
          <p className={s.text}>{seg.text}</p>
        </div>
      </div>,
    );
  }

  return (
    <div
      ref={box}
      className={s.box}
      role="region"
      aria-label={t("transcriptPane.transkrip")}
      tabIndex={0}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      {n === 0 ? (
        <p className={s.empty}>{t("transcriptPane.tidak_ada_ucapan_yang_terdeteksi")}</p>
      ) : (
        <>
          <div style={{ height: offsets[first] }} aria-hidden="true" />
          {rows}
          <div style={{ height: offsets[n] - offsets[last + 1] }} aria-hidden="true" />
        </>
      )}
    </div>
  );
}
