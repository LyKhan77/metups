import React from "react";
import { Composition } from "remotion";
import { Promo } from "./promo/Promo";
import { CUTS } from "./promo/timeline";
import { TutorialSetup } from "./tutorial/TutorialSetup";

const FPS = 60;

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Promo16x9" component={Promo} fps={FPS} width={1920} height={1080} durationInFrames={Math.round(CUTS.master.total * FPS)} defaultProps={{ cut: "master" as const, withAudio: true, withMusic: true }} />
    <Composition id="Promo9x16" component={Promo} fps={FPS} width={1080} height={1920} durationInFrames={Math.round(CUTS.cut.total * FPS)} defaultProps={{ cut: "cut" as const, withAudio: true, withMusic: true }} />
    <Composition id="TutorialSetup" component={TutorialSetup} fps={30} width={1280} height={720} durationInFrames={660} />
  </>
);
