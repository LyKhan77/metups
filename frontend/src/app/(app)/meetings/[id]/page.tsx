"use client";

import { useParams } from "next/navigation";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import AudioPlayer, { type AudioPlayerHandle } from "@/components/AudioPlayer";
import Button, { ButtonAnchor } from "@/components/Button";
import ConfirmDialog from "@/components/ConfirmDialog";
import Icon from "@/components/Icon";
import MeetingHeader from "@/components/MeetingHeader";
import MeetingMenu from "@/components/MeetingMenu";
import MeetingNotFound from "@/components/MeetingNotFound";
import NameSpeaker, { type ClusterPatch } from "@/components/NameSpeaker";
import Progress from "@/components/Progress";
import RecordingRecovery from "@/components/RecordingRecovery";
import SpeakerList from "@/components/SpeakerList";
import SummaryEditor from "@/components/SummaryEditor";
import SummaryView from "@/components/SummaryView";
import TranscriptPane from "@/components/TranscriptPane";
import { ApiError, apiFetch } from "@/lib/api";
import { unknownCount } from "@/lib/clusters";
import { MeContext } from "@/lib/me";
import { buildLane } from "@/lib/speakerLane";
import { clusterKeyResolver } from "@/lib/speakers";
import { stageLabel } from "@/lib/stages";
import type { ActionItemDto, ClusterDto, MeetingDetail, MeetingStatus, SegmentDto, SummaryContent, SummaryDto } from "@/lib/types";
import { useJobStatus } from "@/lib/useJobStatus";
import s from "./detail.module.css";
import type { MessageKey } from "@/i18n/core";
import { useT } from "@/i18n/provider";

type State =
  | { status: "loading" }
  | { status: "ready"; detail: MeetingDetail }
  | { status: "notfound" }
  | { status: "error" };

// Keterangan untuk status yang belum menghasilkan rekap.
const NOTE: Partial<Record<MeetingStatus, MessageKey>> = {
  uploading: "page_meetings_id.note_uploading",
  queued: "page_meetings_id.note_queued",
  processing: "page_meetings_id.note_processing",
  failed: "page_meetings_id.note_failed",
};

const LANE_BARS = 96;
const SEGMENT_GRACE_S = 2; // sorot segmen terakhir yang dimulai selama masih sekitar masa bicaranya

/** Segmen yang sedang diucapkan pada detik `t` (pencarian biner pada segmen berurutan waktu). */
function segmentAt(segments: SegmentDto[], t: number): SegmentDto | null {
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].start_s <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 && t < segments[found].end_s + SEGMENT_GRACE_S ? segments[found] : null;
}

type BodyProps = {
  detail: MeetingDetail;
  reload: () => void;
  onCluster: (c: ClusterDto) => void;
};

