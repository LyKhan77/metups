import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { ChapterTitle, Glow, useBeat, useIsV, type SceneProps } from "../cinema";
import { DEMO, seg, type Seg } from "../data";
import { C, FONT, ease, lin, out, pop } from "../theme";
import { Av, Bars, SceneLayout, Tag, Typed, Win } from "../ui";

export const STAGES = ["Preparing audio", "Transcribing speech", "Separating speakers", "Aligning the transcript", "Recognising speakers", "Indexing for search", "Creating the summary"];
const secOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export const SpeakerColor = (i: number) => C.speakers[i % C.speakers.length]!;

/** Satu baris transkrip. `named` 0..1 mengubah avatar abu "?" menjadi pembicara berwarna dengan namanya. */
export const Line: React.FC<{ s: Seg; f: number; start: number; named?: number; typed?: boolean; hl?: number; width?: number }> = ({ s, f, start, named = 0, typed = true, hl = 0, width = 800 }) => {
  const t = out(f, start, start + 10);
  const col = SpeakerColor(s.speaker);
  return (
    <div style={{ display: "flex", gap: 16, width, opacity: t, transform: `translateY(${(1 - t) * 14}px)`, padding: "10px 14px", borderRadius: 14, background: hl > 0 ? `rgba(255,79,139,${0.14 * hl})` : "transparent", boxShadow: hl > 0 ? `inset 0 0 0 2px rgba(255,79,139,${0.7 * hl}), 0 0 ${30 * hl}px rgba(255,79,139,${0.35 * hl})` : undefined }}>
      <div style={{ transform: `scale(${1 + 0.15 * Math.sin(Math.PI * Math.min(1, named))})` }}>
        <Av name={named > 0.5 ? DEMO.speakers[s.speaker]! : "?"} color={named > 0.5 ? col : C.inkMuted} size={42} />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 16, color: C.inkMuted, display: "flex", gap: 10, fontFamily: FONT.mono }}>
          <span style={{ color: named > 0.5 ? col : C.inkMuted, fontFamily: FONT.sans, fontWeight: 600 }}>{named > 0.5 ? DEMO.speakers[s.speaker] : "Unknown speaker"}</span>
          {s.t}
        </div>
        <div style={{ fontSize: 22, lineHeight: 1.35, color: C.ink }}>{typed ? <Typed text={s.text} f={f} start={start + 4} cps={1.15} caret /> : s.text}</div>
      </div>
    </div>
  );
};

export const MeetingHead: React.FC<{ status: string; tone: "amber" | "green"; f: number }> = ({ status, tone }) => (
  <div style={{ position: "absolute", left: 48, top: 54, right: 48 }}>
    <div style={{ fontSize: 38, fontWeight: 600, letterSpacing: "-0.03em", color: C.inkBright }}>{DEMO.title}</div>
    <div style={{ marginTop: 10, display: "flex", gap: 14, alignItems: "center", color: C.inkMuted, fontSize: 18 }}>
      {DEMO.meta}
      <Tag tone={tone}>{status}</Tag>
    </div>
  </div>
);

export const TranscribeBody: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const H = isV ? 780 : 620;
  const stage = f < at(0.16) ? 0 : 1;
  const lines = DEMO.showcase.map(seg).slice(0, isV ? 4 : 2);
  const starts = lines.map((_, i) => at(0.2 + i * 0.13));
  const lang = pop(f, fps, at(0.26));
  const gpu = pop(f, fps, at(0.32));
  return (
    <Win w={900} h={H} scale={isV ? 1 : 1.28} tilt={ease(f, 0, dur, 0.6, 0.2)} title="metups · Meetings">
      <MeetingHead status={STAGES[stage]!} tone="amber" f={f} />
      <div style={{ position: "absolute", left: 48, top: 160, display: "flex", gap: 10, flexWrap: "wrap", width: 804 }}>
        {STAGES.map((s, i) => (
          <span key={s} style={{ padding: "6px 14px", borderRadius: 999, fontSize: 14, background: i === stage ? "rgba(255,79,139,0.18)" : "rgba(239,233,220,0.05)", color: i === stage ? C.pink : i < stage ? C.green : C.inkMuted, boxShadow: i === stage ? "inset 0 0 0 1px rgba(255,79,139,0.5)" : undefined }}>{i < stage ? "✓ " : ""}{s}</span>
        ))}
      </div>
      <div style={{ position: "absolute", left: 48, top: 252, display: "flex", gap: 12 }}>
        <span style={{ opacity: lang, transform: `scale(${0.8 + 0.2 * lang})` }}><Tag tone="neutral">{DEMO.language} · auto-detected</Tag></span>
        <span style={{ opacity: gpu, transform: `scale(${0.8 + 0.2 * gpu})` }}><Tag tone="pink">Whisper large-v3-turbo · your GPU</Tag></span>
      </div>
      <div style={{ position: "absolute", left: 48, right: 48, top: 308, opacity: lin(f, 0, 12) }}>
        <Bars n={72} w={804} h={44} phase={f} seed="tr" active={f < at(0.86) ? 1 : 0.2} color={C.inkSoft} />
      </div>
      <div style={{ position: "absolute", left: 34, top: 372, display: "flex", flexDirection: "column", gap: 2 }}>
        {lines.map((s, i) => (
          <Line key={s.id} s={s} f={f} start={starts[i]!} typed />
        ))}
      </div>
    </Win>
  );
};

export const Transcribe: React.FC<SceneProps> = ({ dur, num = "02" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="72%" y="50%" size={1100} color={C.orange} opacity={0.06} />
      <SceneLayout title={<ChapterTitle num={num} title="Transcribed on your hardware." sub="Whisper detects English or Indonesian by itself." f={f} fps={fps} />}>
        <TranscribeBody dur={dur} />
      </SceneLayout>
    </AbsoluteFill>
  );
};
