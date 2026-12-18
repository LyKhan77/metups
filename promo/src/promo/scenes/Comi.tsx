import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { ComiFig } from "../comi";
import { ChapterTitle, Glow, Shake, useBeat, useIsV, type SceneProps } from "../cinema";
import { DEMO, seg } from "../data";
import { C, FONT, ease, lin, out, pop } from "../theme";
import { Av, CiteChip, SceneLayout, Typed, Win } from "../ui";
import { SpeakerColor } from "./Transcribe";

export const ComiBody: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const H = isV ? 780 : 620;
  const q1 = DEMO.comi[0]!;
  const q2 = DEMO.comi[1]!;
  // fase: 0 siaga, 1 berpikir (q1), 2 menjawab, 3 siaga, 4 berpikir (q2), 5 tak ketemu
  const think1 = [at(0.26), at(0.38)];
  const ans1 = [at(0.38), at(0.6)];
  const think2 = [at(0.76), at(0.84)];
  const compress = Math.max(out(f, think1[0]!, think1[0]! + 12) * (f < think1[1]! ? 1 : 1 - out(f, think1[1]!, think1[1]! + 10)), out(f, think2[0]!, think2[0]! + 10) * (f < think2[1]! ? 1 : 1 - out(f, think2[1]!, think2[1]! + 8)));
  const notfound = out(f, think2[1]!, think2[1]! + 12);
  const status = f < think1[0]! ? "ready to help" : f < think1[1]! ? "searching the meetings…" : f < at(0.64) ? "answering" : f < think2[0]! ? "ready to help" : f < think2[1]! ? "searching the meetings…" : "could not find the data";
  const spin = compress > 0.05 ? f * 9 : 0;
  const bubble = (t: number): React.CSSProperties => ({ opacity: out(f, t, t + 8), transform: `translateY(${(1 - out(f, t, t + 8)) * 14}px)` });
  const src = (i: number, id: number) => {
    const s = seg(id);
    const p = pop(f, fps, at(0.56 + i * 0.05));
    return (
      <div key={id} style={{ opacity: p, transform: `translateX(${(1 - p) * 24}px)`, padding: "12px 14px", borderRadius: 14, background: "rgba(239,233,220,0.05)", boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.1)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.inkMuted }}>
          <span>{DEMO.title}</span> <CiteChip id={id} size={11} />
        </div>
        <div style={{ marginTop: 6, fontSize: 15, lineHeight: 1.3, color: C.inkSoft }}>{s.text.length > 96 ? s.text.slice(0, 93) + "…" : s.text}</div>
      </div>
    );
  };
  return (
    <Win w={900} h={H} scale={isV ? 1 : 1.28} tilt={ease(f, 0, dur, -0.3, 0.3)} title="metups · Ask Comi">
      <div style={{ position: "absolute", left: 40, top: 48, display: "flex", alignItems: "center", gap: 18 }}>
        <ComiFig size={118} id="scene" compress={compress} squint={notfound} spin={spin} frame={f} glow={1 - 0.65 * notfound} bob={Math.sin(f / 22) * 3 * (1 - compress)} />
        <div>
          <div style={{ fontFamily: FONT.serif, fontSize: 60, lineHeight: 1, color: C.inkBright }}>Comi</div>
          <div style={{ fontSize: 18, color: notfound > 0.5 ? C.gold : C.inkMuted, marginTop: 4 }}>Meeting assistant · {status}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 40, top: 190, width: 520 }}>
        <div style={{ display: "flex", justifyContent: "flex-end", ...bubble(at(0.08)) }}>
          <div style={{ padding: "12px 22px", borderRadius: 22, background: C.raised, fontSize: 20, color: C.inkBright }}><Typed text={q1.q} f={f} start={at(0.08)} cps={1.2} /></div>
        </div>
        <div style={{ marginTop: 18, fontSize: 19, lineHeight: 1.35, color: C.ink, minHeight: 100, ...bubble(ans1[0]!) }}>
          <Typed text={q1.answer} f={f} start={ans1[0]!} cps={1.6} caret={false} />
          {f > ans1[1]! - 6 && q1.cites.map((c) => <CiteChip key={c} id={c} size={14} />)}
        </div>
        <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end", ...bubble(at(0.66)) }}>
          <div style={{ padding: "12px 22px", borderRadius: 22, background: C.raised, fontSize: 20, color: C.inkBright }}><Typed text={q2.q} f={f} start={at(0.66)} cps={1.2} /></div>
        </div>
        <div style={{ marginTop: 16, fontSize: 19, lineHeight: 1.35, color: C.ink, opacity: notfound, transform: `translateY(${(1 - notfound) * 12}px)` }}>{q2.answer}</div>
      </div>
      <div style={{ position: "absolute", right: 36, top: 190, width: 262, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 21, fontWeight: 600, color: C.inkBright, opacity: lin(f, at(0.5), at(0.56)) }}>Answer sources</div>
        {q1.cites.map((c, i) => src(i, c))}
        <div style={{ fontSize: 14, color: C.inkMuted, lineHeight: 1.4, opacity: lin(f, at(0.04), at(0.12)) * (1 - 0.0) }}>{f < at(0.5) ? "Comi only reads meetings you attended or can access as an admin." : ""}</div>
      </div>
      <div style={{ position: "absolute", left: 40, bottom: 34, width: 520, height: 64, borderRadius: 22, boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.16)", background: C.surface, display: "flex", alignItems: "center", padding: "0 22px", fontSize: 19, color: C.inkMuted }}>Ask about a meeting…<span style={{ marginLeft: "auto", fontSize: 13 }}>Only from meetings you attended</span></div>
    </Win>
  );
};

export const AskComi: React.FC<SceneProps> = ({ dur, num = "05" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = useBeat(dur);
  return (
    <Shake hits={[at(0.26), at(0.84)]} power={3}>
      <AbsoluteFill style={{ background: C.canvas }}>
        <Glow x="72%" y="48%" size={1200} color={C.magenta} opacity={0.08} />
        <SceneLayout title={<ChapterTitle num={num} title="Ask Comi." sub="Answers from the meetings you attended, or an honest “not found.”" f={f} fps={fps} />}>
          <ComiBody dur={dur} />
        </SceneLayout>
      </AbsoluteFill>
    </Shake>
  );
};
