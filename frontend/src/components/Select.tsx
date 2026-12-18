import { useId, type SelectHTMLAttributes } from "react";
import s from "./Select.module.css";

type Props = SelectHTMLAttributes<HTMLSelectElement> & { label: string; help?: string };

/** Pilihan tunggal bawaan peramban (label terhubung, bisa dioperasikan keyboard dan pembaca layar). */
export default function Select({ label, help, id, children, ...rest }: Props) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className={s.field}>
      <label htmlFor={fieldId}>{label}</label>
      <select id={fieldId} className={s.select} aria-describedby={help ? `${fieldId}-help` : undefined} {...rest}>
        {children}
      </select>
      {help && (
        <p id={`${fieldId}-help`} className={s.help}>
          {help}
        </p>
      )}
    </div>
  );
}
