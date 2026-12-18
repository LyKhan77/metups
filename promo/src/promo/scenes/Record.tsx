import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { ChapterTitle, Glow, Shake, useBeat, useIsV, type SceneProps } from "../cinema";
import { C, FONT, ease, lin, out, pop, track } from "../theme";
import { Bars, Cursor, Pill, SceneLayout, Win } from "../ui";

const MicIcon: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="#1a0b08" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

/** Bab 01: pilih sumber audio, setuju, mulai merekam, lalu unggah berkas. Label dari antarmuka asli (recorder.*, audioSource.*). */
export const RecordBody: React.FC<{ dur: number; compact?: boolean }> = ({ dur, compact }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isV = useIsV();
  const at = useBeat(dur);
  const W = 900;
  const H = isV ? 780 : 620;
  const bs = isV ? 168 : 140; // tombol rekam
  const y0 = isV ? 270 : 214;
  const checkAt = at(0.2);
  const startAt = at(0.38);
  const tabAt = at(0.66);
  const upAt = at(0.74);
  const recording = f >= startAt && f < tabAt;
  const upload = f >= tabAt;
  const timer = Math.floor(ease(f, startAt, tabAt, 0, 23));
  const ck = out(f, checkAt, checkAt + 8);
  const cursor = track(f, [
    [0, W - 180, 120],
    [checkAt - 10, 86, H - 70],
    [startAt - 12, W / 2 + 10, y0 + bs / 2],
    [at(0.58), W / 2 + 10, y0 + bs / 2],
    [tabAt - 2, 300, 150],
    [upAt + 20, 560, 410],
    [at(0.9), 640, H - 150],
  ]);
  const btnDown = f >= startAt && f < startAt + 7;
  const ripple = (a: number) => (f >= a && f <= a + 16 ? (f - a) / 16 : 0);
  const prog = ease(f, upAt + 6, at(0.9), 0, 1);
  const finish = out(f, at(0.9), at(0.97));
  return (
    <Win w={W} h={H} scale={isV ? 1 : 1.28} tilt={ease(f, 0, dur, 1, 0.3)} title="metups · Record meeting">
      <div style={{ position: "absolute", left: 48, top: 66, fontSize: 38, fontWeight: 600, letterSpacing: "-0.03em", color: C.inkBright }}>Record meeting</div>
      <div style={{ position: "absolute", left: 48, top: 126, fontSize: 18, color: C.inkMuted }}>Audio source</div>
      <div style={{ position: "absolute", left: 48, top: 160, display: "flex", gap: 12 }}>
        <Pill active={!upload}>Record in the browser</Pill>
        <Pill active={upload}>Upload a file</Pill>
      </div>
      {!upload && (
        <>
          <div style={{ position: "absolute", left: W / 2 - bs / 2, top: y0, width: bs, height: bs, borderRadius: "50%", background: `linear-gradient(135deg, ${C.pink}, ${C.orange})`, display: "grid", placeItems: "center", transform: `scale(${btnDown ? 0.93 : 1 + (recording ? 0.04 * Math.sin(f / 7) : 0)})`, boxShadow: `0 0 ${recording ? 90 + 30 * Math.sin(f / 7) : 50}px ${C.pink}${recording ? "aa" : "66"}` }}>
            {recording ? <div style={{ width: 46, height: 46, borderRadius: 11, background: "#1a0b08" }} /> : <MicIcon s={62} />}
          </div>
          <div style={{ position: "absolute", left: 0, width: W, top: y0 + bs + 20, textAlign: "center", fontSize: 24, color: recording ? C.red : C.inkSoft, fontWeight: 500 }}>{recording ? "● Recording" : "Start recording"}</div>
          <div style={{ position: "absolute", left: 0, width: W, top: y0 + bs + 56, textAlign: "center", fontFamily: FONT.mono, fontSize: 48, letterSpacing: "0.04em", color: C.inkBright }}>{`00:${String(timer).padStart(2, "0")}`}</div>
          <div style={{ position: "absolute", left: (W - 560) / 2, top: y0 + bs + 128, opacity: recording ? 1 : 0.25 }}>
            <Bars n={48} w={560} h={isV ? 70 : 44} phase={f} seed="rec" active={recording ? 1 : 0.1} />
          </div>
        </>
      )}
      {upload && (
        <>
          <div style={{ position: "absolute", left: 48, right: 48, top: 250, height: 190, borderRadius: 22, border: `2px dashed ${C.inkMuted}66`, display: "grid", placeItems: "center", alignContent: "center", gap: 8, textAlign: "center", color: C.inkSoft, fontSize: 24, opacity: 1 - lin(f, upAt, upAt + 10) * 0.7 }}>
            <div>Drag the recording file here</div>
            <div style={{ fontSize: 16, color: C.inkMuted }}>mp3, wav, m4a, mp4, webm, ogg, flac · up to 3 hours</div>
            <span style={{ marginTop: 6, padding: "8px 22px", borderRadius: 999, fontSize: 17, background: "rgba(239,233,220,0.08)", boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.2)" }}>Choose file</span>
          </div>
          <div style={{ position: "absolute", left: 72, right: 72, top: 262 + 18 * (1 - pop(f, fps, upAt + 2)), height: 150, borderRadius: 18, background: C.surface, boxShadow: "inset 0 0 0 1px rgba(239,233,220,0.14)", padding: "24px 28px", opacity: pop(f, fps, upAt + 2) }}>
            <div style={{ fontSize: 26, fontWeight: 600, color: C.inkBright }}>sprint-sync.wav</div>
            <div style={{ fontSize: 18, color: C.inkMuted, marginTop: 6 }}>62 s · audio</div>
            <div style={{ marginTop: 22, height: 10, borderRadius: 5, background: "rgba(239,233,220,0.1)", overflow: "hidden" }}>
              <div style={{ width: `${prog * 100}%`, height: "100%", background: `linear-gradient(90deg, ${C.pink}, ${C.orange})` }} />
            </div>
          </div>
          <div style={{ position: "absolute", left: 0, width: W, top: isV ? 540 : 456, textAlign: "center", opacity: finish }}>
            <span style={{ display: "inline-block", padding: "16px 40px", borderRadius: 999, background: `linear-gradient(135deg, ${C.pink}, ${C.orange})`, color: "#1a0b08", fontSize: 24, fontWeight: 600, boxShadow: `0 0 50px ${C.pink}66` }}>Finish & process</span>
          </div>
        </>
      )}
      <div style={{ position: "absolute", left: 48, bottom: 34, display: "flex", alignItems: "center", gap: 14, fontSize: 18, color: C.inkSoft }}>
        <span style={{ width: 26, height: 26, borderRadius: 7, boxShadow: `inset 0 0 0 2px ${ck > 0.5 ? C.pink : C.inkMuted}`, background: ck > 0.5 ? C.pink : "transparent", display: "grid", placeItems: "center", color: "#1a0b08", fontSize: 18, fontWeight: 700 }}>{ck > 0.5 ? "✓" : ""}</span>
        All participants have been told that this meeting is recorded.
      </div>
      <Cursor x={cursor.x} y={cursor.y} ripple={Math.max(ripple(checkAt), ripple(startAt), ripple(tabAt), ripple(at(0.93)))} />
    </Win>
  );
};

export const Record: React.FC<SceneProps> = ({ dur, num = "01" }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = useBeat(dur);
  return (
    <Shake hits={[at(0.38)]} power={4}>
      <AbsoluteFill style={{ background: C.canvas }}>
        <Glow x="72%" y="50%" size={1100} color={C.pink} opacity={0.07} />
        <SceneLayout title={<ChapterTitle num={num} title="Record or upload." sub="Right from your browser, or drop in a file." f={f} fps={fps} />}>
          <RecordBody dur={dur} />
        </SceneLayout>
      </AbsoluteFill>
    </Shake>
  );
};
