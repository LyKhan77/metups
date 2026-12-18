"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "@/i18n/provider";
import Button from "./Button";
import s from "./ConfirmDialog.module.css";

type Props = {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Konfirmasi tindakan yang tak bisa dibatalkan, memakai elemen <dialog> bawaan (fokus terkunci, Esc membatalkan). */
export default function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel, busy, confirmDisabled, onConfirm, onCancel }: Props) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby="confirm-title" onCancel={(e) => (e.preventDefault(), onCancel())}>
      <h2 id="confirm-title" className={s.title}>
        {title}
      </h2>
      <div className={s.body}>{children}</div>
      <div className={s.actions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {cancelLabel ?? t("confirmDialog.cancel")}
        </Button>
        <Button variant="danger" onClick={onConfirm} loading={busy} disabled={confirmDisabled}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
