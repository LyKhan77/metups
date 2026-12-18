import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { ChapterTitle, Dust, Glow, RingMark, Streak, useBeat, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, lin, out, pop } from "../theme";
import { Bars, SceneLayout } from "../ui";
import { RecordBody } from "./Record";
import { TranscribeBody } from "./Transcribe";

const Chip: React.FC<{ t: number; children: React.ReactNode; sub?: string; accent?: string }> = ({ t, children, sub, accent = C.ivory }) => (
  <div style={{ opacity: t, transform: `translateY(${(1 - t) * 18}px) scale(${0.96 + 0.04 * t})`, padding: "16px 26px", borderRadius: 20, background: "rgba(239,233,220,0.06)", boxShadow: `inset 0 0 0 1.5px ${accent}55`, minWidth: 250 }}>
    <div style={{ fontSize: 26, fontWeight: 600, color: C.inkBright, letterSpacing: "-0.01em" }}>{children}</div>
    {sub && <div style={{ fontSize: 16, color: C.inkMuted, marginTop: 4 }}>{sub}</div>}
  </div>
);

/** Bab 06: suara masuk ke cincin yang tertutup di atas server milikmu; model bisa kamu pilih sendiri; lisensi MIT. */
export const Yours: React.FC<SceneProps> = ({ dur, num = "06" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const draw = ease(f, at(0.04), at(0.34));
  const closed = f >= at(0.34) ? Math.max(0, 1 - (f - at(0.34)) / 18) : 0;
  const flow = lin(f, at(0.0), at(0.3));
  const ring = 330;
  const t = (a: number) => out(f, at(a), at(a + 0.1));
  const leds = [0, 1, 2].map((i) => (Math.floor(f / (8 + i * 3)) % 2 ? C.green : "#2a6b4d"));
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="72%" y="40%" size={1100} color={C.pink} opacity={0.08 + 0.16 * closed} />
      <Dust count={30} pull={0} cx={900} cy={500} seedKey="yours" spread={800} opacity={0.3} />
      <SceneLayout title={<ChapterTitle num={num} title="Yours to run." sub="Audio stays on your server. Your model, your rules." f={f} fps={fps} />}>
        <div style={{ position: "relative", width: 900, height: isV ? 760 : 640 }}>
          {/* gelombang suara masuk dari kiri */}
          <div style={{ position: "absolute", left: 0, top: 150, opacity: 1 - lin(f, at(0.3), at(0.4)) }}>
            <Bars n={26} w={250 * flow + 20} h={80} phase={f} seed="y" color={C.inkSoft} />
          </div>
          {/* cincin tertutup dengan server di dalamnya */}
          <div style={{ position: "absolute", left: 480 - ring / 2, top: 20, width: ring, height: ring, display: "grid", placeItems: "center" }}>
            <RingMark size={ring} draw={draw} id="yours" glow={0.4 + closed} dotScale={1 + 0.5 * closed} />
            <div style={{ position: "absolute", display: "flex", flexDirection: "column", gap: 12, opacity: out(f, at(0.12), at(0.24)), transform: `scale(${0.8 + 0.2 * out(f, at(0.12), at(0.24))})` }}>
              {[0, 1, 2].map((i) => (
                <div key={i} style={{ width: 150, height: 44, borderRadius: 12, background: C.surface, boxShadow: "inset 0 0 0 1.5px rgba(239,233,220,0.25)", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px" }}>
                  <span style={{ width: 54, height: 6, borderRadius: 3, background: "rgba(239,233,220,0.25)" }} />
                  <span style={{ width: 10, height: 10, borderRadius: 5, background: leds[i], boxShadow: `0 0 10px ${leds[i]}` }} />
                </div>
              ))}
            </div>
          </div>
          <Streak y={190} x={480} opacity={closed * 0.8} width={700} />
          <div style={{ position: "absolute", left: 0, right: 0, top: isV ? 410 : 390, display: "flex", flexWrap: "wrap", gap: 16, justifyContent: "center" }}>
            <Chip t={t(0.38)} accent={C.green}>Audio stays on your server</Chip>
            <Chip t={t(0.5)} accent={C.pink} sub="OpenRouter · OpenAI · Gemini · Groq · Ollama · LM Studio…">Bring your own model</Chip>
            <Chip t={t(0.62)} accent={C.gold}>MIT licensed</Chip>
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: isV ? 130 : 24, textAlign: "center", fontFamily: FONT.sans, fontSize: 18, color: C.inkMuted, opacity: t(0.76) }}>Metups warns before sending transcripts outside your network.</div>
        </div>
      </SceneLayout>
    </AbsoluteFill>
  );
};

/** Potongan vertikal: rekam lalu transkripsi dalam satu bab. */
export const RecordTranscribe: React.FC<SceneProps> = ({ dur, num = "01" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = Math.round(dur * 0.46);
  return (
    <AbsoluteFill style={{ background: C.canvas }}>
      <Glow x="50%" y="62%" size={1300} color={C.orange} opacity={0.07} />
      <SceneLayout title={<ChapterTitle num={num} title="Record. Transcribed." sub="Whisper runs on your own hardware, in English or Indonesian." f={f} fps={fps} />}>
        <div style={{ position: "relative", width: 900, height: 780 }}>
          <Sequence durationInFrames={a}>
            <RecordBody dur={a} />
          </Sequence>
          <Sequence from={a} durationInFrames={dur - a}>
            <div style={{ position: "absolute", inset: 0, opacity: out(f - a, 0, 8) }}>
              <TranscribeBody dur={dur - a} />
            </div>
          </Sequence>
        </div>
      </SceneLayout>
    </AbsoluteFill>
  );
};
