import type { ReactNode } from "react";
import s from "./Tag.module.css";

export type TagTone = "neutral" | "success" | "warning" | "danger" | "pink";

export default function Tag({ tone = "neutral", children }: { tone?: TagTone; children: ReactNode }) {
  return <span className={`${s.tag} ${s[tone]}`}>{children}</span>;
}
