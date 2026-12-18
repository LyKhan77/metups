import React from "react";
import { random } from "remotion";
import { useIsV } from "./cinema";
import { DEMO, seg } from "./data";
import { C, FONT, lin, out } from "./theme";

/** Jendela aplikasi tiruan: ukuran logis tetap (w×h), diskalakan oleh pemanggil lewat `scale`, dengan kemiringan 3D yang halus. */
export const Win: React.FC<{ w: number; h: number; scale: number; tilt?: number; children: React.ReactNode; title?: string; style?: React.CSSProperties }> = ({ w, h, scale, tilt = 0, children, title = "metups", style }) => (
  <div style={{ width: w * scale, height: h * scale, perspective: 2400, ...style }}>
    <div style={{ width: w, height: h, transform: `scale(${scale}) rotateY(${-6 * tilt}deg) rotateX(${2.5 * tilt}deg)`, transformOrigin: "top left", borderRadius: 26, background: "#000", padding: 8, boxShadow: "0 60px 140px rgba(0,0,0,0.75), 0 0 0 1px rgba(239,233,220,0.08), 0 0 120px rgba(255,79,139,0.10)", position: "relative" }}>
      <div style={{ width: "100%", height: "100%", borderRadius: 20, background: "#101012", overflow: "hidden", position: "relative", fontFamily: FONT.sans, color: C.ink }}>
        <div style={{ position: "absolute", left: 18, top: 14, display: "flex", gap: 7, opacity: 0.55 }}>
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ width: 11, height: 11, borderRadius: 6, background: "#3a3a40" }} />
          ))}
          <span style={{ marginLeft: 12, fontSize: 13, letterSpacing: "0.04em", color: C.inkMuted }}>{title}</span>
        </div>
        {children}
      </div>
    </div>
  </div>
);

export const Cursor: React.FC<{ x: number; y: number; ripple?: number; opacity?: number }> = ({ x, y, ripple = 0, opacity = 1 }) => (
  <div style={{ position: "absolute", left: x, top: y, opacity, pointerEvents: "none", zIndex: 50 }}>
    {ripple > 0 && <div style={{ position: "absolute", left: -26, top: -26, width: 52, height: 52, borderRadius: "50%", border: `3px solid ${C.pink}`, transform: `scale(${0.3 + ripple * 1.1})`, opacity: 1 - ripple }} />}
    <svg width="34" height="34" viewBox="0 0 24 24" style={{ filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.6))", transform: `scale(${ripple > 0 && ripple < 0.35 ? 0.88 : 1})` }}>
      <path d="M5 3l14 8-6.2 1.6L10.4 19 5 3z" fill={C.inkBright} stroke="#101012" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  </div>
);

export const Av: React.FC<{ name: string; color: string; size?: number; ring?: boolean }> = ({ name, color, size = 44, ring = true }) => (
  <div style={{ width: size, height: size, borderRadius: "50%", flex: "none", display: "grid", placeItems: "center", background: `${color}26`, boxShadow: ring ? `inset 0 0 0 2px ${color}` : undefined, color: C.inkBright, fontWeight: 600, fontSize: size * 0.42 }}>{name[0]}</div>
);

export const Tag: React.FC<{ children: React.ReactNode; tone?: "green" | "amber" | "neutral" | "pink"; style?: React.CSSProperties }> = ({ children, tone = "neutral", style }) => {
  const c = { green: C.green, amber: C.gold, neutral: C.inkSoft, pink: C.pink }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 8, background: `${c}1f`, color: c, fontSize: 15, fontWeight: 500, ...style }}>{children}</span>;
};

export const Pill: React.FC<{ children: React.ReactNode; active?: boolean; style?: React.CSSProperties }> = ({ children, active, style }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 20px", borderRadius: 999, fontSize: 17, fontWeight: 500, background: active ? C.ivory : "rgba(239,233,220,0.06)", color: active ? C.canvas : C.ink, boxShadow: active ? undefined : "inset 0 0 0 1px rgba(239,233,220,0.14)", ...style }}>{children}</span>
);

/** Rantai batang gelombang suara; `phase` menggerakkan tinggi, `seed` menentukan bentuk dasarnya. */
export const Bars: React.FC<{ n: number; w: number; h: number; phase: number; seed?: string; color?: string; active?: number; gap?: number }> = ({ n, w, h, phase, seed = "b", color = C.pink, active = 1, gap = 4 }) => {
  const bw = (w - gap * (n - 1)) / n;
  return (
    <div style={{ display: "flex", alignItems: "center", gap, width: w, height: h }}>
      {Array.from({ length: n }, (_, i) => {
        const base = 0.25 + random(`${seed}${i}`) * 0.75;
        const live = 0.55 + 0.45 * Math.sin(phase * 0.22 + i * 0.9) * Math.cos(phase * 0.13 + i * 0.37);
        const v = Math.max(0.08, base * (1 - active + active * live));
        return <div key={i} style={{ width: bw, height: h * v, borderRadius: bw / 2, background: color, opacity: 0.55 + 0.45 * v }} />;
      })}
    </div>
  );
};

/** Kutipan seperti di aplikasi: tombol berwarna pembicara berisi waktu dan nama ("00:14 · Rani"), bukan nomor segmen. */
export const CiteChip: React.FC<{ id: number; hot?: number; size?: number }> = ({ id, hot = 0, size = 14 }) => {
  const s = seg(id);
  const col = C.speakers[s.speaker % C.speakers.length]!;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px 3px 8px", margin: "2px 3px", borderRadius: 999, fontFamily: FONT.sans, fontSize: size, fontWeight: 500, whiteSpace: "nowrap", background: hot > 0 ? col : `${col}24`, color: hot > 0 ? "#1a0b08" : C.inkBright, boxShadow: hot > 0 ? `0 0 ${28 * hot}px ${col}` : `inset 0 0 0 1px ${col}66`, transform: `scale(${1 + 0.1 * hot})` }}>
      <i style={{ width: size * 0.5, height: size * 0.5, borderRadius: "50%", background: hot > 0 ? "#1a0b08" : col, display: "inline-block" }} />
      {s.t}
      <span style={{ opacity: 0.72 }}>· {DEMO.speakers[s.speaker]}</span>
    </span>
  );
};

/** Teks yang tampil kata demi kata mulai bingkai `start`, `cps` karakter per bingkai. */
export const Typed: React.FC<{ text: string; f: number; start: number; cps?: number; caret?: boolean }> = ({ text, f, start, cps = 0.9, caret = true }) => {
  const n = Math.max(0, Math.min(text.length, Math.floor((f - start) * cps)));
  const done = n >= text.length;
  return (
    <>
      {text.slice(0, n)}
      {caret && !done && f >= start && <span style={{ display: "inline-block", width: 2, height: "1em", marginLeft: 2, background: C.pink, verticalAlign: "text-bottom" }} />}
    </>
  );
};

/** Susunan bab: judul di kiri dan jendela di kanan (16:9), judul di atas dan jendela di bawah dalam zona aman (9:16). */
export const SceneLayout: React.FC<{ title: React.ReactNode; children: React.ReactNode }> = ({ title, children }) => {
  const isV = useIsV();
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: isV ? "column" : "row", alignItems: isV ? "center" : "center", justifyContent: isV ? "flex-start" : "center", gap: isV ? 52 : 64, padding: isV ? "230px 80px 0" : "0 72px" }}>
      <div style={{ flex: "none", width: isV ? "100%" : 520 }}>{title}</div>
      <div style={{ flex: "none" }}>{children}</div>
    </div>
  );
};

export const lerpIn = (f: number, a: number, b: number) => out(f, a, b);
export { lin };
