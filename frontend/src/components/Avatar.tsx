import type { CSSProperties } from "react";
import { speakerColor, type SpeakerKey } from "@/lib/speakers";
import s from "./Avatar.module.css";
import { useT } from "@/i18n/provider";

type Props = { speaker: SpeakerKey; initials: string; unknown?: boolean; size?: "md" | "lg"; label?: string };

export default function Avatar({ speaker, initials, unknown = false, size = "md", label }: Props) {
  const t = useT();
  const className = [s.av, s[size], unknown && s.unknown].filter(Boolean).join(" ");
  const style = { "--c": speakerColor(speaker) } as CSSProperties;
  if (unknown) {
    return (
      <span className={className} style={style} role="img" aria-label={t("avatar.pembicara_belum_dikenali")}>
        {initials}
      </span>
    );
  }
  return label ? (
    <span className={className} style={style} role="img" aria-label={label}>
      {initials}
    </span>
  ) : (
    <span className={className} style={style} aria-hidden="true">
      {initials}
    </span>
  );
}
