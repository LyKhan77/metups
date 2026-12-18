import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { ChapterTitle, Glow, Shake, Streak, useBeat, useIsV, type SceneProps } from "../cinema";
import { DEMO, seg } from "../data";
import { C, FONT, ease, lin, out, pop, track } from "../theme";
import { Av, Bars, CiteChip, Cursor, SceneLayout, Tag, Win } from "../ui";
import { MeetingHead, SpeakerColor } from "./Transcribe";

const secOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const Label: React.FC<{ children: React.ReactNode; y: number; t: number }> = ({ children, y, t }) => (
  <div style={{ position: "absolute", left: 48, top: y, fontSize: 15, letterSpacing: "0.16em", textTransform: "uppercase", color: C.inkMuted, opacity: t }}>{children}</div>
);

/** Satu butir: teks di kiri, chip kutipan rata kanan (posisi chip jadi tetap, supaya kursor tepat sasaran). */
const Row: React.FC<{ y: number; t: number; text: React.ReactNode; cites: number[]; hot?: number; hotId?: number; owner?: number }> = ({ y, t, text, cites, hot = 0, hotId, owner }) => (
  <div style={{ position: "absolute", left: 48, right: 48, top: y, height: 70, display: "flex", alignItems: "center", gap: 14, padding: "0 14px 0 18px", borderRadius: 14, background: "rgba(239,233,220,0.045)", opacity: t, transform: `translateY(${(1 - t) * 16}px)` }}>
    {owner !== undefined && <Av name={DEMO.speakers[owner]!} color={SpeakerColor(owner)} size={30} />}
    <div style={{ flex: 1, fontSize: 17, lineHeight: 1.25, color: C.ink }}>{text}</div>
    {/* kolom chip kiri-rata dengan lebar tetap: chip pertama selalu di titik yang sama, jadi kursor tepat sasaran */}
    <div style={{ width: 372, display: "flex", flexWrap: "wrap", alignContent: "flex-start", alignSelf: "stretch", paddingTop: 8 }}>{cites.map((c) => <CiteChip key={c} id={c} size={13} hot={c === hotId ? hot : 0} />)}</div>
  </div>
);

