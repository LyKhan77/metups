/** Bentuk dokumen `python -m metups.setup_asr --json` (skema 1). Contoh nyata: test/fixtures; dijaga oleh tes Python `test_ui_fixtures_match_the_json_output`. */
export type Lang = "id" | "en";
export type Target = "docker" | "native";

export interface Gpu {
  name: string;
  vram_total_mb: number;
  vram_free_mb: number | null;
}

export interface ModelOption {
  device: "cuda" | "cpu";
  compute_type: string;
  memory_mb: number;
  budget_mb: number;
  rtf: number | null;
  fits: boolean;
  reason_code: "memory" | "speed" | null;
}

export interface Plan {
  fits: boolean;
  env: { ASR_MODEL: string; ASR_DEVICE: string; ASR_COMPUTE_TYPE: string };
  build: string[] | null;
  download: string[];
  up: string[] | null;
  cwd: string;
}

export interface ModelRow {
  id: string;
  params_m: number;
  wer_id: number;
  wer_estimated: boolean;
  download_mb: number;
  fits: boolean;
  recommended: boolean;
  /** Sudah ada utuh di cache Hugging Face di mesin ini: disalin ke Docker (atau dipakai langsung), tidak diunduh ulang. */
  host_cached: boolean;
  option: ModelOption;
  plan: Plan;
}

export interface DockerView {
  cpus: number;
  mem_mb: number;
  gpu_ok: boolean | null;
  gpu_code: "no_image" | "error" | null;
  gpu_raw: string | null;
}

export interface Analysis {
  schema: 1;
  target: Target;
  pyannote: boolean;
  hardware: { cpu_count: number; ram_total_mb: number; ram_available_mb: number; cuda_usable: boolean; in_docker: boolean; gpus: Gpu[] };
  host_gpus: Gpu[];
  docker: DockerView | null;
  recommended_id: string | null;
  models: ModelRow[];
}

export interface AnalysisFailure {
  error: "docker_unreachable" | "python_failed";
  detail: string;
}
