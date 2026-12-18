import { useId, type InputHTMLAttributes } from "react";
import s from "./Input.module.css";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  help?: string;
  /** Pesan galat untuk kolom ini; ditandai tidak valid dan dibacakan. */
  error?: string;
  /** Tandai tidak valid tanpa pesan sendiri (galat umum ditampilkan di tempat lain). */
  invalid?: boolean;
};

export default function Input({ label, help, error, invalid, id, ...rest }: Props) {
  const auto = useId();
  const fieldId = id ?? auto;
  const describedBy = [help && `${fieldId}-help`, error && `${fieldId}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={s.field}>
      <label htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        className={s.input}
        aria-invalid={error || invalid ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {help && (
        <p id={`${fieldId}-help`} className={s.help}>
          {help}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-error`} className={s.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
