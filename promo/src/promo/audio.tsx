import React from "react";
import { Audio, Sequence, staticFile, useVideoConfig } from "remotion";
import { LIVE, type LiveInfo } from "./scenes/Live";
import type { CutName, SceneId } from "./timeline";

/** Narasi dan efek per adegan. `sec` = detik sejak awal adegan; `frac` = pecahan panjang adegan (mengikuti isyarat visual). */
type Cue = { file: string; sec?: number; frac?: number; vol?: number };

// Panjang narasi (detik), diukur dengan ffprobe setelah pemangkasan hening; dipakai untuk menurunkan volume musik di bawah suara.
const VO_LEN: Record<string, number> = {
  "vo-hook-1": 0.83, "vo-hook-2": 1.22, "vo-hook-3": 1.42, "vo-master-reveal": 1.15, "vo-cut-reveal": 1.16,
  "vo-master-record": 2.69, "vo-master-transcribe": 4.97, "vo-master-speakers": 4.85, "vo-master-recap": 6.01, "vo-master-comi": 6.83, "vo-master-yours": 6.66, "vo-master-feedback": 1.88,
  "vo-cut-rt": 5.57, "vo-master-live": 9.5, "vo-cut-live": 6.9, "live-excerpt": 4.4, "vo-cut-recap": 5.7, "vo-cut-comi": 4.36, "vo-cut-feedback": 4.09,
};

const HOOK_VO: Cue[] = [{ file: "vo-hook-1", sec: 0.06 }, { file: "vo-hook-2", sec: 0.95 }, { file: "vo-hook-3", sec: 1.9 }];
const HOOK_SFX: Cue[] = [
  { file: "room", sec: 0, vol: 0.32 },
  { file: "ping", frac: 0.02, vol: 0.55 }, { file: "ping", frac: 0.3, vol: 0.55 }, { file: "ping", frac: 0.63, vol: 0.6 },
  { file: "whoosh", frac: 0.76, vol: 0.7 },
];
const IRIS: Cue = { file: "whoosh", sec: 0, vol: 0.45 };

/** Adegan rekaman nyata: efek mengikuti penanda waktu rekaman, dan sesi sumber (potongan rekaman test case) mulai tepat saat kutipan diklik. */
const liveCues = (info: LiveInfo, voFile: string): { vo: Cue[]; sfx: Cue[] } => {
  const m = info.marks;
  return {
    vo: [{ file: voFile, sec: 0.1 }, { file: "live-excerpt", sec: m.cite!.final!, vol: 1 }],
    sfx: [IRIS, { file: "click", sec: m.created!.final!, vol: 0.6 }, { file: "click", sec: m.start!.final!, vol: 0.7 }, { file: "rec", sec: m.start!.final! + 0.02, vol: 0.6 }, { file: "pop", sec: m.result!.final!, vol: 0.7 }, { file: "click", sec: m.cite!.final! - 0.04, vol: 0.7 }],
  };
};

