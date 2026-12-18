/** Identitas pembicara: kunci ke token warna `--speaker-*` di tokens.css. s0 = belum dikenali. */
export type SpeakerKey = "s0" | "s1" | "s2" | "s3" | "s4" | "s5";

const TOKEN: Record<SpeakerKey, string> = {
  s0: "unknown",
  s1: "gold",
  s2: "coral",
  s3: "teal",
  s4: "lilac",
  s5: "sky",
};

export const speakerColor = (key: SpeakerKey) => `var(--speaker-${TOKEN[key]})`;

/** Warna stabil per orang atau klaster: id yang sama selalu warna yang sama; null (belum dikenali) selalu s0. */
export function speakerKeyFor(clusterOrUserId: number | null): SpeakerKey {
  if (clusterOrUserId === null) return "s0";
  return `s${1 + (Math.abs(clusterOrUserId) % 5)}` as SpeakerKey;
}

type ClusterLike = { id: number; user_id: number | null };

/** Warna per klaster: orang yang sudah dikenali memakai warna orangnya (sama di semua rapat), lainnya warna klaster. */
export function clusterKeyResolver(clusters: ClusterLike[]): (clusterId: number | null) => SpeakerKey {
  const byId = new Map(clusters.map((c) => [c.id, c]));
  return (clusterId) => {
    if (clusterId === null) return "s0";
    const c = byId.get(clusterId);
    return speakerKeyFor(c?.user_id ?? clusterId);
  };
}