function MeetingBody({ detail, reload, onCluster }: BodyProps) {
  const t = useT();
  const { meeting, segments, clusters, summary } = detail;
  const waiting = meeting.status === "queued" || meeting.status === "processing";
  const finished = meeting.status === "done" || meeting.status === "failed";
  const job = useJobStatus(meeting.id, waiting || meeting.status === "failed");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [naming, setNaming] = useState<ClusterDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<ActionItemDto[]>(detail.action_items);
  const [notice, setNotice] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const player = useRef<AudioPlayerHandle>(null);
  const regenJob = useJobStatus(meeting.id, regenerating);

  useEffect(() => setItems(detail.action_items), [detail.action_items]);

  // Tautan dalam dari kutipan Comi (/meetings/12?t=1902): sorot ucapan pada detik itu dan geser audio, sekali saja dan tanpa memutar.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || segments.length === 0) return;
    deepLinked.current = true;
    const raw = new URLSearchParams(window.location.search).get("t");
    if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return;
    const t = Number(raw);
    const seg = segmentAt(segments, t);
    if (!seg) return; // di luar rentang transkrip: abaikan
    setActiveId(seg.id);
    player.current?.seekTo(t, { play: false });
  }, [segments]);

  // Job selesai atau gagal: muat ulang rapat agar status dan isinya mutakhir.
  useEffect(() => {
    if (waiting && (job?.state === "done" || job?.state === "failed")) reload();
  }, [waiting, job?.state, reload]);

  // Rapat dimuat saat masih antre, lalu worker mengambilnya: muat ulang sekali supaya lencana, catatan, tahap, dan persen ikut berganti ke "diproses".
  useEffect(() => {
    if (meeting.status === "queued" && job?.state === "running") reload();
  }, [meeting.status, job?.state, reload]);

  useEffect(() => {
    if (regenerating && (regenJob?.state === "done" || regenJob?.state === "failed")) {
      setRegenerating(false);
      if (regenJob.state === "failed") setNotice(regenJob.error ?? t("page_meetings_id.regen_failed"));
      reload();
    }
  }, [regenerating, regenJob?.state, regenJob?.error, reload]);

  const keyOf = useMemo(() => clusterKeyResolver(clusters), [clusters]);
  const duration = meeting.duration_s ?? segments[segments.length - 1]?.end_s ?? 0;
  const lane = useMemo(() => buildLane(segments, duration, LANE_BARS, keyOf), [segments, duration, keyOf]);

  const percent = job ? Math.max(0, Math.min(100, Math.round(job.progress * 100))) : 0;
  const showTranscript = segments.length > 0 || meeting.status === "done";
  const retained = meeting.audio_deleted_at !== null;

  function jump(segmentId: number) {
    const seg = segments.find((x) => x.id === segmentId);
    if (!seg) return;
    setActiveId(seg.id);
    player.current?.seekTo(seg.start_s);
  }

  async function toggle(item: ActionItemDto) {
    setNotice(null);
    setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, done: !item.done } : x)));
    try {
      await apiFetch(`/action-items/${item.id}`, { method: "PATCH", json: { done: !item.done } });
    } catch (e) {
      setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, done: item.done } : x)));
      if (!(e instanceof ApiError && e.status === 401)) setNotice(t("page_meetings_id.save_task_failed"));
    }
  }

  async function saveSummary(content: SummaryContent) {
    await apiFetch<SummaryDto>(`/meetings/${meeting.id}/summary`, { method: "PATCH", json: content });
    setEditing(false);
    reload();
  }

  async function regenerate() {
    setConfirmRegen(false);
    setNotice(null);
    try {
      await apiFetch(`/meetings/${meeting.id}/summary/regenerate`, { method: "POST" });
      setRegenerating(true);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setNotice(e instanceof ApiError ? e.detail : t("page_meetings_id.regen_error"));
    }
  }

  async function copyMarkdown() {
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/export.md`, { credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      await navigator.clipboard.writeText(await res.text());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice(t("page_meetings_id.copy_failed"));
    }
  }

  const regenLabel = summary || meeting.status === "failed" ? t("page_meetings_id.regen_label") : t("page_meetings_id.make_label");

  return (
    <>
      {NOTE[meeting.status] && (
        <p className={s.note}>
          {meeting.status === "failed" && segments.length === 0
            ? t("page_meetings_id.failed_no_transcript")
            : t(NOTE[meeting.status] as MessageKey)}
        </p>
      )}
      {meeting.status === "uploading" && (
        <div className={s.action}>
          <RecordingRecovery meeting={meeting} reload={reload} />
        </div>
      )}
      {meeting.status === "processing" && job?.state === "running" && (
        <div className={s.progress}>
          <p className={s.note}>
            {stageLabel(job.stage)} · <span className="num">{percent}%</span>
          </p>
          <Progress value={percent} label={t("page_meetings_id.progres_pemrosesan")} />
        </div>
      )}
      {meeting.status === "failed" && job?.error && <p className={s.fail}>{job.error}</p>}
      {notice && (
        <p className={s.fail} role="alert">
          {notice}
        </p>
      )}

      {finished && (
        <div className={s.toolbar}>
          {summary && !editing && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <Icon name="edit" size={16} />
                {t("page_meetings_id.edit_rekap")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void copyMarkdown()}>
                <Icon name="copy" size={16} />
                {t("page_meetings_id.salin")}
              </Button>
              <ButtonAnchor variant="ghost" size="sm" href={`/api/meetings/${meeting.id}/export.md`} download>
                <Icon name="download" size={16} />
                {t("page_meetings_id.ekspor_md")}
              </ButtonAnchor>
            </>
          )}
          {segments.length > 0 && (
            <Button variant="ghost" size="sm" disabled={regenerating} onClick={() => (summary?.edited ? setConfirmRegen(true) : void regenerate())}>
              {regenLabel}
            </Button>
          )}
          {copied && (
            <span className={s.copied} role="status">
              {t("page_meetings_id.tersalin")}
            </span>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirmRegen}
        title={t("page_meetings_id.ganti_rekap_hasil_suntingan")}
        confirmLabel={t("page_meetings_id.regen_confirm")}
        onConfirm={() => void regenerate()}
        onCancel={() => setConfirmRegen(false)}
      >
        {t("page_meetings_id.rekap_yang_sudah_kamu_sunting")}
      </ConfirmDialog>
      {regenerating && (
        <p className={s.note} role="status">
          {t("page_meetings_id.membuat_rekap_biasanya_selesai_dalam")}
        </p>
      )}

      <SpeakerList clusters={clusters} onName={setNaming} />
      {naming && (
        <NameSpeaker
          cluster={naming}
          members={meeting.participants}
          onClose={() => setNaming(null)}
          onSave={async (patch: ClusterPatch) => {
            onCluster(await apiFetch<ClusterDto>(`/meetings/${meeting.id}/clusters/${naming.id}`, { method: "PATCH", json: patch }));
          }}
        />
      )}

      {(showTranscript || summary) && (
        <div className={s.columns}>
          <div className={s.recap}>
            {editing && summary ? (
              <SummaryEditor content={summary.content} onSave={saveSummary} onCancel={() => setEditing(false)} />
            ) : summary ? (
              <SummaryView summary={summary} items={items} segments={segments} clusters={clusters} onCite={jump} onSeek={(sec) => player.current?.seekTo(sec)} onToggle={(it) => void toggle(it)} />
            ) : (
              meeting.status === "done" && <p className={s.note}>{t("page_meetings_id.rekap_belum_tersedia_untuk_rapat")}</p>
            )}
          </div>
          {showTranscript && (
            <aside className={s.transcript} aria-label={t("page_meetings_id.transkrip_rapat")}>
              <TranscriptPane
                segments={segments}
                clusters={clusters}
                activeSegmentId={activeId}
                onSelect={(seg) => {
                  setActiveId(seg.id);
                  player.current?.seekTo(seg.start_s);
                }}
              />
            </aside>
          )}
        </div>
      )}

      {meeting.has_audio ? (
        <div className={s.playerBar}>
          <AudioPlayer
            ref={player}
            src={`/api/meetings/${meeting.id}/audio`}
            durationS={duration}
            lane={lane}
            onTime={(t) => setActiveId(segmentAt(segments, t)?.id ?? null)}
          />
        </div>
      ) : (
        retained && <p className={s.note}>{t("page_meetings_id.audio_sudah_dihapus_sesuai_kebijakan")}</p>
      )}

      <section className={s.people} aria-labelledby="peserta-judul">
        <h2 id="peserta-judul" className={s.section}>
          {t("page_meetings_id.peserta")}
        </h2>
        <ul className={s.list}>
          {meeting.participants.map((p) => (
            <li key={p.id}>{p.name}</li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function MeetingPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const me = useContext(MeContext);  // null di luar AppShell: menu aksi tidak ditawarkan
  const numericId = /^\d+$/.test(id) ? Number(id) : null;
  const [state, setState] = useState<State>({ status: numericId === null ? "notfound" : "loading" });

  const load = useCallback(() => {
    if (numericId === null) return;
    apiFetch<MeetingDetail>(`/meetings/${numericId}`)
      .then((detail) => setState({ status: "ready", detail }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return;
        setState({ status: e instanceof ApiError && e.status === 404 ? "notfound" : "error" });
      });
  }, [numericId]);

  const firstLoad = useCallback(() => {
    if (numericId === null) return;
    setState({ status: "loading" });
    load();
  }, [numericId, load]);

  useEffect(firstLoad, [firstLoad]);

  if (state.status === "notfound") return <MeetingNotFound />;
  if (state.status === "loading") {
    return (
      <div className={s.page}>
        <p className={s.note} role="status">
          {t("page_meetings_id.memuat_rapat")}
        </p>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className={s.page} role="alert">
        <p className={s.note}>{t("page_meetings_id.tidak_bisa_memuat_rapat")}</p>
        <Button variant="ghost" onClick={firstLoad}>
          {t("page_meetings_id.coba_lagi")}
        </Button>
      </div>
    );
  }
  const replaceCluster = (c: ClusterDto) =>
    setState((cur) =>
      cur.status === "ready" ? { ...cur, detail: { ...cur.detail, clusters: cur.detail.clusters.map((x) => (x.id === c.id ? c : x)) } } : cur,
    );
  return (
    <div className={s.page}>
      <MeetingHeader
        meeting={state.detail.meeting}
        unknownSpeakers={unknownCount(state.detail.clusters)}
        actions={
          me && (me.role === "admin" || me.id === state.detail.meeting.created_by) ? (
            <MeetingMenu meeting={state.detail.meeting} taskCount={state.detail.action_items.length} reload={load} />
          ) : undefined
        }
      />
      <MeetingBody detail={state.detail} reload={load} onCluster={replaceCluster} />
    </div>
  );
}
