import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import s from "./Button.module.css";

type Look = { variant?: "primary" | "ghost" | "danger" | "aura"; size?: "sm" | "md" | "lg" };

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & Look & { loading?: boolean };

const look = ({ variant = "primary", size = "md" }: Look, className?: string) =>
  [s.btn, s[variant], s[size], className].filter(Boolean).join(" ");

/** `aura` hanya untuk Rekam; satu aksi utama (`primary`) per area. */
export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  type = "button",
  className,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={look({ variant, size }, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Tautan berwujud tombol (navigasi); untuk aksi gunakan Button. */
export function ButtonLink({
  href,
  variant,
  size,
  className,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & Look & { href: string }) {
  return <Link href={href} className={look({ variant, size }, className)} {...rest} />;
}

/** Tautan biasa (bukan navigasi Next) berwujud tombol, mis. untuk mengunduh berkas. */
export function ButtonAnchor({ variant, size, className, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & Look) {
  return <a className={look({ variant, size }, className)} {...rest} />;
}
