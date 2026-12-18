import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const root = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

export const designMd = () => readFileSync(root("../../DESIGN.md"), "utf8");
export const tokensCss = () => readFileSync(root("../src/styles/tokens.css"), "utf8");

export function designFrontmatter(): Record<string, Record<string, unknown>> {
  const m = designMd().match(/^---\n([\s\S]*?)\n---/);
  if (!m) throw new Error("DESIGN.md tanpa frontmatter");
  return parse(m[1]);
}

export const designColors = () => designFrontmatter().colors as Record<string, string>;

/** Semua berkas CSS aplikasi (tanpa node_modules). */
export function cssFiles(): { path: string; text: string }[] {
  const dir = root("../src");
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((p) => p.endsWith(".css"))
    .map((p) => ({ path: p.replaceAll("\\", "/"), text: readFileSync(`${dir}/${p}`, "utf8") }));
}

export const allCss = () => cssFiles().map((f) => f.text).join("\n");

/** Respons fetch palsu untuk apiFetch. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const srcFile = (rel: string) => readFileSync(root(`../src/${rel}`), "utf8");
export const publicPath = (rel: string) => root(`../public${rel}`);

export const cssOf = (component: string) => srcFile(`components/${component}.module.css`);
export const countGradients = (css: string) => (css.match(/gradient\(/g) ?? []).length;

/** Merutekan fetch menurut URL; tiap panggilan mendapat Response baru (tubuh Response hanya bisa dibaca sekali). */
export function routeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const handler = routes[String(input)];
    if (!handler) throw new Error(`fetch tak terduga: ${String(input)}`);
    return handler();
  });
}

/** XMLHttpRequest palsu: mencatat permintaan dan membiarkan tes menggerakkan progres dan jawaban. */
export class FakeXhr {
  static instances: FakeXhr[] = [];
  static get last() {
    return FakeXhr.instances[FakeXhr.instances.length - 1];
  }
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = "";
  withCredentials = false;
  headers: Record<string, string> = {};
  method = "";
  url = "";
  body: unknown = null;
  aborted = false;
  constructor() {
    FakeXhr.instances.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.onload?.();
  }
  fail() {
    this.onerror?.();
  }
}
