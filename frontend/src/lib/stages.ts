import { t, type MessageKey } from "@/i18n/core";

/** Nama tahap pipeline (backend/src/metups/pipeline) untuk keterangan progres, dalam bahasa antarmuka yang sedang dipakai. */
const LABELS: Record<string, MessageKey> = {
  convert: "stage.convert",
  transcribe: "stage.transcribe",
  diarize: "stage.diarize",
  align: "stage.align",
  identify: "stage.identify",
  summarize: "stage.summarize",
  embed: "stage.embed",
};

export const stageLabel = (stage: string | null): string => t((stage && LABELS[stage]) || "stage.processing");
