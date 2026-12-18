import { ButtonLink } from "./Button";
import s from "./MeetingNotFound.module.css";
import { useT } from "@/i18n/provider";

/** Sengaja tidak membedakan "tidak ada" dari "bukan pesertanya": server menjawab 404 yang sama untuk keduanya. */
export default function MeetingNotFound() {
  const t = useT();
  return (
    <div className={s.box}>
      <h1 className={s.title}>{t("meetingNotFound.rapat_tidak_ditemukan")}</h1>
      <p className={s.text}>{t("meetingNotFound.rapat_ini_tidak_ada_atau")}</p>
      <ButtonLink href="/" variant="ghost">
        {t("meetingNotFound.kembali_ke_beranda")}
      </ButtonLink>
    </div>
  );
}
