import type { HTMLAttributes } from "react";
import s from "./Panel.module.css";

/** Panel datar satu tingkat (tanpa bayangan). Jangan menaruh Panel di dalam Panel. */
export default function Panel({ line = false, className, ...rest }: HTMLAttributes<HTMLDivElement> & { line?: boolean }) {
  return <div className={[s.panel, line && s.line, className].filter(Boolean).join(" ")} {...rest} />;
}
