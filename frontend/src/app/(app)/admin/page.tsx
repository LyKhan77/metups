"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AsrSettings from "@/components/AsrSettings";
import LlmSettings from "@/components/LlmSettings";
import MemberTable from "@/components/MemberTable";
import RetentionSettings from "@/components/RetentionSettings";
import Tabs from "@/components/Tabs";
import { ApiError, apiFetch } from "@/lib/api";
import { useMe } from "@/lib/me";
import type { AsrView } from "@/lib/types";
import s from "./admin.module.css";
import { useT } from "@/i18n/provider";

const TABS = [
  { id: "ai", label: "page_admin.tab_ai" },
  { id: "asr", label: "page_admin.tab_asr" },
  { id: "store", label: "page_admin.tab_store" },
  { id: "users", label: "page_admin.tab_users" },
] as const;

export default function AdminPage() {
  const t = useT();
  const me = useMe();
  const router = useRouter();
  const isAdmin = me.role === "admin";
  const [tab, setTab] = useState("ai");
  const [choose, setChoose] = useState<string | null>(null); // model yang direkomendasikan, selama admin belum memilih

  // Pemberitahuan pemasangan pertama: worker sudah melapor perangkat tetapi model transkripsi belum dipilih.
  useEffect(() => {
    if (!isAdmin) return;
    apiFetch<AsrView>("/admin/asr")
      .then((v) => setChoose(v.needs_choice ? (v.recommended ?? v.effective.model) : null))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError)) setChoose(null);
      });
  }, [isAdmin]);

  // Anggota biasa tidak melihat apa pun di sini dan tidak memuat satu pengaturan pun.
  useEffect(() => {
    if (!isAdmin) router.replace("/");
  }, [isAdmin, router]);

  if (!isAdmin) return null;
  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>{t("page_admin.pengaturan")}</h1>
        <p className={s.lead}>{t("page_admin.hanya_admin_yang_melihat_halaman")}</p>
      </header>
      {choose && tab !== "asr" && (
        <p className={s.notice} role="note">
          <span>{t("page_admin.asr_notice", { model: choose })}</span>
          <button type="button" className={s.noticeAction} onClick={() => setTab("asr")}>
            {t("page_admin.asr_notice_action")}
          </button>
        </p>
      )}
      <Tabs label={t("page_admin.pengaturan")} tabs={TABS.map((x) => ({ id: x.id, label: t(x.label) }))} value={tab} onChange={setTab}>
        {tab === "ai" ? <LlmSettings /> : tab === "asr" ? <AsrSettings /> : tab === "store" ? <RetentionSettings /> : <MemberTable />}
      </Tabs>
    </div>
  );
}
