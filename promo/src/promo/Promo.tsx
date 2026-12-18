import React from "react";
import { AbsoluteFill, Series, useCurrentFrame, useVideoConfig } from "remotion";
import "./fonts";
import { Soundtrack } from "./audio";
import { Backdrop, Grain, IrisScene, Letterbox, OrientationContext, Vignette, type SceneProps } from "./cinema";
import { Feedback } from "./scenes/Feedback";
import { Hook } from "./scenes/Hook";
import { AskComi } from "./scenes/Comi";
import { Recap } from "./scenes/Recap";
import { Record } from "./scenes/Record";
import { Speakers } from "./scenes/Speakers";
import { Transcribe } from "./scenes/Transcribe";
import { RecordTranscribe, Yours } from "./scenes/Yours";
import { Live } from "./scenes/Live";
import { Reveal } from "./scenes/Reveal";
import { C, FONT, ease } from "./theme";
import { CUTS, type CutName, type SceneId } from "./timeline";

const SCENES: Record<SceneId, React.FC<SceneProps>> = {
  hook: Hook,
  reveal: Reveal,
  record: Record,
  transcribe: Transcribe,
  speakers: Speakers,
  recap: Recap,
  comi: AskComi,
  live: Live,
  yours: Yours,
  rt: RecordTranscribe,
  feedback: Feedback,
};

export const Promo: React.FC<{ cut: CutName; withAudio?: boolean; withMusic?: boolean }> = ({ cut, withAudio = true, withMusic = false }) => {
  const { fps, width, height } = useVideoConfig();
  const f = useCurrentFrame();
  const { scenes } = CUTS[cut];
  let acc = 0;
  let chapter = 0;
  const frames = scenes.map((s) => {
    const from = Math.round(acc * fps);
    acc += s.sec;
    return { from, d: Math.round(acc * fps) - from };
  });
  // Batang layar lebar menutup hook dan reveal, lalu membuka saat bab pertama mekar.
  const openAt = frames[2]!.from;
  const bars = 1 - ease(f, openAt, openAt + 20);
  return (
    <OrientationContext.Provider value={height > width}>
      <AbsoluteFill style={{ background: C.canvas, color: C.ink, fontFamily: FONT.sans, overflow: "hidden" }}>
        <Backdrop />
        <Series>
          {scenes.map((s, i) => {
            const Scene = SCENES[s.id];
            const d = frames[i]!.d;
            if (s.id !== "hook" && s.id !== "reveal" && s.id !== "feedback") chapter++;
            const num = String(chapter).padStart(2, "0");
            return (
              <Series.Sequence key={i} durationInFrames={d}>
                {s.iris ? (
                  <IrisScene dur={d} enter={s.iris.enter} exit={s.iris.exit}>
                    <Scene dur={d} num={num} />
                  </IrisScene>
                ) : (
                  <Scene dur={d} num={num} />
                )}
              </Series.Sequence>
            );
          })}
        </Series>
        {withAudio && <Soundtrack cut={cut} starts={scenes.map((s, i) => ({ id: s.id, from: frames[i]!.from, d: frames[i]!.d }))} music={withMusic} />}
        <Vignette />
        <Grain />
        {width > height && <Letterbox amount={bars} />}
      </AbsoluteFill>
    </OrientationContext.Provider>
  );
};
