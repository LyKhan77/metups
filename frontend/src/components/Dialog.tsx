"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import s from "./Dialog.module.css";

type Props = { open: boolean; title: string; onClose: () => void; children: ReactNode };

/** Dialog modal bawaan <dialog> (fokus terkunci, Esc menutup) untuk formulir. Isinya dilepas saat tertutup, jadi isian tak bocor ke pembukaan berikutnya. */
export default function Dialog({ open, title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby={titleId} onCancel={(e) => (e.preventDefault(), onClose())}>
      {open && (
        <>
          <h2 id={titleId} className={s.title}>
            {title}
          </h2>
          {children}
        </>
      )}
    </dialog>
  );
}
