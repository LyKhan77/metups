import type { T } from "./i18n.js";
import type { Analysis, ModelRow } from "./types.js";

export const gb = (mb: number) => (mb / 1024).toFixed(1);

/** Keterangan satu baris model: muat (dan direkomendasikan) atau alasan tak muat, dengan kata-kata layar web. */
export function rowNote(t: T, row: ModelRow, a: Analysis): string {
  if (row.fits) {
    const parts = [t("row.fits"), ...(row.recommended ? [t("row.recommended")] : []), ...(row.host_cached ? [t("row.cached")] : [])];
    return parts.join(" · ");
  }
  const o = row.option;
  if (o.reason_code === "speed") return t("reason.speed", { rtf: o.rtf ?? 0, cpus: a.hardware.cpu_count });
  return t(o.device === "cuda" ? "reason.memory_cuda" : "reason.memory_cpu", { need: gb(o.memory_mb), budget: gb(o.budget_mb) });
}

export interface Cells {
  model: string;
  wer: string;
  memory: string;
  device: string;
}

export function rowCells(row: ModelRow): Cells {
  return {
    model: row.id,
    wer: `${row.wer_id}%${row.wer_estimated ? "≈" : ""}`,
    memory: `${gb(row.option.memory_mb)} GB`,
    device: row.fits ? `${row.option.device} ${row.option.compute_type}` : "-",
  };
}

/** Baris-baris ringkasan perangkat dan catatan tentang GPU, pyannote, dan target. */
export function describeHardware(t: T, a: Analysis): string[] {
  const lines = [a.docker ? t("hw.target_docker", { cpus: a.docker.cpus, ram: gb(a.docker.mem_mb) }) : t("hw.target_native")];
  const gpus = a.hardware.gpus.map((g) => t("hw.gpu_item", { name: g.name, size: gb(g.vram_total_mb) })).join(", ") || t("hw.gpu_none");
  lines.push(t("hw.line", { cpus: a.hardware.cpu_count, ram: gb(a.hardware.ram_total_mb), gpu: gpus }));
  const host = a.host_gpus[0];
  if (a.docker && host) {
    if (a.docker.gpu_ok === false) lines.push(t("hw.gpu_error", { name: host.name, raw: a.docker.gpu_raw ?? "" }));
    else if (a.docker.gpu_ok === null) lines.push(t("hw.gpu_no_image", { name: host.name }));
  }
  if (a.pyannote) lines.push(t("hw.pyannote"));
  return lines;
}

/** Lebar kolom: judul atau isi terpanjang ditambah dua spasi (judul tiap bahasa berbeda panjangnya). */
export function columnWidths(t: T, a: Analysis): Record<keyof Cells, number> {
  const cells = a.models.map(rowCells);
  const w = (title: string, pick: (c: Cells) => string) => Math.max(title.length, ...cells.map((c) => pick(c).length)) + 2;
  return {
    model: w(t("col.model"), (c) => c.model),
    wer: w(t("col.wer"), (c) => c.wer),
    memory: w(t("col.memory"), (c) => c.memory),
    device: w(t("col.device"), (c) => c.device),
  };
}

export function tableHeader(t: T, a: Analysis): string {
  const w = columnWidths(t, a);
  return `${t("col.model").padEnd(w.model)}${t("col.wer").padEnd(w.wer)}${t("col.memory").padEnd(w.memory)}${t("col.device").padEnd(w.device)}`;
}

export function tableRow(t: T, a: Analysis, row: ModelRow): string {
  const w = columnWidths(t, a);
  const c = rowCells(row);
  return `${c.model.padEnd(w.model)}${c.wer.padEnd(w.wer)}${c.memory.padEnd(w.memory)}${c.device.padEnd(w.device)}`;
}

/** Tabel teks polos (mode tanpa TUI): satu baris per model. */
export function plainTable(t: T, a: Analysis): string[] {
  const lines = [tableHeader(t, a)];
  for (const m of a.models) lines.push(`${tableRow(t, a, m)}${rowNote(t, m, a)}`);
  if (a.models.some((m) => m.wer_estimated)) lines.push(t("wer.estimated"));
  return lines;
}
