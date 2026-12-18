import { speakerKeyFor, type SpeakerKey } from "./speakers";
import type { SegmentDto } from "./types";

export type LaneBar = { speaker: SpeakerKey; height: number };

const MIN_HEIGHT = 8;

/** Lajur warna pembicara untuk pemutar: tiap batang = pembicara yang paling banyak bicara pada rentang waktunya;
 *  tingginya mengikuti seberapa banyak rentang itu berisi ucapan (8-100%). Satu putaran atas segmen, O(segmen + batang). */
export function buildLane(
  segments: SegmentDto[],
  durationS: number,
  bars: number,
  keyOf: (clusterId: number | null) => SpeakerKey = speakerKeyFor,
): LaneBar[] {
  if (bars <= 0) return [];
  const idle: LaneBar = { speaker: "s0", height: MIN_HEIGHT };
  if (!(durationS > 0)) return Array.from({ length: bars }, () => idle);

  const width = durationS / bars;
  const perBar: Map<SpeakerKey, number>[] = Array.from({ length: bars }, () => new Map());
  for (const seg of segments) {
    const key = keyOf(seg.cluster_id);
    const first = Math.max(0, Math.floor(seg.start_s / width));
    const last = Math.min(bars - 1, Math.floor((seg.end_s - 1e-9) / width));
    for (let i = first; i <= last; i++) {
      const overlap = Math.min(seg.end_s, (i + 1) * width) - Math.max(seg.start_s, i * width);
      if (overlap > 0) perBar[i].set(key, (perBar[i].get(key) ?? 0) + overlap);
    }
  }
  return perBar.map((spoken) => {
    if (spoken.size === 0) return idle;
    let best: SpeakerKey = "s0";
    let bestAmount = -1;
    let total = 0;
    for (const [key, amount] of spoken) {
      total += amount;
      if (amount > bestAmount) [best, bestAmount] = [key, amount];
    }
    return { speaker: best, height: MIN_HEIGHT + (100 - MIN_HEIGHT) * Math.min(1, total / width) };
  });
}
