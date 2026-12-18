import Button from "./Button";
import s from "./Pagination.module.css";
import { useT } from "@/i18n/provider";

type Props = {
  page: number;
  pageSize: number;
  /** Jumlah butir pada halaman ini (halaman terakhir bisa kurang dari `pageSize`). */
  shown: number;
  total: number;
  onPage: (page: number) => void;
};

/** "21–40 dari 48" dan tombol sebelum/berikut. Tak ditampilkan bila semua muat di satu halaman. */
export default function Pagination({ page, pageSize, shown, total, onPage }: Props) {
  const t = useT();
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = (page - 1) * pageSize + shown;
  return (
    <nav className={s.nav} aria-label={t("pagination.halaman_rapat")}>
      <span className="num">
        {t("pagination.range", { from, to, total })}
      </span>
      <span className={s.buttons}>
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t("pagination.sebelumnya")}
        </Button>
        <Button variant="ghost" size="sm" disabled={to >= total} onClick={() => onPage(page + 1)}>
          {t("pagination.berikutnya")}
        </Button>
      </span>
    </nav>
  );
}
