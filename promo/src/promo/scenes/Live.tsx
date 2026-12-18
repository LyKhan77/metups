import React from "react";
import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Glow, Serif, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, lin, out, pop } from "../theme";
import { Bars } from "../ui";
import desktop from "../../../demo/live-desktop.json";
import mobile from "../../../demo/live-mobile.json";

/** Penanda hasil scripts/build-live.mjs: pemetaan waktu nyata <-> waktu klip, dari rekaman nyata aplikasi. */
export type LiveInfo = {
  duration: number;
  realTotalProcessing: number;
  segments: { id: string; real: number[]; final: number[]; speed: number }[];
  marks: Record<string, { real: number; final: number | null }>;
  cite: string;
};
export const LIVE: { desktop: LiveInfo; mobile: LiveInfo } = { desktop: desktop as LiveInfo, mobile: mobile as LiveInfo };

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Detik nyata sejak tombol "Start processing" pada detik klip `t` (berhenti saat hasil muncul). */
export const elapsedAt = (info: LiveInfo, t: number) => {
  const start = info.marks.start!.real;
  let real = info.segments[info.segments.length - 1]!.real[1];
  for (const m of info.segments) {
    if (t <= m.final[1]) {
      real = m.real[0] + ((Math.max(t, m.final[0]) - m.final[0]) / (m.final[1] - m.final[0])) * (m.real[1] - m.real[0]);
      break;
    }
  }
  return Math.min(Math.max(0, real - start), info.realTotalProcessing);
};

export const Live: React.FC<SceneProps> = ({ dur, num = "06" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const info = isV ? LIVE.mobile : LIVE.desktop;
  const t = f / fps;
  const cite = info.marks.cite!.final!;
  const result = info.marks.result!.final!;
  const playing = t >= cite && t < cite + 4.6;
  const elapsed = elapsedAt(info, t);
  const done = t >= result;
  // bingkai: 16:9 lebar 1500; 9:16 di dalam zona aman
  const W = isV ? 626 : 1500;
  const H = isV ? 1114 : 844;
  const left = isV ? (1080 - W) / 2 : (1920 - W) / 2;
  const top = isV ? 392 : 200;
  const enter = pop(f, fps, 4, 16);
  const zoom = ease(f, Math.round(result * fps), Math.round((result + 0.9) * fps)) * (isV ? 0 : 0.27); // 0,27 dari pojok kanan bawah membuang rel kiri seluruhnya dan menyisakan keputusan, transkrip, dan pemutar
  const sub = t < result ? "A test recording, through the real pipeline." : "Click a source. Hear the exact words.";
  const subOpacity = t < result ? out(f, 8, 30) : out(f, Math.round(result * fps), Math.round(result * fps) + 14);
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="50%" y="58%" size={1500} color={C.pink} opacity={0.07} />
      {/* judul */}
      <div style={{ position: "absolute", left: isV ? 80 : left, right: isV ? 80 : left, top: isV ? 168 : 36, display: "flex", justifyContent: "space-between", alignItems: "flex-start", opacity: out(f, 0, 20), transform: `translateY(${(1 - out(f, 0, 22)) * 20}px)` }}>
        <div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
            <span style={{ fontFamily: FONT.mono, fontSize: isV ? 28 : 24, letterSpacing: "0.18em", color: C.pink }}>{num}</span>
            <Serif size={isV ? 92 : 72}>Not a mockup.</Serif>
          </div>
          <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 18, minHeight: 40 }}>
            <span style={{ fontFamily: FONT.sans, fontSize: isV ? 30 : 27, color: C.inkSoft, opacity: subOpacity }}>{sub}</span>
            {playing && <Bars n={16} w={isV ? 96 : 120} h={isV ? 28 : 32} phase={f} seed="eq" gap={3} />}
          </div>
        </div>
        {!isV && (
          <div style={{ textAlign: "right", fontFamily: FONT.mono }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 12, padding: "10px 20px", borderRadius: 999, background: "rgba(239,233,220,0.06)", boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.16)" }}>
              <i style={{ width: 12, height: 12, borderRadius: 6, background: done ? C.green : C.pink, boxShadow: `0 0 14px ${done ? C.green : C.pink}`, opacity: done ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(f / 9)) }} />
              <span style={{ fontSize: 20, letterSpacing: "0.14em", color: C.inkMuted }}>REAL TIME</span>
              <span style={{ fontSize: 34, color: C.inkBright, fontVariantNumeric: "tabular-nums" }}>{mmss(elapsed)}</span>
            </div>
            <div style={{ marginTop: 8, fontSize: 17, color: C.inkMuted, letterSpacing: "0.06em" }}>sped up · 150 s of audio · RTX 3050 laptop, 4 GB</div>
          </div>
        )}
      </div>
      {isV && (
        <div style={{ position: "absolute", left: 80, right: 80, top: 330, display: "flex", alignItems: "center", gap: 14, fontFamily: FONT.mono, opacity: out(f, 10, 30) }}>
          <i style={{ width: 12, height: 12, borderRadius: 6, background: done ? C.green : C.pink, boxShadow: `0 0 14px ${done ? C.green : C.pink}`, opacity: done ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(f / 9)) }} />
          <span style={{ fontSize: 22, letterSpacing: "0.14em", color: C.inkMuted }}>REAL TIME</span>
          <span style={{ fontSize: 34, color: C.inkBright, fontVariantNumeric: "tabular-nums" }}>{mmss(elapsed)}</span>
          <span style={{ fontSize: 18, color: C.inkMuted }}>· sped up</span>
        </div>
      )}
      {/* rekaman layar nyata */}
      <div style={{ position: "absolute", left, top, width: W, height: H, opacity: lin(f, 0, 10), transform: `scale(${0.94 + 0.06 * enter})`, borderRadius: 24, padding: 6, background: "#000", boxShadow: "0 50px 140px rgba(0,0,0,0.75), 0 0 0 1px rgba(239,233,220,0.1), 0 0 120px rgba(255,79,139,0.12)" }}>
        <div style={{ width: "100%", height: "100%", borderRadius: 19, overflow: "hidden", position: "relative", background: C.canvas }}>
          <div style={{ position: "absolute", inset: 0, transform: `scale(${1 + zoom})`, transformOrigin: "100% 100%" }}>
            <OffthreadVideo src={staticFile(`live/live-${isV ? "mobile" : "desktop"}.mp4`)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
