"use client";

import { useImperativeHandle, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from "react";
import { formatClock } from "@/lib/format";
import type { LaneBar } from "@/lib/speakerLane";
import { speakerColor } from "@/lib/speakers";
import type { CSSProperties } from "react";
import Icon from "./Icon";
import s from "./AudioPlayer.module.css";
import { useT } from "@/i18n/provider";

/** `play: false` memindahkan posisi tanpa menyalakan suara (mis. tautan dalam ?t= saat halaman dibuka). */
export type AudioPlayerHandle = { seekTo: (seconds: number, opts?: { play?: boolean }) => void };

type Props = {
  src: string;
  durationS: number;
  lane: LaneBar[];
  onTime: (seconds: number) => void;
  ref?: Ref<AudioPlayerHandle>;
};

const SKIP_S = 5;

export default function AudioPlayer({ src, durationS, lane, onTime, ref }: Props) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationS);
  const [failed, setFailed] = useState(false);

  const clamp = (t: number) => Math.min(Math.max(0, t), duration);

  function setTime(t: number) {
    const el = audio.current;
    if (!el) return;
    const next = clamp(t);
    el.currentTime = next;
    setCurrent(next);
    onTime(next);
  }

  function play() {
    void audio.current?.play()?.catch(() => setPlaying(false)); // kebijakan autoplay browser bisa menolak
  }

  useImperativeHandle(ref, () => ({
    seekTo(seconds: number, opts?: { play?: boolean }) {
      setTime(seconds);
      if (opts?.play !== false) play();
    },
  }));

  function toggle() {
    if (playing) audio.current?.pause();
    else play();
  }

  function onKey(e: KeyboardEvent) {
    const now = audio.current?.currentTime ?? current;
    const moves: Record<string, number> = { ArrowRight: now + SKIP_S, ArrowLeft: now - SKIP_S, Home: 0, End: duration };
    if (e.key in moves) {
      e.preventDefault();
      setTime(moves[e.key]);
    }
  }

  function onLaneClick(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setTime(rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * duration : 0);
  }

  const playedBars = duration > 0 ? Math.floor((current / duration) * lane.length) : 0;

  return (
    <div className={s.player}>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => {
          setCurrent(e.currentTarget.currentTime);
          onTime(e.currentTarget.currentTime);
        }}
      />
      <button type="button" className={s.play} aria-label={playing ? "Jeda" : "Putar"} onClick={toggle} disabled={failed}>
        <Icon name={playing ? "pause" : "play"} size={20} />
      </button>
      <div className={`${s.clock} num`}>
        <span className="num">{formatClock(current)}</span>
        <span aria-hidden="true"> / </span>
        <span className="num">{formatClock(duration)}</span>
      </div>
      <div
        className={s.lane}
        data-lane
        role="slider"
        tabIndex={0}
        aria-label={t("audioPlayer.posisi_audio")}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(current)}
        aria-valuetext={t("audioPlayer.valuetext", { current: formatClock(current), total: formatClock(duration) })}
        onClick={onLaneClick}
        onKeyDown={onKey}
      >
        {lane.map((bar, i) => (
          <i key={i} data-played={i < playedBars || undefined} style={{ "--c": speakerColor(bar.speaker), height: `${bar.height}%` } as CSSProperties} />
        ))}
      </div>
      {failed && (
        <p className={s.error} role="alert">
          {t("audioPlayer.audio_tidak_bisa_diputar_muat")}
        </p>
      )}
    </div>
  );
}
