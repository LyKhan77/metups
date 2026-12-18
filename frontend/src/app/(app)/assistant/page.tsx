"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/Button";
import ChatThread, { type ChatItem } from "@/components/ChatThread";
import Comi from "@/components/comi/Comi";
import Composer, { draftStorageKey } from "@/components/Composer";
import Icon from "@/components/Icon";
import SourcesRail from "@/components/SourcesRail";
import { ApiError, apiFetch } from "@/lib/api";
import { stateForSseEvent, type ComiState } from "@/lib/comiState";
import { postMessageStream } from "@/lib/sse";
import type { ChatMessageDto, ChatSessionDetail, ChatSessionDto } from "@/lib/types";
import s from "./assistant.module.css";
import type { MessageKey } from "@/i18n/core";
import { useT } from "@/i18n/provider";

const DRAFT = "assistant";
const NOTFOUND_HOLD_MS = 3000; // wujud "tak ketemu" tetap terlihat sebentar sesudah jawaban selesai
const STATUS_TEXT: Record<ComiState, MessageKey> = {
  idle: "page_assistant.status_idle",
  listening: "page_assistant.status_listening",
  thinking: "page_assistant.status_thinking",
  speaking: "page_assistant.status_speaking",
  notfound: "page_assistant.status_notfound",
};

const toItem = (m: ChatMessageDto): ChatItem => ({ key: `m${m.id}`, role: m.role, content: m.content, citations: m.citations ?? [], status: "done" });

export default function AssistantPage() {
  const t = useT();
  const [load, setLoad] = useState<"loading" | "ready" | "error">("loading");
  const [items, setItems] = useState<ChatItem[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [comi, setComi] = useState<ComiState>("idle");
  const [busy, setBusy] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string }>();
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const calmRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const counter = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    setLoad("loading");
    try {
      const sessions = await apiFetch<ChatSessionDto[]>("/chat/sessions");
      if (sessions.length > 0) {
        const detail = await apiFetch<ChatSessionDetail>(`/chat/sessions/${sessions[0].id}`);
        setSessionId(detail.id);
        setItems(detail.messages.map(toItem));
      }
      setLoad("ready");
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setLoad("error");
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    const q = new URLSearchParams(window.location.search).get("q")?.trim();
    if (q) setPrefill({ text: q });
    return () => {
      abortRef.current?.abort();
      clearTimeout(calmRef.current);
    };
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end", behavior: "smooth" });
  }, [items.length]);

  const onTyping = useCallback((typing: boolean) => {
    if (!busyRef.current) setComi((c) => (c === "idle" || c === "listening" || c === "notfound" ? (typing ? "listening" : "idle") : c));
  }, []);

  async function send(text: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    clearTimeout(calmRef.current);
    const controller = new AbortController();
    abortRef.current = controller;
    const n = ++counter.current;
    const key = `a${n}`;
    setItems((prev) => [
      ...prev,
      { key: `u${n}`, role: "user", content: text, citations: [], status: "done" },
      { key, role: "assistant", content: "", citations: [], status: "streaming" },
    ]);
    setComi("thinking");
    const patch = (fn: (i: ChatItem) => ChatItem) => setItems((prev) => prev.map((i) => (i.key === key ? fn(i) : i)));

    let terminal = false;
    let accepted = false;
    let failed = false;
    let sawNotfound = false;
    try {
      let sid = sessionId;
      if (sid === null) {
        sid = (await apiFetch<ChatSessionDto>("/chat/sessions", { method: "POST", json: {} })).id;
        setSessionId(sid);
      }
      for await (const ev of postMessageStream(sid, text, controller.signal)) {
        if (!accepted) {
          accepted = true;
          sessionStorage.removeItem(draftStorageKey(DRAFT)); // server menerima pertanyaannya: draf tak lagi dibutuhkan
        }
        const data = (ev.data ?? {}) as Record<string, unknown>;
        if (ev.event === "notfound") sawNotfound = true;
        setComi((c) => (ev.event === "done" && sawNotfound ? c : stateForSseEvent(ev.event, c)));
        if (ev.event === "delta") patch((i) => ({ ...i, content: i.content + String(data.text ?? "") }));
        else if (ev.event === "citations") patch((i) => ({ ...i, citations: (data.items as ChatItem["citations"]) ?? [] }));
        else if (ev.event === "notfound") {
          terminal = true;
          patch((i) => ({ ...i, content: String(data.message ?? ""), status: "notfound" }));
        } else if (ev.event === "done") {
          terminal = true;
          patch((i) => (i.status === "streaming" ? { ...i, status: "done" } : i));
        } else if (ev.event === "error") {
          terminal = true;
          failed = true;
          patch((i) => ({ ...i, status: "error", error: String(data.message ?? t("page_assistant.generic_failure")) }));
        }
      }
      if (!terminal) {
        failed = true;
        patch((i) => ({ ...i, status: "incomplete" }));
      }
    } catch (e) {
      if (controller.signal.aborted) return; // halaman ditutup
      failed = true;
      patch((i) => ({ ...i, status: "error", error: e instanceof ApiError ? e.detail : t("page_assistant.generic_failure") }));
    } finally {
      if (!controller.signal.aborted) {
        busyRef.current = false;
        setBusy(false);
        if (sawNotfound) calmRef.current = setTimeout(() => setComi((c) => (c === "notfound" ? "idle" : c)), NOTFOUND_HOLD_MS);
        else setComi("idle");
        if (failed) setPrefill({ text }); // pertanyaan dikembalikan ke kotak agar bisa dikirim ulang
      }
    }
  }

  function newConversation() {
    setItems([]);
    setSessionId(null);
    setComi("idle");
  }

  const citations = items.flatMap((i) => i.citations);

  return (
    <div className={s.page}>
      <div className={s.chat}>
        <section className={s.col} aria-label={t("page_assistant.percakapan")}>
          <header className={s.head}>
            <Comi state={comi} size={116} />
            <div>
              <h1 className={s.title}>{t("page_assistant.comi")}</h1>
              <p className={s.sub}>
                {t("page_assistant.asisten_rapat")} <span role="status">{t(STATUS_TEXT[comi])}</span>
              </p>
            </div>
            {(items.length > 0 || sessionId !== null) && (
              <Button variant="ghost" size="sm" className={s.fresh} disabled={busy} onClick={newConversation}>
                <Icon name="plus" size={14} />
                {t("page_assistant.percakapan_baru")}
              </Button>
            )}
          </header>

          {load === "loading" && <p className={s.muted}>{t("page_assistant.memuat_percakapan")}</p>}
          {load === "error" && (
            <div role="alert">
              <p className={s.muted}>{t("page_assistant.tidak_bisa_memuat_percakapan")}</p>
              <Button variant="ghost" onClick={() => void loadHistory()}>
                {t("page_assistant.coba_lagi")}
              </Button>
            </div>
          )}
          {load === "ready" && (
            <>
              {items.length === 0 ? (
                <p className={s.lead}>{t("page_assistant.aku_comi_tanyakan_hasil_rapat")}</p>
              ) : (
                <ChatThread items={items} />
              )}
              <div ref={endRef} />
              <Composer draftKey={DRAFT} disabled={busy} prefill={prefill} onTyping={onTyping} onSend={(t) => void send(t)} />
            </>
          )}
        </section>
        <SourcesRail citations={citations} />
      </div>
    </div>
  );
}
