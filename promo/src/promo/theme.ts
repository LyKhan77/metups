import { Easing, interpolate, spring } from "remotion";

/** Token dari DESIGN.md (ruang dengar gelap Metups). */
export const C = {
  canvas: "#101012",
  frame: "#000000",
  surface: "#18181b",
  raised: "#202024",
  ink: "#ebe6da",
  inkBright: "#f7f2e7",
  inkSoft: "#bdb8ac",
  inkMuted: "#8f8b80",
  ivory: "#efe9dc",
  pink: "#ff4f8b",
  orange: "#ff9a3d",
  gold: "#f5b942",
  magenta: "#c13bd6",
  green: "#5fd49a",
  red: "#ff7a6b",
  speakers: ["#f2b95c", "#f0806f", "#62cdb9", "#aa9df4", "#6fb6f0"],
} as const;

export const FONT = {
  sans: "'Inter Tight', system-ui, sans-serif",
  serif: "'Instrument Serif', 'Times New Roman', serif",
  mono: "ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace",
} as const;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Tween terjepit dari bingkai a ke b, kurva in-out kubik. */
export const ease = (f: number, a: number, b: number, from = 0, to = 1) => interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.inOut(Easing.cubic) });
/** Tween terjepit dengan keluar cepat (expo out): gerak masuk yang meyakinkan. */
export const out = (f: number, a: number, b: number, from = 0, to = 1) => interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.out(Easing.exp) });
/** Tween terjepit yang masuk perlahan lalu cepat (untuk tersedot ke dalam). */
export const inn = (f: number, a: number, b: number, from = 0, to = 1) => interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.in(Easing.exp) });
export const lin = (f: number, a: number, b: number, from = 0, to = 1) => interpolate(f, [a, b], [from, to], clamp);
/** Entri pegas 0..1 mulai bingkai `delay`. Redaman kecil = lebih memantul. */
export const pop = (f: number, fps: number, delay = 0, damping = 14) => spring({ frame: f - delay, fps, config: { damping, stiffness: 150, mass: 0.7 } });
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Garis jalur kursor [bingkai, x, y]; bingkai harus naik ketat. */
export const track = (f: number, keys: [number, number, number][]) => {
  const fr = keys.map((k) => k[0]);
  const o = { ...clamp, easing: Easing.inOut(Easing.cubic) };
  return { x: interpolate(f, fr, keys.map((k) => k[1]), o), y: interpolate(f, fr, keys.map((k) => k[2]), o) };
};