export const RecapBody: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const H = isV ? 780 : 620;
  const W = 900;
  const dec = DEMO.decisions[0]!;
  const act0 = DEMO.actions[0]!;
  const act1 = DEMO.actions[1]!;
  const open = DEMO.open[0]!;
  const ownerIdx = (name: string) => Math.max(0, DEMO.speakers.indexOf(name));
  const sec = (t: number) => out(f, at(t), at(t + 0.08));
  // dua klik: kutipan keputusan lalu kutipan tugas
  const c1 = at(0.4);
  const c2 = at(0.66);
  const hot1 = f >= c1 && f < c2 ? out(f, c1, c1 + 8) : 0;
  const hot2 = f >= c2 ? out(f, c2, c2 + 8) : 0;
  const show1 = out(f, c1 + 4, c1 + 14) * (f < c2 ? 1 : 1 - out(f, c2 - 6, c2));
  const show2 = out(f, c2 + 4, c2 + 14);
  const s1 = seg(dec.cites[0]!);
  const s2 = seg(act0.cites[0]!);
  const playT = f >= c2 ? secOf(s2.t) : f >= c1 ? secOf(s1.t) : 0;
  const cursor = track(f, [
    [0, 620, 560],
    [c1 - 14, 540, 190],
    [c1 + 24, 540, 190],
    [c2 - 12, 540, 296],
    [c2 + 30, 540, 296],
  ]);
  const rp = (a: number) => (f >= a && f <= a + 16 ? (f - a) / 16 : 0);
  const drop = ease(f, at(0.84), at(0.96));
  const popCard = (s: typeof s1, y: number, show: number) => (
    <div style={{ position: "absolute", left: 90, right: 90, top: y, opacity: show, transform: `translateY(${(1 - show) * 12}px)`, zIndex: 20 }}>
      <div style={{ borderRadius: 18, padding: "14px 20px", background: C.raised, boxShadow: `0 24px 60px rgba(0,0,0,0.6), inset 0 0 0 2px rgba(255,79,139,0.8), 0 0 40px rgba(255,79,139,0.35)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, color: C.inkMuted }}>
          <Av name={DEMO.speakers[s.speaker]!} color={SpeakerColor(s.speaker)} size={26} />
          <span style={{ color: SpeakerColor(s.speaker), fontWeight: 600 }}>{DEMO.speakers[s.speaker]}</span>
          <span style={{ fontFamily: FONT.mono }}>{s.t}</span>
        </div>
        <div style={{ marginTop: 6, fontSize: 20, lineHeight: 1.3, color: C.inkBright }}>“{s.text}”</div>
      </div>
    </div>
  );
  return (
    <Win w={W} h={H} scale={isV ? 1 : 1.28} tilt={ease(f, 0, dur, 0.5, 0)} title="metups · Meetings">
      <MeetingHead status="Done" tone="green" f={f} />
      <Label y={138} t={sec(0.04)}>Decisions</Label>
      <Row y={164} t={sec(0.06)} text={dec.text} cites={dec.cites} hot={hot1} hotId={dec.cites[0]} />
      <Label y={244} t={sec(0.14)}>Action items</Label>
      <Row y={270} t={sec(0.16)} owner={ownerIdx(act0.owner)} text={act0.text} cites={act0.cites} hot={hot2} hotId={act0.cites[0]} />
      <Row y={346} t={sec(0.22)} owner={ownerIdx(act1.owner)} text={act1.text} cites={act1.cites} />
      <Label y={426} t={sec(0.28)}>Open questions</Label>
      <Row y={452} t={sec(0.3)} text={open.text} cites={open.cites} />
      {/* butir tanpa sumber: dibuang (aturan "tanpa sumber, tanpa klaim") */}
      <div style={{ position: "absolute", right: 48, top: 54, display: "flex", alignItems: "center", gap: 12, padding: "10px 18px", borderRadius: 14, background: C.raised, boxShadow: "inset 0 0 0 1px rgba(255,122,107,0.5)", opacity: lin(f, at(0.8), at(0.86)) * (1 - 0.35 * drop), fontSize: 16, color: C.inkMuted, transform: `translateX(${drop * 12}px)` }}>
        <span style={{ textDecoration: drop > 0.3 ? "line-through" : "none", textDecorationColor: C.red }}>Budget approved for Q3</span>
        <Tag tone="amber" style={{ opacity: drop }}>no source → dropped</Tag>
      </div>
      {popCard(s1, 238, show1)}
      {popCard(s2, 344, show2)}
      {/* pemutar */}
      <div style={{ position: "absolute", left: 48, right: 48, bottom: 30, height: 56, borderRadius: 28, background: C.surface, boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.1)", display: "flex", alignItems: "center", gap: 18, padding: "0 22px" }}>
        <div style={{ width: 0, height: 0, borderLeft: `16px solid ${C.ivory}`, borderTop: "10px solid transparent", borderBottom: "10px solid transparent" }} />
        <div style={{ fontFamily: FONT.mono, fontSize: 15, color: C.inkSoft, width: 150, whiteSpace: "nowrap" }}>{`00:${String(Math.round(ease(f, c1, c1 + 12, 0, playT > 0 ? playT : 0))).padStart(2, "0")} / 01:02`}</div>
        <div style={{ position: "relative", flex: 1 }}>
          <Bars n={60} w={600} h={30} phase={0} seed="pl" active={0} color={C.inkMuted} />
          <div style={{ position: "absolute", left: `${(playT / 62) * 100}%`, top: -8, bottom: -8, width: 3, borderRadius: 2, background: C.pink, boxShadow: `0 0 16px ${C.pink}`, opacity: playT > 0 ? 1 : 0 }} />
        </div>
      </div>
      <Cursor x={cursor.x} y={cursor.y} ripple={Math.max(rp(c1), rp(c2))} opacity={f > at(0.8) ? 0 : 1} />
    </Win>
  );
};

export const Recap: React.FC<SceneProps> = ({ dur, num = "04" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = useBeat(dur);
  const lit = (a: number) => (f >= at(a) ? Math.max(0, 1 - (f - at(a)) / 18) : 0);
  const flash = Math.max(lit(0.4), lit(0.66));
  return (
    <Shake hits={[at(0.4), at(0.66)]} power={3}>
      <AbsoluteFill style={{ background: C.canvas }}>
        <Glow x="72%" y="50%" size={1200} color={C.pink} opacity={0.07 + 0.12 * flash} />
        <Streak y="40%" x="72%" opacity={flash * 0.7} width={1000} />
        <SceneLayout title={<ChapterTitle num={num} title="Every claim cites its source." sub="No source, no claim." f={f} fps={fps} />}>
          <RecapBody dur={dur} />
        </SceneLayout>
      </AbsoluteFill>
    </Shake>
  );
};
