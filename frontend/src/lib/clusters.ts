import { t } from "@/i18n/core";
import type { ClusterDto } from "./types";

const DEFAULT_LABEL = /^Pembicara \d+$/;
const DEFAULT_LABEL_NUMBERED = /^Pembicara (\d+|\?)$/;

export type ClusterKind = "recognised" | "assigned" | "named" | "unknown";

/** recognised: dikenali otomatis (ada skor); assigned: ditetapkan manual ke orang; named: nama bebas; unknown: belum dikenali. */
export function clusterKind(c: ClusterDto): ClusterKind {
  if (c.user_id !== null) return c.match_score !== null ? "recognised" : "assigned";
  return DEFAULT_LABEL.test(c.label) ? "unknown" : "named";
}

/** Label bawaan "Pembicara N" tersimpan sebagai teks Indonesia di basis data; di layar ditampilkan dalam bahasa antarmuka ("Speaker N").
 *  Nama yang diketik atau orang terpasang tak pernah diubah. */
export function localizeSpeaker(label: string): string {
  const m = DEFAULT_LABEL_NUMBERED.exec(label);
  return m ? t("speaker.default", { n: m[1] }) : label;
}

export const clusterName = (c: ClusterDto) => c.user_name ?? localizeSpeaker(c.label);

export const unknownCount = (clusters: ClusterDto[]) => clusters.filter((c) => clusterKind(c) === "unknown").length;
