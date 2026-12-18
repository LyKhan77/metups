"use client";

import { useRef } from "react";
import s from "./Seg.module.css";

type Props<T extends string> = {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
};

/** Kontrol segmen (pilih satu): radiogroup dengan tab-stop tunggal dan panah untuk berpindah. */
export default function Seg<T extends string>({ label, value, onChange, options }: Props<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(delta: number) {
    const current = options.findIndex((o) => o.value === value);
    const next = (current + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      className={s.seg}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") move(1);
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(-1);
        else return;
        e.preventDefault();
      }}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
