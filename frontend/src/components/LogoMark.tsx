import { useId } from "react";

/**
 * Tanda Metups: cincin gading (lubang hitam Comi sekaligus lingkaran pertemuan) dengan takik kecil tempat satu titik aura duduk.
 * Cincin mengikuti `color` sekitarnya; titik selalu `--aura-pink`. Tanpa `label` ia dekoratif (nama ditulis di sebelahnya).
 * Bentuk dan angkanya sama dengan docs/design/logo/metups-mark.svg dan src/app/icon.svg.
 */
export default function LogoMark({ size = 24, label }: { size?: number; label?: string }) {
  const id = `logo-cut-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`; // id unik per tanda, tanpa ":" bawaan useId
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true, focusable: "false" as const };
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" {...a11y}>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
        <rect width="64" height="64" fill="#fff" />
        <circle cx="46" cy="18" r="10" fill="#000" />
      </mask>
      <circle cx="32" cy="32" r="20" fill="none" stroke="currentColor" strokeWidth="6" mask={`url(#${id})`} />
      <circle cx="46" cy="18" r="5.5" fill="var(--aura-pink)" />
    </svg>
  );
}
