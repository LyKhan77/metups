import React, { createContext, useContext } from "react";
import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from "remotion";
import { C, FONT, ease, inn, lin, out } from "./theme";

export const OrientationContext = createContext(false);
export const useIsV = () => useContext(OrientationContext);
export type SceneProps = { dur: number; num?: string };

/** Posisi kejadian sebagai pecahan dari panjang adegan, supaya satu adegan jalan sama baiknya di master dan potongan vertikal. */
export const useBeat = (dur: number) => (frac: number) => Math.round(frac * dur);

// ---------------------------------------------------------------------------------------------------------------------
// Tanda Metups: cincin dengan takik dan satu titik aura. draw 0..1 menggambar cincin satu putaran, titik memimpin.
// ---------------------------------------------------------------------------------------------------------------------
export const RingMark: React.FC<{ size: number; draw?: number; dotScale?: number; ring?: string; id: string; glow?: number }> = ({ size, draw = 1, dotScale = 1, ring = C.ivory, id, glow = 0 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{ overflow: "visible", filter: glow > 0 ? `drop-shadow(0 0 ${size * 0.18 * glow}px ${C.pink}) drop-shadow(0 0 ${size * 0.5 * glow}px ${C.pink}55)` : undefined }}>
    <mask id={`cut-${id}`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="104" height="104">
      <rect x="-20" y="-20" width="104" height="104" fill="#fff" />
      <circle cx="46" cy="18" r="10" fill="#000" />
    </mask>
    <g mask={`url(#cut-${id})`}>
      <circle cx="32" cy="32" r="20" fill="none" stroke={ring} strokeWidth="6" strokeDasharray="125.66" strokeDashoffset={125.66 * (1 - draw)} transform="rotate(-45 32 32)" />
    </g>
    <g transform={`rotate(${360 * draw} 32 32)`}>
      <circle cx="46" cy="18" r={5.5 * dotScale} fill={C.pink} />
    </g>
  </svg>
);

// ---------------------------------------------------------------------------------------------------------------------
// Lapisan sinematik: butiran film, vinyet, batang layar lebar, kilau lensa.
// ---------------------------------------------------------------------------------------------------------------------
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.13 }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity }}>
      <svg width="100%" height="100%">
        <filter id="grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={f % 17} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </AbsoluteFill>
  );
};

export const Vignette: React.FC<{ strength?: number }> = ({ strength = 0.62 }) => (
  <AbsoluteFill style={{ pointerEvents: "none", background: `radial-gradient(ellipse at 50% 46%, transparent 42%, rgba(0,0,0,${strength}) 100%)` }} />
);

/** Batang layar lebar 2,39:1 (hanya di 16:9). `open` 1 = tertutup penuh, 0 = tak terlihat. */
export const Letterbox: React.FC<{ amount: number }> = ({ amount }) => {
  const { width, height } = useVideoConfig();
  if (height > width) return null;
  const bar = Math.round((height - width / 2.39) / 2) * amount;
  return (
    <>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: bar, background: "#000" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: bar, background: "#000" }} />
    </>
  );
};

export const Glow: React.FC<{ x: number | string; y: number | string; size: number; color?: string; opacity?: number }> = ({ x, y, size, color = C.pink, opacity = 0.6 }) => (
  <div style={{ position: "absolute", left: x, top: y, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: "50%", background: `radial-gradient(circle, ${color} 0%, ${color}00 68%)`, opacity, mixBlendMode: "screen", pointerEvents: "none" }} />
);

/** Garis kilau anamorfik horizontal (ciri sinema). */
export const Streak: React.FC<{ y: number | string; x?: number | string; opacity: number; width?: number; color?: string }> = ({ y, x = "50%", opacity, width = 1400, color = C.orange }) => (
  <div style={{ position: "absolute", left: x, top: y, width, height: 4, marginLeft: -width / 2, marginTop: -2, background: `linear-gradient(90deg, transparent, ${color}, ${C.inkBright}, ${color}, transparent)`, filter: "blur(2px)", opacity, mixBlendMode: "screen", pointerEvents: "none" }} />
);

/** Latar bersama: kanvas gelap dengan pendar aura yang sangat pelan. */
export const Backdrop: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x={width * (0.3 + 0.02 * Math.sin(f / 90))} y={height * 0.75} size={width * 0.9} color={C.magenta} opacity={0.08} />
      <Glow x={width * (0.78 + 0.02 * Math.cos(f / 110))} y={height * 0.2} size={width * 0.8} color={C.orange} opacity={0.06} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// Efek: getar kamera dengan peluruhan, pemisahan RGB, debu yang tertarik ke satu titik.
