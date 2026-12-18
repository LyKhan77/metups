"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import s from "./Tabs.module.css";

type Props = { label: string; tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; children: ReactNode };

/** Tab dengan pola WAI-ARIA: satu tab dalam urutan Tab, panah dan Home/End berpindah, hanya panel aktif yang dirender (oleh pemanggil). */
export default function Tabs({ label, tabs, value, onChange, children }: Props) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKey(e: KeyboardEvent) {
    const current = tabs.findIndex((t) => t.id === value);
    const target = { ArrowRight: (current + 1) % tabs.length, ArrowLeft: (current - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    onChange(tabs[target].id);
    refs.current[target]?.focus();
  }

  return (
    <>
      <div className={s.tabs} role="tablist" aria-label={label} onKeyDown={onKey}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => void (refs.current[i] = el)}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={t.id === value}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === value ? 0 : -1}
            className={s.tab}
            onClick={() => onChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id={`panel-${value}`} role="tabpanel" aria-labelledby={`tab-${value}`} className={s.panel}>
        {children}
      </div>
    </>
  );
}