const MASTER: Partial<Record<SceneId, { vo: Cue[]; sfx: Cue[] }>> = {
  hook: { vo: HOOK_VO, sfx: HOOK_SFX },
  reveal: { vo: [{ file: "vo-master-reveal", sec: 0.5 }], sfx: [{ file: "impact", sec: 0, vol: 1 }, { file: "ring", frac: 0.04, vol: 0.55 }] },
  record: { vo: [{ file: "vo-master-record", sec: 0.35 }], sfx: [IRIS, { file: "click", frac: 0.2 }, { file: "click", frac: 0.38 }, { file: "rec", frac: 0.39, vol: 0.7 }, { file: "click", frac: 0.66 }, { file: "pop", frac: 0.76, vol: 0.6 }, { file: "pop", frac: 0.93, vol: 0.7 }] },
  transcribe: { vo: [{ file: "vo-master-transcribe", sec: 0.35 }], sfx: [IRIS, { file: "type", frac: 0.2, vol: 0.5 }, { file: "type", frac: 0.5, vol: 0.5 }, { file: "pop", frac: 0.26, vol: 0.6 }, { file: "pop", frac: 0.32, vol: 0.6 }] },
  speakers: { vo: [{ file: "vo-master-speakers", sec: 0.35 }], sfx: [IRIS, { file: "split", frac: 0.12, vol: 0.8 }, { file: "pop", frac: 0.34, vol: 0.6 }, { file: "pop", frac: 0.41, vol: 0.6 }, { file: "pop", frac: 0.48, vol: 0.6 }, { file: "lock", frac: 0.72, vol: 0.6 }] },
  recap: { vo: [{ file: "vo-master-recap", sec: 0.35 }], sfx: [IRIS, { file: "click", frac: 0.4 }, { file: "scrub", frac: 0.42, vol: 0.6 }, { file: "pop", frac: 0.45, vol: 0.7 }, { file: "click", frac: 0.66 }, { file: "scrub", frac: 0.68, vol: 0.6 }, { file: "pop", frac: 0.71, vol: 0.7 }, { file: "notfound", frac: 0.86, vol: 0.5 }] },
  comi: { vo: [{ file: "vo-master-comi", sec: 0.3 }], sfx: [IRIS, { file: "orb", frac: 0.26, vol: 0.7 }, { file: "pop", frac: 0.56, vol: 0.6 }, { file: "orb", frac: 0.76, vol: 0.6 }, { file: "notfound", frac: 0.84, vol: 0.6 }] },
  live: liveCues(LIVE.desktop, "vo-master-live"),
  yours: { vo: [{ file: "vo-master-yours", sec: 0.3 }], sfx: [IRIS, { file: "ring", frac: 0.04, vol: 0.5 }, { file: "lock", frac: 0.34, vol: 0.7 }, { file: "pop", frac: 0.38, vol: 0.6 }, { file: "pop", frac: 0.5, vol: 0.6 }, { file: "pop", frac: 0.62, vol: 0.6 }] },
  feedback: { vo: [{ file: "vo-master-feedback", sec: 0.6 }], sfx: [IRIS, { file: "ring", frac: 0.2, vol: 0.5 }, { file: "pop", frac: 0.4, vol: 0.6 }, { file: "chime", frac: 0.5, vol: 0.8 }] },
};
const CUT: Partial<Record<SceneId, { vo: Cue[]; sfx: Cue[] }>> = {
  hook: MASTER.hook!,
  reveal: { vo: [{ file: "vo-cut-reveal", sec: 0.5 }], sfx: MASTER.reveal!.sfx },
  live: liveCues(LIVE.mobile, "vo-cut-live"),
  rt: { vo: [{ file: "vo-cut-rt", sec: 0.35 }], sfx: [IRIS, { file: "click", frac: 0.1 }, { file: "rec", frac: 0.17, vol: 0.7 }, { file: "click", frac: 0.3 }, { file: "type", frac: 0.55, vol: 0.5 }, { file: "pop", frac: 0.62, vol: 0.6 }] },
  recap: { vo: [{ file: "vo-cut-recap", sec: 0.35 }], sfx: MASTER.recap!.sfx },
  comi: { vo: [{ file: "vo-cut-comi", sec: 0.3 }], sfx: MASTER.comi!.sfx },
  feedback: { vo: [{ file: "vo-cut-feedback", sec: 0.4 }], sfx: [IRIS, { file: "ring", frac: 0.2, vol: 0.5 }, { file: "chime", frac: 0.5, vol: 0.8 }] },
};

/** Susun semua isyarat audio pada garis waktu global dan turunkan musik di bawah narasi. */
export const Soundtrack: React.FC<{ cut: CutName; starts: { id: SceneId; from: number; d: number }[]; music: boolean }> = ({ cut, starts, music }) => {
  const { fps } = useVideoConfig();
  const table = cut === "master" ? MASTER : CUT;
  const items: React.ReactNode[] = [];
  const voWindows: [number, number][] = [];
  starts.forEach((s, i) => {
    const t = table[s.id];
    if (!t) return;
    const place = (c: Cue) => s.from + Math.round(c.sec !== undefined ? c.sec * fps : (c.frac ?? 0) * s.d);
    t.sfx.forEach((c, j) => items.push(<Sequence key={`s${i}-${j}`} from={place(c)} layout="none"><Audio src={staticFile(`audio/${c.file}.mp3`)} volume={(c.vol ?? 0.8) * 0.9} /></Sequence>));
    t.vo.forEach((c, j) => {
      const from = place(c);
      voWindows.push([from, from + Math.round((VO_LEN[c.file] ?? 3) * fps)]);
      items.push(<Sequence key={`v${i}-${j}`} from={from} layout="none"><Audio src={staticFile(`audio/${c.file}.mp3`)} volume={0.92} /></Sequence>);
    });
  });
  const total = starts[starts.length - 1]!.from + starts[starts.length - 1]!.d;
  const bed = cut === "master" ? "music-16x9-live" : "music-9x16-live";
  // musik: turun saat ada narasi (peluruhan 12 bingkai), naik penuh di antara; masuk dan keluar halus
  const volume = (f: number) => {
    let duck = 1;
    for (const [a, b] of voWindows) {
      const k = f < a ? Math.max(0, 1 - (a - f) / 12) : f > b ? Math.max(0, 1 - (f - b) / 24) : 1;
      duck = Math.min(duck, 1 - 0.58 * k);
    }
    const fadeIn = Math.min(1, f / 15);
    const fadeOut = Math.min(1, (total - f) / 45);
    return 0.56 * duck * fadeIn * fadeOut; // puncak benar harus di bawah 0 dBFS (render pertama +0,4 dBFS)
  };
  return (
    <>
      {music && <Audio src={staticFile(`audio/${bed}.mp3`)} volume={volume} />}
      {items}
    </>
  );
};
