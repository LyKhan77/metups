import React from "react";
import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../brand";
import { Chroma, Dust, Glow, Serif, Shake, useBeat, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, inn, lin, out } from "../theme";

const GHOSTS = ["…I thought you were taking that?", "…wait, we agreed on Friday?", "…sorry, can you repeat that?", "…no, that was last sprint.", "…who owns the follow-up?", "…can someone send the notes?"];

export const Hook: React.FC<SceneProps> = ({ dur }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const starts = [at(0.02), at(0.28), at(0.54)];
  const collapse0 = at(0.8);
  const pull = inn(f, collapse0, at(0.97));
  const size = isV ? 128 : 150;
  const cx = width / 2;
  const cy = height / 2;
  const glitch = starts.reduce((g, s) => (f >= s && f < s + 9 ? Math.max(g, 12 * (1 - (f - s) / 9)) : g), 0) + (f > collapse0 ? 10 * pull : 0);
  const rec = Math.floor(ease(f, 0, dur, 0, 47 * 60 + 12));
  const mm = String(Math.floor(rec / 60)).padStart(2, "0");
  const ss = String(rec % 60).padStart(2, "0");
  return (
    <Shake hits={starts} power={isV ? 7 : 10}>
      <Chroma amount={glitch}>
        <AbsoluteFill style={{ background: C.canvas }}>
          <Glow x="50%" y="52%" size={width * 0.9} color={C.magenta} opacity={0.1 * (1 - pull)} />
          {/* suara bertumpuk yang samar */}
          {GHOSTS.map((g, i) => {
            const t = lin(f, at(0.04 + i * 0.1), at(0.16 + i * 0.1));
            const flick = 0.5 + 0.5 * Math.sin(f / (3 + i));
            const px = (isV ? 70 : 140) + random(`gx${i}`) * (width - (isV ? 420 : 780));
            const py = 90 + random(`gy${i}`) * (height - 180);
            return (
              <div key={i} style={{ position: "absolute", left: px + (cx - px) * pull, top: py + (cy - py) * pull, fontFamily: FONT.mono, fontSize: isV ? 24 : 22, color: C.inkMuted, opacity: t * 0.4 * flick * (1 - pull), transform: `scale(${1 - pull * 0.8})`, whiteSpace: "nowrap" }}>
                {g}
              </div>
            );
          })}
          {/* penanda rekaman */}
          <div style={{ position: "absolute", left: isV ? 70 : 110, top: isV ? 240 : 90, display: "flex", gap: 12, alignItems: "center", fontFamily: FONT.mono, fontSize: 26, color: C.inkMuted, opacity: 1 - pull }}>
            <span style={{ width: 14, height: 14, borderRadius: 7, background: C.red, opacity: Math.floor(f / 16) % 2 ? 1 : 0.25 }} />
            {`${mm}:${ss}`}
          </div>
          {/* tiga pertanyaan */}
          <div style={{ position: "absolute", left: isV ? 70 : 150, right: isV ? 70 : 150, top: "50%", transform: `translateY(-50%) translate(${(cx - (isV ? 70 : 150) - 300) * 0}px, 0)`, display: "flex", flexDirection: "column", gap: isV ? 22 : 14 }}>
            {BRAND.problems.map((p, i) => {
              const t = out(f, starts[i]!, starts[i]! + 8);
              const k = 1 - pull;
              const dx = (cx - (isV ? 70 + 200 : 150 + 360)) * pull;
              const dy = (i - 1) * 0 + (cy - (cy + (i - 1) * (size * 1.1))) * pull;
              return (
                <div key={i} style={{ opacity: t * k, transform: `translate(${(1 - t) * -60 + dx}px, ${dy}px) scale(${k * (0.96 + 0.04 * t)})`, transformOrigin: "left center", filter: `blur(${(1 - t) * 10 + pull * 8}px)` }}>
                  <Serif size={size} style={{ color: i === 2 ? C.pink : C.inkBright, fontStyle: i === 1 ? "italic" : "normal" }}>{p}</Serif>
                </div>
              );
            })}
          </div>
          <Dust count={70} pull={pull} cx={cx} cy={cy} seedKey="hook" spread={Math.max(width, height) * 0.7} opacity={0.7 * (f > at(0.5) ? 1 : lin(f, 0, at(0.5)))} />
          {/* titik yang tersisa tepat sebelum logo */}
          <div style={{ position: "absolute", left: cx - 9, top: cy - 9, width: 18, height: 18, borderRadius: 9, background: C.pink, opacity: lin(f, at(0.9), at(0.98)), boxShadow: `0 0 ${40 * pull}px ${C.pink}, 0 0 ${120 * pull}px ${C.pink}88`, transform: `scale(${1 + pull * 0.6})` }} />
        </AbsoluteFill>
      </Chroma>
    </Shake>
  );
};
