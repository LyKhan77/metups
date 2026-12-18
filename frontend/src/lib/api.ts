import { currentLocale, t } from "@/i18n/core";
import { goto } from "./navigation";

export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

type ApiInit = Omit<RequestInit, "body"> & { json?: unknown; body?: BodyInit | null };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const CSRF_EXEMPT = new Set(["/auth/login"]); // sama dengan sisi server

let csrfToken: string | null = null;
export const setCsrfToken = (token: string | null) => {
  csrfToken = token;
};

function detailMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (status === 422) return t("api.invalid_data");
  return status >= 500 ? t("api.server_error", { status }) : t("api.request_failed", { status });
}

/** Sesi habis: ingat halaman ini lalu ke login (kecuali sudah di login, agar 401 "sandi salah" tak berputar). */
function handleUnauthorized() {
  if (window.location.pathname === "/login") return;
  sessionStorage.setItem("returnTo", window.location.pathname + window.location.search);
  goto("/login");
}

async function ensureCsrf(): Promise<string> {
  if (!csrfToken) csrfToken = (await apiFetch<{ csrf_token: string }>("/me")).csrf_token;
  return csrfToken;
}

/** Mengirim permintaan dan mengembalikan respons yang sudah dipastikan sukses; galat server, jaringan, dan sesi habis ditangani di sini. */
async function request(path: string, init: ApiInit): Promise<Response> {
  const { json, ...rest } = init;
  const method = (rest.method ?? "GET").toUpperCase();
  const headers = new Headers(rest.headers);
  headers.set("Accept-Language", currentLocale()); // galat dari server kembali dalam bahasa layar ini
  if (json !== undefined) headers.set("Content-Type", "application/json");
  if (!SAFE_METHODS.has(method) && !CSRF_EXEMPT.has(path)) headers.set("X-CSRF-Token", await ensureCsrf());

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...rest,
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, t("api.network"));
  }

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    throw new ApiError(res.status, detailMessage(await res.json().catch(() => null), res.status));
  }
  return res;
}

/** Semua panggilan ke backend lewat sini: cookie sesi, header CSRF pada metode yang mengubah data, galat berbahasa Indonesia. */
export async function apiFetch<T = void>(path: string, init: ApiInit = {}): Promise<T> {
  const res = await request(path, init);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Seperti `apiFetch` untuk daftar berhalaman: `total` dari header `X-Total-Count`, atau null bila tak ada atau bukan bilangan bulat tak negatif. */
export async function apiFetchWithTotal<T>(path: string, init: ApiInit = {}): Promise<{ data: T; total: number | null }> {
  const res = await request(path, init);
  const raw = res.headers.get("X-Total-Count");
  return { data: (await res.json()) as T, total: raw !== null && /^\d+$/.test(raw) ? Number(raw) : null };
}

/** Seperti `apiFetch` untuk jawaban berupa berkas (mis. zip): isi sebagai Blob, bersama header-nya. */
export async function apiBlob(path: string, init: ApiInit = {}): Promise<{ blob: Blob; headers: Headers }> {
  const res = await request(path, init);
  return { blob: await res.blob(), headers: res.headers };
}

/** POST JSON yang jawabannya dibaca sebagai aliran (SSE). Galat server dan sesi habis ditangani seperti `apiFetch`; pembatalan (abort) diteruskan apa adanya. */
export async function apiStream(path: string, json: unknown, signal?: AbortSignal): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json", "X-CSRF-Token": await ensureCsrf(), "Accept-Language": currentLocale() });
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", headers, body: JSON.stringify(json), credentials: "same-origin", signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, t("api.network"));
  }
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    throw new ApiError(res.status, detailMessage(await res.json().catch(() => null), res.status));
  }
  return res;
}

type UploadOptions = { onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal };

/** Mengunggah berkas (multipart, field "file") dengan progres. fetch belum punya progres unggah, jadi memakai XHR. */
export async function apiUpload<T = void>(path: string, file: File, opts: UploadOptions = {}): Promise<T> {
  const send = (csrf: string) =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api${path}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader("X-CSRF-Token", csrf);
      xhr.setRequestHeader("Accept-Language", currentLocale());
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) opts.onProgress?.(e.loaded, e.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* tubuh kosong atau bukan JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300) return resolve(body as T);
        if (xhr.status === 401) handleUnauthorized();
        reject(new ApiError(xhr.status, detailMessage(body, xhr.status)));
      };
      xhr.onerror = () => reject(new ApiError(0, t("api.network")));
      xhr.onabort = () => reject(new DOMException("Dibatalkan", "AbortError"));
      opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  // Bila token sudah ada, permintaan dimulai seketika (tanpa menunggu microtask).
  return csrfToken ? send(csrfToken) : ensureCsrf().then(send);
}
