import type { MeetingStatus } from "./types";

export type SortKey = "date" | "title" | "duration" | "status";
export type SortOrder = "asc" | "desc";

/** Keadaan saringan halaman Rapat; seluruhnya hidup di URL agar bisa dibagikan, dimuat ulang, dan dipakai tombol kembali. */
export type MeetingsFilter = {
  q: string;
  status: MeetingStatus[];
  mine: boolean;
  review: boolean;
  from: string | null; // YYYY-MM-DD
  to: string | null;
  participant: number | null;
  sort: SortKey;
  order: SortOrder;
  page: number; // mulai dari 1
};

export const PAGE_SIZE = 20;
const MAX_PAGE = 5000; // offset API dibatasi 100.000
const MAX_Q = 200; // batas panjang q di server
const STATUSES: readonly MeetingStatus[] = ["uploading", "queued", "processing", "done", "failed"];
const SORTS: readonly SortKey[] = ["date", "title", "duration", "status"];

export const DEFAULT_FILTER: MeetingsFilter = {
  q: "",
  status: [],
  mine: false,
  review: false,
  from: null,
  to: null,
  participant: null,
  sort: "date",
  order: "desc",
  page: 1,
};

function validDate(value: string | null): string | null {
  const m = value && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d ? value : null;
}

const positiveInt = (value: string | null, max: number): number | null =>
  value !== null && /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max ? Number(value) : null;

/** Membaca URL apa adanya dan membuang nilai yang tak sah (tak pernah melempar). */
export function parseFilter(input: string | URLSearchParams): MeetingsFilter {
  const p = typeof input === "string" ? new URLSearchParams(input.replace(/^\?/, "")) : input;
  const from = validDate(p.get("from"));
  let to = validDate(p.get("to"));
  if (from && to && from > to) to = null;
  const sort = p.get("sort") as SortKey;
  const order = p.get("order");
  return {
    q: (p.get("q") ?? "").trim().slice(0, MAX_Q).trim(),
    status: [...new Set(p.getAll("status"))].filter((s): s is MeetingStatus => STATUSES.includes(s as MeetingStatus)),
    mine: p.get("mine") === "1",
    review: p.get("review") === "1",
    from,
    to,
    participant: positiveInt(p.get("participant"), Number.MAX_SAFE_INTEGER),
    sort: SORTS.includes(sort) ? sort : DEFAULT_FILTER.sort,
    order: order === "asc" || order === "desc" ? order : DEFAULT_FILTER.order,
    page: positiveInt(p.get("page"), MAX_PAGE) ?? 1,
  };
}

/** Bentuk URL: hanya yang berbeda dari bawaan, supaya halaman polos tetap `/meetings`. */
export function toSearchParams(f: MeetingsFilter): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  for (const s of f.status) p.append("status", s);
  if (f.mine) p.set("mine", "1");
  if (f.review) p.set("review", "1");
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.participant !== null) p.set("participant", String(f.participant));
  if (f.sort !== DEFAULT_FILTER.sort) p.set("sort", f.sort);
  if (f.order !== DEFAULT_FILTER.order) p.set("order", f.order);
  if (f.page !== 1) p.set("page", String(f.page));
  return p;
}

/** Parameter untuk GET /api/meetings (tanpa tanda tanya): selalu `limit` dan `offset`, sisanya hanya bila berbeda dari bawaan server. */
export function toApiQuery(f: MeetingsFilter): string {
  const p = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String((f.page - 1) * PAGE_SIZE) });
  if (f.q) p.set("q", f.q);
  for (const s of f.status) p.append("status", s);
  if (f.mine) p.set("mine", "true");
  if (f.review) p.set("review", "true");
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.participant !== null) p.set("participant_id", String(f.participant));
  if (f.sort !== DEFAULT_FILTER.sort) p.set("sort", f.sort);
  if (f.order !== DEFAULT_FILTER.order) p.set("order", f.order);
  return p.toString();
}

/** Ada saringan yang mempersempit hasil (urutan dan halaman tidak dihitung). */
export function hasActiveFilter(f: MeetingsFilter): boolean {
  return Boolean(f.q.trim()) || f.status.length > 0 || f.mine || f.review || f.from !== null || f.to !== null || f.participant !== null;
}
