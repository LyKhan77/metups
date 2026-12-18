import Link from "next/link";
import type { HTMLAttributes } from "react";
import s from "./Row.module.css";

type Props = HTMLAttributes<HTMLElement> & { href?: string };

/** Baris daftar bergaris rambut. Kolom grid ditentukan pemakai lewat `style` atau `className`. */
export default function Row({ href, className, ...rest }: Props) {
  if (href) return <Link href={href} className={[s.row, s.link, className].filter(Boolean).join(" ")} {...rest} />;
  return <div className={[s.row, className].filter(Boolean).join(" ")} {...rest} />;
}
