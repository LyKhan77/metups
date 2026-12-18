"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "./api";

export type JobStatus = {
  state: "none" | "queued" | "running" | "done" | "failed";
  stage: string | null;
  progress: number;
  error: string | null;
};

const FINAL = new Set(["done", "failed"]);

/** Menanyakan status job tiap `intervalMs` selama `enabled`; berhenti saat selesai/gagal, tak lagi dibutuhkan, atau 401/404. */
export function useJobStatus(meetingId: number, enabled: boolean, intervalMs = 3000): JobStatus | null {
  const [status, setStatus] = useState<JobStatus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    setStatus(null); // jangan memakai kabar lama dari putaran sebelumnya
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const next = await apiFetch<JobStatus>(`/meetings/${meetingId}/status`);
        if (cancelled) return;
        setStatus(next);
        if (FINAL.has(next.state)) return;
      } catch (e) {
        if (cancelled || (e instanceof ApiError && (e.status === 401 || e.status === 404))) return;
        // galat sementara (jaringan, 5xx): tetap mencoba pada putaran berikutnya
      }
      timer = setTimeout(tick, intervalMs);
    };
    void tick();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [meetingId, enabled, intervalMs]);

  return status;
}
