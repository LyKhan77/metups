import Icon from "./Icon";
import s from "./ConsentBlock.module.css";
import { useT } from "@/i18n/provider";

type Props = { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean };

export default function ConsentBlock({ checked, onChange, disabled }: Props) {
  const t = useT();
  return (
    <div>
      <div className={s.facts}>
        <p>
          <Icon name="shield" />
          <span>{t("consentBlock.voice_print_adalah_data_biometrik")}</span>
        </p>
        <p>
          <Icon name="lock" />
          <span>{t("consentBlock.tidak_dikirim_ke_model_ai")}</span>
        </p>
        <p>
          <Icon name="trash" />
          <span>{t("consentBlock.bisa_kamu_hapus_kapan_saja")}</span>
        </p>
      </div>
      <label className={s.check}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span>{t("consentBlock.saya_setuju_metups_menyimpan_voice")}</span>
      </label>
    </div>
  );
}
