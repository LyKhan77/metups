import Link from "next/link";
import type { CSSProperties } from "react";
import { speakerColor, type SpeakerKey } from "@/lib/speakers";
import s from "./Citation.module.css";

type Props = { speaker: SpeakerKey; time: string; label?: string } & ({ onSelect: () => void; href?: undefined } | { href: string; onSelect?: undefined });

/** Kutipan sumber: nama pembicara + waktu. Di halaman rapat menekannya melompat ke segmen transkrip (`onSelect`); di luar rapat ia menaut ke sana (`href`). */
export default function Citation({ speaker, time, label, onSelect, href }: Props) {
  const common = { className: s.cite, "aria-label": label ? `${time} · ${label}` : time, style: { "--c": speakerColor(speaker) } as CSSProperties };
  const inner = (
    <>
      <i aria-hidden="true" />
      <span className="num">{time}</span>
      {label && <span>{` · ${label}`}</span>}
    </>
  );
  return href !== undefined ? (
    <Link href={href} {...common}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onSelect} {...common}>
      {inner}
    </button>
  );
}
