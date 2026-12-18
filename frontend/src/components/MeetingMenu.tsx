"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { MeetingSummary } from "@/lib/types";
import Button from "./Button";
import DeleteMeetingDialog from "./DeleteMeetingDialog";
import EditMeetingDialog from "./EditMeetingDialog";
import Icon from "./Icon";
import ReprocessDialog from "./ReprocessDialog";
import s from "./MeetingActions.module.css";
import { useT } from "@/i18n/provider";

type Props = { meeting: MeetingSummary; taskCount: number; reload: () => void };
type Open = "edit" | "reprocess" | "delete" | null;

import { t } from "@/i18n/core";

/** Alasan proses ulang belum bisa dilakukan, atau null bila bisa. */
function reprocessBlock(m: MeetingSummary): string | null {
  if (m.status !== "done" && m.status !== "failed") return t("meetingMenu.block_wait");
  if (!m.has_audio) return m.audio_deleted_at ? t("meetingMenu.block_deleted") : t("meetingMenu.block_noaudio");
  return null;
}

/** Menu "Aksi rapat" untuk pembuat atau admin: ubah judul dan peserta, proses ulang, hapus. Pola disclosure (tombol + daftar tombol). */
export default function MeetingMenu({ meeting, taskCount, reload }: Props) {
  const t = useT();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<Open>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const hintId = useId();
  const block = reprocessBlock(meeting);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  function choose(next: Exclude<Open, null>) {
    setMenu(false);
    setDialog(next);
  }

  const done = () => {
    setDialog(null);
    reload();
  };

  return (
    <div
      ref={wrap}
      className={s.wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu) {
          e.stopPropagation();
          setMenu(false);
          wrap.current?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus();
        }
      }}
    >
      <Button variant="ghost" size="sm" aria-expanded={menu} aria-controls={panelId} onClick={() => setMenu((v) => !v)}>
        <Icon name="sliders" size={16} />
        {t("meetingMenu.aksi_rapat")}
      </Button>
      {menu && (
        <ul id={panelId} className={s.panel}>
          <li>
            <button type="button" className={s.item} onClick={() => choose("edit")}>
              {t("meetingMenu.ubah_judul_dan_peserta")}
            </button>
          </li>
          <li>
            <button type="button" className={s.item} disabled={block !== null} aria-describedby={block ? hintId : undefined} onClick={() => choose("reprocess")}>
              {t("meetingMenu.proses_ulang_transkrip")}
            </button>
            {block && (
              <span id={hintId} className={s.hint}>
                {block}
              </span>
            )}
          </li>
          <li className={s.sep}>
            <button type="button" className={`${s.item} ${s.danger}`} onClick={() => choose("delete")}>
              {t("meetingMenu.hapus_rapat")}
            </button>
          </li>
        </ul>
      )}
      {dialog === "edit" && <EditMeetingDialog meeting={meeting} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog === "reprocess" && <ReprocessDialog meetingId={meeting.id} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "delete" && <DeleteMeetingDialog meeting={meeting} taskCount={taskCount} onClose={() => setDialog(null)} onDeleted={() => router.push("/meetings")} />}
    </div>
  );
}
