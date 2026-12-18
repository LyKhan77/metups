import React from "react";
import { random } from "remotion";
import { C } from "./theme";

/** Comi, makhluk lubang hitam kosmik (bentuk disalin dari frontend/src/components/comi/Comi.tsx), digerakkan dari bingkai.
 *  compress 0..1: tubuh memampat jadi inti (berpikir); squint 0..1: mata menyipit (tak ketemu); spin: putaran cakram. */
export const ComiFig: React.FC<{ size: number; id: string; compress?: number; squint?: number; spin?: number; glow?: number; frame?: number; bob?: number }> = ({ size, id, compress = 0, squint = 0, spin = 0, glow = 1, frame = 0, bob = 0 }) => {
  const UP = "M12 122 A88 16 0 0 1 188 122";
  const LO = "M12 122 A88 16 0 0 0 188 122";
  const body = 1 - 0.4 * compress;
  const face = Math.max(0, 1 - compress * 2.2);
  const discSx = 1 + 0.1 * compress;
  const discSy = 1 + 0.7 * compress;
  const rot = -10 + spin;
  const eyeH = 24 * (1 - 0.7 * squint);
  const Disk = ({ d }: { d: string }) => (
    <g transform={`translate(100 ${compress > 0.01 ? 100 : 122}) rotate(${rot}) scale(${discSx} ${discSy}) translate(-100 -122)`}>
      <path d={d} fill="none" stroke={`url(#pd${id})`} strokeWidth="15" strokeLinecap="round" opacity=".5" filter={`url(#pg${id})`} />
      <path d={d} fill="none" stroke={`url(#pd${id})`} strokeWidth="8" strokeLinecap="round" />
      <path d={d} fill="none" stroke="#fff6e0" strokeOpacity=".8" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="30 160" strokeDashoffset={-(frame * 6) % 190} />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" style={{ overflow: "visible", transform: `translateY(${bob}px)` }}>
      <defs>
        <radialGradient id={`pa${id}`} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ff9a3d" stopOpacity=".9" /><stop offset=".55" stopColor="#ff4f8b" stopOpacity=".6" /><stop offset="1" stopColor="#c13bd6" stopOpacity="0" /></radialGradient>
        <linearGradient id={`pd${id}`} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="190" y2="0"><stop offset="0" stopColor="#c13bd6" /><stop offset=".22" stopColor="#ff4f8b" /><stop offset=".5" stopColor="#ffe3a3" /><stop offset=".78" stopColor="#ff9a3d" /><stop offset="1" stopColor="#ff4f8b" /></linearGradient>
        <linearGradient id={`pp${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff1cf" /><stop offset=".5" stopColor="#ff9a3d" /><stop offset="1" stopColor="#ff4f8b" /></linearGradient>
        <radialGradient id={`pb${id}`} cx="50%" cy="34%" r="70%"><stop offset="0" stopColor="#201a28" /><stop offset=".65" stopColor="#07060b" /><stop offset="1" stopColor="#000" /></radialGradient>
        <filter id={`pf${id}`} x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation="13" /></filter>
        <filter id={`pg${id}`} x="-10%" y="-200%" width="120%" height="500%"><feGaussianBlur stdDeviation="4" /></filter>
      </defs>
      <g filter={`url(#pf${id})`} opacity={glow}><circle cx="100" cy="108" r="82" fill={`url(#pa${id})`} /></g>
      <Disk d={UP} />
      <g transform={`translate(100 100) scale(${body}) translate(-100 -100)`}>
        <circle cx="100" cy="100" r="48" fill={`url(#pb${id})`} />
        <circle cx="100" cy="100" r="48.5" fill="none" stroke={`url(#pp${id})`} strokeWidth="2.6" />
        <g opacity={face}>
          <circle cx="68" cy="111" r="7.5" fill="#ff4f8b" fillOpacity=".55" />
          <circle cx="132" cy="111" r="7.5" fill="#ff4f8b" fillOpacity=".55" />
          <rect x="76" y={92 - eyeH / 2} width="11" height={eyeH} rx="5.5" fill="#fcf6e6" />
          <rect x="113" y={92 - eyeH / 2} width="11" height={eyeH} rx="5.5" fill="#fcf6e6" />
          {squint < 0.5 ? <path d="M90 114 Q100 123 110 114" fill="none" stroke="#fcf6e6" strokeWidth="4" strokeLinecap="round" /> : <path d="M88 118 q4 -4.5 8 0 t8 0 t8 0" fill="none" stroke="#fcf6e6" strokeWidth="3.6" strokeLinecap="round" />}
          {squint > 0.2 && <path d="M139 68 q-7 11 0 15.5 q7 -4.5 0 -15.5z" fill="#8fd3ff" opacity={squint} />}
        </g>
      </g>
      <Disk d={LO} />
      {/* serpihan jatuh spiral ke inti saat berpikir */}
      {compress > 0.3 &&
        Array.from({ length: 14 }, (_, i) => {
          const a0 = random(`ci${i}`) * Math.PI * 2;
          const t = ((frame * 0.02 + random(`cs${i}`)) % 1);
          const r = 96 * (1 - t);
          const a = a0 + t * 4;
          return <circle key={i} cx={100 + Math.cos(a) * r} cy={100 + Math.sin(a) * r * 0.9} r={1.2 + (1 - t) * 2} fill={i % 3 ? "#ffe3a3" : "#ff6b9d"} opacity={compress * (0.4 + 0.6 * t)} />;
        })}
    </svg>
  );
};
export const comiColor = C.pink;
