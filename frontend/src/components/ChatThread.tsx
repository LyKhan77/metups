import { localizeSpeaker } from "@/lib/clusters";
import type { ReactNode } from "react";
import { formatClock } from "@/lib/format";
import { speakerKeyFor } from "@/lib/speakers";
import type { CitationDto } from "@/lib/types";
import Citation from "./Citation";
import s from "./ChatThread.module.css";
import { useT } from "@/i18n/provider";

export type ChatItem = {
  key: string;
  role: "user" | "assistant";
  content: string;
  citations: CitationDto[];
  /** streaming = jawaban masih mengalir; incomplete = aliran putus; notfound = data memang tidak ada; error = Comi tak bisa menjawab. */
  status: "streaming" | "done" | "incomplete" | "notfound" | "error";
  error?: string;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0];
const CITE_OR_BOLD = /(\[S\d+(?:\s*[,;]\s*S\d+)*\]|\*\*[^*\n]+\*\*)/;

export function chipFor(c: CitationDto) {
  const label = c.user_id ? firstName(c.speaker) : localizeSpeaker(c.speaker); // belum dikenali (atau kutipan lama tanpa user_id): ditulis utuh, mis. "Pembicara 2"
  return <Citation key={c.segment_id} speaker={speakerKeyFor(c.user_id ?? null)} time={formatClock(c.start_s)} label={label} href={`/meetings/${c.meeting_id}?t=${Math.floor(c.start_s)}`} />;
}

/** Teks dari model dirender sebagai teks (bukan HTML). Penanda [S<id>] menjadi kutipan; penanda tanpa kutipan padanannya disembunyikan. */
function Inline({ text, citations }: { text: string; citations: CitationDto[] }): ReactNode {
  const byId = new Map(citations.map((c) => [c.segment_id, c]));
  return text.split(CITE_OR_BOLD).map((part, i) => {
    if (part.startsWith("[S")) {
      const found = [...part.matchAll(/S(\d+)/g)].map((m) => byId.get(Number(m[1]))).filter((c): c is CitationDto => !!c);
      return found.length ? <span key={i}> {found.map(chipFor)}</span> : null;
    }
    if (part.startsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
    // penanda yang belum lengkap di ujung aliran ("[S1") jangan sempat tampil mentah
    return part.replace(/\[S[\d\s,;S]*$/, "");
  });
}

function Answer({ item }: { item: ChatItem }) {
  const blocks = item.content.split(/\n{2,}/).filter((b) => b.trim());
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>
                  <span>
                    <Inline text={l.replace(/^\s*[-•]\s+/, "")} citations={item.citations} />
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                <Inline text={l} citations={item.citations} />
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}

export default function ChatThread({ items }: { items: ChatItem[] }) {
  const t = useT();
  const streaming = items.some((i) => i.status === "streaming");
  return (
    <div className={s.msgs} role="log" aria-label={t("chatThread.percakapan_dengan_comi")} aria-live="polite" aria-busy={streaming}>
      {items.map((item) =>
        item.role === "user" ? (
          <div key={item.key} className={s.user} style={{ whiteSpace: "pre-wrap" }}>
            {item.content}
          </div>
        ) : (
          <div key={item.key} className={s.answer} data-status={item.status}>
            <Answer item={item} />
            {item.status === "streaming" && <span className={s.caret} data-caret aria-hidden="true" />}
            {item.status === "incomplete" && <p className={s.notice}>{t("chatThread.jawaban_terputus_sebelum_selesai_kirim")}</p>}
            {item.status === "error" && (
              <p className={s.problem} role="alert">
                {item.error}
              </p>
            )}
          </div>
        ),
      )}
    </div>
  );
}
