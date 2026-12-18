import { clusterKind, clusterName } from "@/lib/clusters";
import { initials } from "@/lib/names";
import { clusterKeyResolver } from "@/lib/speakers";
import type { ClusterDto } from "@/lib/types";
import Avatar from "./Avatar";
import Button from "./Button";
import Tag from "./Tag";
import s from "./SpeakerList.module.css";
import { useT } from "@/i18n/provider";

type Props = { clusters: ClusterDto[]; onName: (cluster: ClusterDto) => void };

/** Daftar pembicara rapat beserta status pengenalannya; dari sini pembicara diberi atau diubah namanya. */
export default function SpeakerList({ clusters, onName }: Props) {
  const t = useT();
  if (clusters.length === 0) return null;
  const keyOf = clusterKeyResolver(clusters);
  return (
    <section className={s.list} aria-label={t("speakerList.pembicara")}>
      {clusters.map((c) => {
        const kind = clusterKind(c);
        const name = clusterName(c);
        return (
          <div key={c.id} className={s.row}>
            <Avatar speaker={keyOf(c.id)} initials={kind === "unknown" ? "?" : initials(name)} unknown={kind === "unknown"} />
            <span className={s.name}>{name}</span>
            {kind === "unknown" && <Tag tone="warning">{t("speakerList.belum_dikenali")}</Tag>}
            {kind === "recognised" && <Tag tone="success">{t("speakerList.recognised", { pct: Math.round((c.match_score ?? 0) * 100) })}</Tag>}
            {kind === "assigned" && <Tag>{t("speakerList.ditetapkan_manual")}</Tag>}
            {kind === "named" && <Tag>{t("speakerList.nama_manual")}</Tag>}
            <Button variant="ghost" size="sm" aria-label={t(kind === "unknown" ? "speakerList.name_aria" : "speakerList.rename_aria", { name })} onClick={() => onName(c)}>
              {kind === "unknown" ? t("speakerList.give_name") : t("speakerList.change")}
            </Button>
          </div>
        );
      })}
    </section>
  );
}
