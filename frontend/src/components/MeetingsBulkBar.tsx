import Button from "./Button";
import s from "./MeetingsPage.module.css";
import { useT } from "@/i18n/provider";

type Props = { count: number; busy: boolean; onExport: () => void; onDelete: () => void; onClear: () => void };

/** Bilah aksi untuk rapat yang dipilih di tabel; hanya dirender bila ada yang dipilih. */
export default function MeetingsBulkBar({ count, busy, onExport, onDelete, onClear }: Props) {
  const t = useT();
  return (
    <div role="region" aria-label={t("meetingsBulkBar.aksi_untuk_rapat_terpilih")} className={s.bulk}>
      <span className={s.bulkCount} aria-live="polite">
        {t("meetingsBulkBar.selected", { count })}
      </span>
      <Button variant="ghost" size="sm" loading={busy} onClick={onExport}>
        {t("meetingsBulkBar.ekspor_md")}
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={onDelete}>
        {t("meetingsBulkBar.hapus")}
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={onClear}>
        {t("meetingsBulkBar.batal_pilih")}
      </Button>
    </div>
  );
}