// ---------------------------------------------------------------------------------------------------------------------
export const Shake: React.FC<{ hits: number[]; power?: number; children: React.ReactNode }> = ({ hits, power = 14, children }) => {
  const f = useCurrentFrame();
  let dx = 0;
  let dy = 0;
  let rot = 0;
  for (const h of hits) {
    const t = f - h;
    if (t < 0 || t > 22) continue;
    const decay = Math.pow(1 - t / 22, 2);
    dx += (random(`sx${h}-${f}`) - 0.5) * 2 * power * decay;
    dy += (random(`sy${h}-${f}`) - 0.5) * 2 * power * decay;
    rot += (random(`sr${h}-${f}`) - 0.5) * 0.8 * decay;
  }
  return <AbsoluteFill style={{ transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)` }}>{children}</AbsoluteFill>;
};

/** Pemisahan kanal merah dan biru sebesar `amount` piksel (0 = tak ada efek, tanpa filter sama sekali). */
export const Chroma: React.FC<{ amount: number; children: React.ReactNode }> = ({ amount, children }) => {
  if (amount < 0.05) return <AbsoluteFill>{children}</AbsoluteFill>;
  return (
    <AbsoluteFill style={{ filter: "url(#chroma)" }}>
      <svg width="0" height="0" style={{ position: "absolute" }}>
        <filter id="chroma" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feOffset in="r" dx={amount} dy="0" result="r2" />
          <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feOffset in="b" dx={-amount} dy="0" result="b2" />
          <feBlend in="r2" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b2" mode="screen" />
        </filter>
      </svg>
      {children}
    </AbsoluteFill>
  );
};

/** Debu bercahaya. `pull` 0..1 menariknya ke (cx, cy); `seedKey` menentukan sebaran (selalu sama tiap render). */
export const Dust: React.FC<{ count: number; pull: number; cx: number; cy: number; seedKey: string; spread?: number; color?: string; opacity?: number }> = ({ count, pull, cx, cy, seedKey, spread = 900, color = C.ivory, opacity = 0.8 }) => {
  const f = useCurrentFrame();
  const dots = [];
  for (let i = 0; i < count; i++) {
    const a = random(`${seedKey}a${i}`) * Math.PI * 2;
    const r = (0.25 + random(`${seedKey}r${i}`)) * spread;
    const drift = Math.sin(f / (40 + random(`${seedKey}d${i}`) * 50) + i) * 10;
    const x = cx + Math.cos(a) * r * (1 - pull) + drift;
    const y = cy + Math.sin(a) * r * (1 - pull) + drift * 0.6;
    const s = (1.2 + random(`${seedKey}s${i}`) * 3) * (1 - pull * 0.6);
    dots.push(<circle key={i} cx={x} cy={y} r={s} fill={random(`${seedKey}c${i}`) > 0.8 ? C.pink : color} opacity={opacity * (0.25 + random(`${seedKey}o${i}`) * 0.75)} />);
  }
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width="100%" height="100%">{dots}</svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// Peralihan bab: adegan tersedot ke satu titik, adegan berikutnya mekar dari titik itu (iris cincin).
// ---------------------------------------------------------------------------------------------------------------------
export const IrisScene: React.FC<{ dur: number; enter: boolean; exit: boolean; len?: number; children: React.ReactNode }> = ({ dur, enter, exit, len = 18, children }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const R = Math.hypot(width, height) / 2 + 40;
  const pin = enter ? out(f, 0, len) : 1; // 0..1 mekar
  const pout = exit ? inn(f, dur - len, dur - 1, 1, 0) : 1; // 1..0 menyusut
  const p = Math.min(pin, pout);
  const r = R * p;
  const edge = (enter && f < len) || (exit && f > dur - len);
  const sc = exit ? 1 - (1 - pout) * 0.12 : 1;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ clipPath: `circle(${r}px at 50% 50%)`, transform: `scale(${sc})`, filter: edge && p < 0.98 ? `blur(${(1 - p) * 6}px)` : undefined }}>{children}</AbsoluteFill>
      {edge && p > 0.01 && p < 0.99 && (
        <div style={{ position: "absolute", left: width / 2 - r, top: height / 2 - r, width: r * 2, height: r * 2, borderRadius: "50%", border: `${Math.max(2, 10 * (1 - p))}px solid ${C.ivory}`, boxShadow: `0 0 ${60 * (1 - p) + 10}px ${C.pink}, inset 0 0 ${40 * (1 - p)}px ${C.pink}88`, opacity: 0.9 * (1 - p * 0.6), pointerEvents: "none" }} />
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// Tipografi
// ---------------------------------------------------------------------------------------------------------------------
export const Serif: React.FC<{ size: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ size, children, style }) => (
  <div style={{ fontFamily: FONT.serif, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.01em", color: C.inkBright, ...style }}>{children}</div>
);

/** Teks yang membuka huruf demi huruf dengan kabur yang menajam. */
export const Reveal: React.FC<{ text: string; f: number; start: number; per?: number; style?: React.CSSProperties }> = ({ text, f, start, per = 1.6, style }) => (
  <span style={style}>
    {[...text].map((ch, i) => {
      const t = lin(f, start + i * per, start + i * per + 10);
      return (
        <span key={i} style={{ display: "inline-block", opacity: t, transform: `translateY(${(1 - t) * 14}px)`, filter: `blur(${(1 - t) * 6}px)`, whiteSpace: "pre" }}>
          {ch}
        </span>
      );
    })}
  </span>
);

/** Judul bab: nomor, judul serif, satu kalimat penjelas. Menempel di zona aman 9:16. */
export const ChapterTitle: React.FC<{ num: string; title: string; sub: string; f: number; fps: number }> = ({ num, title, sub, f, fps }) => {
  const isV = useIsV();
  const t = out(f, 0, 22);
  return (
    <div style={{ opacity: t, transform: `translateY(${(1 - t) * 24}px)`, maxWidth: isV ? 880 : 520 }}>
      <div style={{ fontFamily: FONT.mono, fontSize: isV ? 30 : 26, letterSpacing: "0.18em", color: C.pink, marginBottom: 14 }}>{num}</div>
      <Serif size={isV ? 104 : 84}>{title}</Serif>
      <div style={{ marginTop: 20, fontFamily: FONT.sans, fontSize: isV ? 34 : 28, lineHeight: 1.3, color: C.inkSoft, opacity: out(f, 8, 30) }}>{sub}</div>
    </div>
  );
};

export { ease, inn, lin, out };
