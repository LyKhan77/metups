import { initials } from "@/lib/names";
import { speakerKeyFor } from "@/lib/speakers";
import Avatar from "./Avatar";
import Tag from "./Tag";
import s from "./ParticipantPicker.module.css";
import { useT } from "@/i18n/provider";

export type DirectoryUser = { id: number; name: string; has_voice: boolean };

type Props = {
  users: DirectoryUser[];
  meId: number;
  value: number[];
  onChange: (ids: number[]) => void;
  /** Keterangan di samping peserta yang terkunci; "kamu" bila pembuatnya pengguna ini, "pembuat" bila admin menyunting rapat orang lain. */
  lockedNote?: string;
};

/** Pemilih peserta untuk tim kecil: semua anggota aktif sebagai daftar centang; pembuat selalu ikut dan terkunci. */
export default function ParticipantPicker({ users, meId, value, onChange, lockedNote }: Props) {
  const t = useT();
  const ordered = [...users.filter((u) => u.id === meId), ...users.filter((u) => u.id !== meId)];

  function toggle(id: number, on: boolean) {
    const next = new Set(value).add(meId);
    if (on) next.add(id);
    else next.delete(id);
    onChange([...next].sort((a, b) => a - b));
  }

  return (
    <div>
      <fieldset className={s.group}>
        <legend className={s.legend}>{t("participantPicker.peserta")}</legend>
        {ordered.map((u) => {
          const isMe = u.id === meId;
          return (
            <label key={u.id} className={s.row}>
              <input
                type="checkbox"
                className={s.box}
                checked={isMe || value.includes(u.id)}
                disabled={isMe}
                onChange={(e) => toggle(u.id, e.target.checked)}
              />
              <Avatar speaker={speakerKeyFor(u.id)} initials={initials(u.name)} />
              <span className={s.name}>
                {u.name}
                {isMe && <span className={s.me}> · {lockedNote ?? t("participantPicker.you")}</span>}
              </span>
              <Tag tone={u.has_voice ? "success" : "warning"}>{u.has_voice ? t("participantPicker.voice_yes") : t("participantPicker.voice_no")}</Tag>
            </label>
          );
        })}
      </fieldset>
      <p className={s.help}>
        {t("participantPicker.peserta_menentukan_siapa_yang_boleh")}
      </p>
    </div>
  );
}
