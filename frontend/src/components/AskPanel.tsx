import Link from "next/link";
import Comi from "./comi/Comi";
import Panel from "./Panel";
import s from "./AskPanel.module.css";
import { useT } from "@/i18n/provider";

const SUGGESTIONS = ["askPanel.suggest_1", "askPanel.suggest_2"] as const;

/** Pintu masuk ke Tanya Comi dari Beranda. Saran mengisi kotak pertanyaan di sana, tidak mengirim apa pun. */
export default function AskPanel() {
  const t = useT();
  return (
    <Panel className={s.panel} aria-label={t("askPanel.tanya_comi")} role="region">
      <div className={s.head}>
        <Comi state="idle" size={68} />
        <div>
          <Link href="/assistant" className={s.title}>
            {t("askPanel.tanya_comi")}
          </Link>
          <p className={s.sub}>{t("askPanel.asisten_rapat_menjawab_dari_rapat")}</p>
        </div>
      </div>
      <div className={s.chips}>
        {SUGGESTIONS.map((key) => (
          <Link key={key} href={`/assistant?q=${encodeURIComponent(t(key))}`} className={s.chip}>
            {t(key)}
          </Link>
        ))}
      </div>
    </Panel>
  );
}
