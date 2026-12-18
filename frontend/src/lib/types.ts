/** Bentuk data dari API (lihat backend/src/metups/api/routers/meetings.py). */
export type MeetingStatus = "uploading" | "queued" | "processing" | "done" | "failed";

export type MeetingSummary = {
  id: number;
  title: string;
  started_at: string;
  duration_s: number | null;
  status: MeetingStatus;
  created_by: number;
  audio_deleted_at: string | null;
  has_audio: boolean;
  participants: { id: number; name: string }[];
};

/** Butir dari GET /api/meetings: ringkasan rapat ditambah cuplikan rekap dan hitungan untuk daftar. */
export type MeetingListItem = MeetingSummary & {
  recap: string | null;
  decision_count: number;
  task_count: number;
  unnamed_speakers: number;
};

export type SegmentDto = { id: number; cluster_id: number | null; start_s: number; end_s: number; text: string };

export type ClusterDto = { id: number; label: string; user_id: number | null; user_name: string | null; match_score: number | null };

export type SummaryPoint = { teks: string; segment_ids: number[] };
export type SummaryContent = {
  ringkasan: string;
  topik: { judul: string; mulai_s: number; akhir_s: number }[];
  keputusan: SummaryPoint[];
  action_items: { teks: string; pic: string | null; tenggat: string | null; segment_ids: number[] }[];
  pertanyaan_terbuka: SummaryPoint[];
  dibuang: number;
};
export type SummaryDto = { version: number; edited: boolean; created_at: string; content: SummaryContent };

export type ActionItemDto = {
  id: number;
  text: string;
  owner_user_id: number | null;
  owner_name: string | null;
  owner_label: string | null;
  due_date: string | null; // YYYY-MM-DD
  done: boolean;
  source_segment_ids: number[];
};

export type MeetingDetail = {
  meeting: MeetingSummary;
  segments: SegmentDto[];
  clusters: ClusterDto[];
  summary: SummaryDto | null;
  action_items: ActionItemDto[];
};

/** Baris dari GET /api/action-items: tugas lintas rapat milik pengguna. */
export type TaskRowDto = {
  id: number;
  meeting_id: number;
  meeting_title: string;
  text: string;
  owner_user_id: number | null;
  owner_label: string | null;
  due_date: string | null; // YYYY-MM-DD
  done: boolean;
};

/** Pengaturan model bahasa dari GET|PUT /api/admin/settings. Kuncinya tak pernah dikirim server, hanya `has_key`. */
export type LlmSettingsDto = { base_url: string; model: string; has_key: boolean; is_local: boolean };
/** `demo`: server berjalan dengan PROVIDERS_MODE=demo, jadi transkrip, rekap, dan Comi berisi data sintetis, bukan dari model yang diatur. */
export type ProvidersMode = "demo" | "real";
export type LlmTestResult = { ok: boolean; detail: string };

/** Kutipan jawaban Comi (peristiwa SSE `citations` dan `GET /api/chat/sessions/{id}`). `user_id` mewarnai kutipan seperti di rapat.
 *  `meeting_started_at` dan `user_id` tidak ada pada percakapan yang disimpan sebelum 0.4.5; klien harus tahan terhadap ketiadaannya. */
export type CitationDto = {
  segment_id: number;
  meeting_id: number;
  meeting_title: string;
  meeting_started_at?: string;
  start_s: number;
  speaker: string;
  user_id?: number | null;
  text: string;
};

export type ChatSessionDto = { id: number; title: string; created_at: string };
export type ChatMessageDto = { id: number; role: "user" | "assistant"; content: string; citations: CitationDto[] | null; created_at: string };
export type ChatSessionDetail = ChatSessionDto & { messages: ChatMessageDto[] };

/** Anggota dari GET /api/admin/users (hanya admin). */
export type AdminUser = { id: number; email: string; name: string; role: "admin" | "member"; active: boolean; created_at: string; has_voice: boolean };

/** GET /api/admin/health. */
export type HealthDto = {
  db: "ok" | "error";
  worker_last_seen: string | null;
  llm: { configured: boolean; is_local: boolean | null };
  disk_free_gb: number;
  disk_total_gb: number;
  audio_used_bytes: number;
};

/** Rekomendasi model ASR menurut perangkat worker (GET /api/admin/asr). `reason_code` dipakai antarmuka untuk menyusun kalimat dalam bahasa pengguna. */
export type AsrOption = { device: "cuda" | "cpu"; compute_type: string; memory_mb: number; budget_mb: number; rtf: number | null; fits: boolean; reason: string | null; reason_code: "memory" | "speed" | null };
export type AsrModelRow = {
  id: string;
  params_m: number;
  wer_id: number;
  wer_estimated: boolean;
  wer_en: number;
  download_mb: number;
  options: AsrOption[];
  fits: boolean | null;
  best: AsrOption | null;
  recommended: boolean;
  cached: boolean;
};
export type AsrHardware = { cpu_count: number; ram_total_mb: number; ram_available_mb: number; gpus: { name: string; vram_total_mb: number; vram_free_mb: number | null }[]; cuda_usable: boolean; cuda_problem: string | null; in_docker: boolean };
export type AsrDownload = { model: string; state: "requested" | "downloading" | "done" | "failed"; error: string | null; progress_mb?: number | null };
export type AsrView = {
  hardware: AsrHardware | null;
  hardware_at: string | null;
  recommended: string | null;
  gpu_note: string | null;
  models: AsrModelRow[];
  selected: { model: string; device: string; compute_type: string; fits: boolean | null } | null;
  effective: { model: string; device: string; compute_type: string };
  download: AsrDownload | null;
  needs_choice: boolean;
  providers_mode: "demo" | "real";
  in_docker_cpu_only: boolean;
};
