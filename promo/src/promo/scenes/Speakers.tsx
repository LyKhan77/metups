import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { ChapterTitle, Glow, Streak, useBeat, useIsV, type SceneProps } from "../cinema";
import { DEMO, seg } from "../data";
import { C, FONT, ease, lin, out, pop } from "../theme";
import { Av, SceneLayout, Tag, Win } from "../ui";
import { Line, MeetingHead, SpeakerColor } from "./Transcribe";

const secOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export const SpeakersBody: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const H = isV ? 780 : 620;
  const sweep = ease(f, at(0.12), at(0.5), 0, 1);
  const total = 62;
  const lines = DEMO.showcase.map(seg).slice(0, isV ? 4 : 2);
  return (
    <Win w={900} h={H} scale={isV ? 1 : 1.28} tilt={ease(f, 0, dur, 0.4, -0.2)} title="metups · Meetings">
      <MeetingHead status="Recognising speakers" tone="amber" f={f} />
      {/* garis waktu pembicara: tiap segmen berwarna saat pemindai lewat */}
      <div style={{ position: "absolute", left: 48, top: 170, width: 804, height: 54, borderRadius: 12, background: "rgba(239,233,220,0.05)", overflow: "hidden" }}>
        {DEMO.segments.map((s, i) => {
          const a = secOf(s.t) / total;
          const nxt = DEMO.segments[i + 1];
          const b = (nxt ? secOf(nxt.t) : total) / total;
          const lit = sweep * 1 >= a ? 1 : 0;
          return <div key={s.id} style={{ position: "absolute", left: `${a * 100}%`, width: `${(b - a) * 100}%`, top: 6, bottom: 6, borderRadius: 7, background: lit ? SpeakerColor(s.speaker) : C.inkMuted, opacity: lit ? 0.95 : 0.35 }} />;
        })}
        <div style={{ position: "absolute", left: `${sweep * 100}%`, top: 0, bottom: 0, width: 3, background: C.inkBright, boxShadow: `0 0 18px ${C.pink}`, opacity: sweep > 0 && sweep < 1 ? 1 : 0 }} />
      </div>
      {/* tiga orang yang dikenali */}
      <div style={{ position: "absolute", left: 48, top: 246, display: "flex", gap: 14 }}>
        {DEMO.speakers.map((name, i) => {
          const p = pop(f, fps, at(0.34 + i * 0.07));
          return (
            <div key={name} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 18px 10px 10px", borderRadius: 999, background: "rgba(239,233,220,0.06)", boxShadow: `inset 0 0 0 1.5px ${SpeakerColor(i)}88`, opacity: p, transform: `scale(${0.7 + 0.3 * p})` }}>
              <Av name={name} color={SpeakerColor(i)} size={40} />
              <div>
                <div style={{ fontSize: 19, fontWeight: 600, color: C.inkBright }}>{name}</div>
                <div style={{ fontSize: 13, color: C.green }}>Voice matched ✓</div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 34, top: 336, display: "flex", flexDirection: "column", gap: 2 }}>
        {lines.map((s, i) => (
          <Line key={s.id} s={s} f={f} start={0} typed={false} named={out(f, at(0.4 + i * 0.1), at(0.44 + i * 0.1))} />
        ))}
      </div>
      <div style={{ position: "absolute", left: 48, right: 48, bottom: 30, display: "flex", alignItems: "center", gap: 12, fontSize: 17, color: C.inkSoft, opacity: lin(f, at(0.72), at(0.84)) }}>
        <Tag tone="green">🔒</Tag>
        Voice prints stay on your server, only with consent, and can be deleted any time.
      </div>
    </Win>
  );
};

export const Speakers: React.FC<SceneProps> = ({ dur, num = "03" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = useBeat(dur);
  const flash = f >= at(0.5) ? Math.max(0, 1 - (f - at(0.5)) / 16) : 0;
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="72%" y="50%" size={1100} color={C.magenta} opacity={0.07 + 0.1 * flash} />
      <Streak y="50%" x="72%" opacity={flash * 0.6} width={900} color={C.pink} />
      <SceneLayout title={<ChapterTitle num={num} title="Names on every line." sub="Voices matched with consent, stored only on your server." f={f} fps={fps} />}>
        <SpeakersBody dur={dur} />
      </SceneLayout>
    </AbsoluteFill>
  );
};
