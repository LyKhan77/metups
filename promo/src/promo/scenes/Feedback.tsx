import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../brand";
import { Dust, Glow, RingMark, Serif, Streak, useBeat, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, lin, out } from "../theme";

/** Penutup: tanda Metups, lalu ajakan memberi masukan lewat akun X pemilik, dengan foto profilnya di dalam cincin logo. */
export const Feedback: React.FC<SceneProps> = ({ dur }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const av = isV ? 270 : 280;
  const ring = av * 1.95; // cincin logo harus melingkari foto, bukan tertutup foto
  const draw = ease(f, at(0.2), at(0.5));
  const avT = out(f, at(0.16), at(0.4));
  const pulse = f >= at(0.5) ? Math.max(0, 1 - (f - at(0.5)) / 16) : 0;
  const t = (a: number, b: number) => out(f, at(a), at(b));
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x={isV ? "50%" : "70%"} y={isV ? "46%" : "50%"} size={width * 0.8} color={C.pink} opacity={0.1 + 0.25 * pulse} />
      <Streak y={isV ? "46%" : "50%"} x={isV ? "50%" : "74%"} opacity={pulse * 0.8} width={isV ? width * 0.8 : width * 0.36} />
      <Dust count={40} pull={0} cx={width / 2} cy={height / 2} seedKey="cta" spread={Math.max(width, height) * 0.6} opacity={0.35} />
      <AbsoluteFill style={{ flexDirection: isV ? "column" : "row", alignItems: "center", justifyContent: "center", gap: isV ? 70 : 130, padding: isV ? "180px 70px 380px" : "0 150px" }}>
        {/* kiri: nama dan ajakan */}
        <div style={{ flex: isV ? "none" : 1, display: "flex", flexDirection: "column", alignItems: isV ? "center" : "flex-start", textAlign: isV ? "center" : "left" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, opacity: t(0, 0.2), transform: `translateY(${(1 - t(0, 0.2)) * 14}px)` }}>
            <RingMark size={64} id="cta-small" glow={0.3} />
            <div style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 56, letterSpacing: "-0.04em", color: C.inkBright }}>{BRAND.name}</div>
          </div>
          <div style={{ marginTop: isV ? 40 : 54, fontFamily: FONT.mono, fontSize: 26, letterSpacing: "0.2em", color: C.pink, textTransform: "uppercase", opacity: t(0.12, 0.3) }}>{BRAND.feedback.label}</div>
          <div style={{ marginTop: 16, opacity: t(0.2, 0.42), transform: `translateY(${(1 - t(0.2, 0.42)) * 24}px)` }}>
            <Serif size={isV ? 112 : 112}>{BRAND.feedback.line}</Serif>
          </div>
          <div style={{ marginTop: 40, display: "inline-flex", alignItems: "center", gap: 18, padding: "18px 34px", borderRadius: 999, background: C.ivory, color: C.canvas, fontFamily: FONT.sans, fontWeight: 600, fontSize: isV ? 44 : 46, letterSpacing: "-0.01em", opacity: t(0.4, 0.6), transform: `scale(${0.92 + 0.08 * t(0.4, 0.6)})`, boxShadow: `0 0 ${60 * pulse}px ${C.pink}88` }}>
            <span style={{ fontFamily: FONT.mono, fontSize: isV ? 34 : 36, opacity: 0.7 }}>→</span>
            {BRAND.feedback.url}
          </div>
          <div style={{ marginTop: 22, display: "inline-flex", alignItems: "center", gap: 14, padding: "14px 28px", borderRadius: 999, boxShadow: "inset 0 0 0 1.5px rgba(239,233,220,0.35)", color: C.ink, fontFamily: FONT.sans, fontWeight: 500, fontSize: isV ? 34 : 34, opacity: t(0.5, 0.7) }}>
            <span style={{ color: C.gold }}>★</span>
            {BRAND.repo.url}
          </div>
          <div style={{ marginTop: 34, fontFamily: FONT.sans, fontSize: 24, color: C.inkMuted, opacity: t(0.62, 0.8), lineHeight: 1.5 }}>
            Open source · MIT licensed · {BRAND.credit}
          </div>
        </div>
        {/* kanan: foto profil di dalam cincin logo */}
        <div style={{ position: "relative", width: ring, height: ring, flex: "none", display: "grid", placeItems: "center" }}>
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
            <RingMark size={ring} draw={draw} id="cta-big" glow={0.35 + pulse * 0.8} dotScale={1 + 0.5 * pulse} />
          </div>
          <div style={{ width: av, height: av, borderRadius: "50%", overflow: "hidden", opacity: avT, transform: `scale(${0.7 + 0.3 * avT})`, boxShadow: `0 0 60px rgba(0,0,0,0.6)`, background: "#f4f0e8" }}>
            <Img src={staticFile(`images/${BRAND.feedback.avatar}`)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
          <div style={{ position: "absolute", bottom: -64, fontFamily: FONT.sans, fontSize: 34, fontWeight: 500, color: C.ink, opacity: lin(f, at(0.36), at(0.56)) }}>{BRAND.feedback.handle}</div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
