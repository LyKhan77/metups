import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../brand";
import { Dust, Glow, RingMark, Shake, Streak, useBeat, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, inn, lin, out } from "../theme";

export const Reveal: React.FC<SceneProps> = ({ dur }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const draw = ease(f, 0, at(0.5));
  const settle = at(0.5);
  const pulse = f >= settle ? Math.max(0, 1 - (f - settle) / 14) : 0;
  const markSize = isV ? 230 : 190;
  const wordSize = isV ? 168 : 156;
  const open = out(f, at(0.5), at(0.7));
  const tagT = out(f, at(0.62), at(0.8));
  const chipT = (i: number) => out(f, at(0.7 + i * 0.05), at(0.82 + i * 0.05));
  const push = 1 + 0.06 * ease(f, 0, dur);
  const scene = (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="50%" y="50%" size={width * 0.95} color={C.pink} opacity={0.14 + 0.35 * pulse} />
      <Glow x="50%" y="50%" size={width * 0.5} color={C.orange} opacity={0.08 + 0.2 * pulse} />
      <Streak y="50%" opacity={pulse * 0.95} width={width * 0.9} />
      <Dust count={50} pull={0} cx={width / 2} cy={height / 2} seedKey="reveal" spread={Math.max(width, height) * 0.6} opacity={0.45 * lin(f, 0, 20)} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", transform: `scale(${push})` }}>
        <div style={{ display: "flex", flexDirection: isV ? "column" : "row", alignItems: "center", gap: 0 }}>
          <RingMark size={markSize} draw={draw} dotScale={1 + 0.5 * pulse} id="reveal" glow={0.5 + pulse} />
          <div style={{ overflow: "hidden", maxWidth: isV ? "none" : `${open * 5.2}em`, fontSize: wordSize, marginLeft: isV ? 0 : 26 * open, marginTop: isV ? 20 * open : 0, height: isV ? `${open * 1.25}em` : "auto", opacity: lin(f, at(0.5), at(0.58)) }}>
            <div style={{ fontFamily: FONT.sans, fontWeight: 600, letterSpacing: "-0.04em", lineHeight: 1.25, color: C.inkBright, whiteSpace: "nowrap" }}>{BRAND.name}</div>
          </div>
        </div>
        <div style={{ marginTop: isV ? 40 : 28, fontFamily: FONT.serif, fontStyle: "italic", fontSize: isV ? 68 : 60, color: C.inkSoft, opacity: tagT, transform: `translateY(${(1 - tagT) * 18}px)`, letterSpacing: "0.005em" }}>{BRAND.tagline}</div>
        <div style={{ marginTop: isV ? 56 : 44, display: "flex", flexDirection: isV ? "column" : "row", gap: 16, alignItems: "center" }}>
          {BRAND.chips.map((c, i) => (
            <div key={c} style={{ opacity: chipT(i), transform: `translateY(${(1 - chipT(i)) * 14}px)`, padding: "12px 26px", borderRadius: 999, background: "rgba(239,233,220,0.08)", boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.18)", fontFamily: FONT.sans, fontSize: isV ? 30 : 26, color: C.ink }}>{c}</div>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
  return <Shake hits={[settle]} power={isV ? 8 : 12}>{scene}</Shake>;
};
