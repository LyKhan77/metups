"use client";

import { useState } from "react";
import Recorder from "./Recorder";
import Seg from "./Seg";
import UploadDrop from "./UploadDrop";
import s from "./AudioSource.module.css";
import { useT } from "@/i18n/provider";

type Mode = "rekam" | "unggah";

/** Browser bisa merekam bila konteksnya aman (HTTPS atau localhost) dan MediaRecorder ada. */
function canRecordHere(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices && typeof MediaRecorder !== "undefined";
}

/** Sumber audio sebuah rapat: rekam di browser atau unggah file. Bawaannya unggah bila browser tak bisa merekam. */
export default function AudioSource({ meetingId, onDone }: { meetingId: number; onDone: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<Mode>(() => (canRecordHere() ? "rekam" : "unggah"));
  return (
    <div className={s.box}>
      <Seg
        label={t("audioSource.sumber_audio")}
        value={mode}
        onChange={setMode}
        options={[
          { value: "rekam", label: t("audioSource.rekam") },
          { value: "unggah", label: t("audioSource.unggah") },
        ]}
      />
      <div className={s.body}>
        {mode === "rekam" ? <Recorder meetingId={meetingId} onFinished={onDone} /> : <UploadDrop meetingId={meetingId} onUploaded={onDone} />}
      </div>
    </div>
  );
}
