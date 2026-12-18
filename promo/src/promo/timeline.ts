// Urutan dan panjang adegan tiap keluaran (detik). Panjang jumlah adegan harus sama dengan total; bingkai dihitung dari detik kumulatif.
export type SceneId = "hook" | "reveal" | "record" | "transcribe" | "speakers" | "recap" | "comi" | "live" | "yours" | "feedback" | "rt";
export type CutName = "master" | "cut";

export type SceneSpec = { id: SceneId; sec: number; iris?: { enter: boolean; exit: boolean } };

export const CUTS: Record<CutName, { total: number; scenes: SceneSpec[] }> = {
  master: {
    total: 56.7,
    scenes: [
      { id: "hook", sec: 3 },
      { id: "reveal", sec: 2.4 },
      { id: "live", sec: 15.1, iris: { enter: true, exit: true } },
      { id: "speakers", sec: 6.5, iris: { enter: true, exit: true } },
      { id: "recap", sec: 8.5, iris: { enter: true, exit: true } },
      { id: "comi", sec: 8, iris: { enter: true, exit: true } },
      { id: "yours", sec: 7.2, iris: { enter: true, exit: true } },
      { id: "feedback", sec: 6, iris: { enter: true, exit: false } },
    ],
  },
  cut: {
    total: 35.8,
    scenes: [
      { id: "hook", sec: 3 },
      { id: "reveal", sec: 2.5 },
      { id: "live", sec: 11.8, iris: { enter: true, exit: true } },
      { id: "recap", sec: 6.5, iris: { enter: true, exit: true } },
      { id: "comi", sec: 6.5, iris: { enter: true, exit: true } },
      { id: "feedback", sec: 5.5, iris: { enter: true, exit: false } },
    ],
  },
};

for (const [name, c] of Object.entries(CUTS)) {
  const sum = c.scenes.reduce((s, x) => s + x.sec, 0);
  if (Math.abs(sum - c.total) > 1e-6) throw new Error(`potongan ${name}: jumlah adegan ${sum} dtk, seharusnya ${c.total} dtk`);
}
