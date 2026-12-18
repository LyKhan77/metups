import { join, resolve } from "node:path";
import type { Options } from "./args.js";
import { describeHardware, plainTable } from "./describe.js";
import { detectLang, translator, type Key, type T } from "./i18n.js";
import type { Spawn } from "./process.js";
import { findPython } from "./python.js";
import type { Analysis, AnalysisFailure, ModelRow } from "./types.js";

export interface Ctx {
  repoRoot: string;
  py: string[];
  spawn: Spawn;
}

export interface Step {
  id: "env" | "build" | "download";
  argv: string[];
  cwd: string;
  env?: Record<string, string>;
}

export interface Selection {
  modelId: string;
  build: boolean;
  download: boolean;
}

export const envPathFor = (ctx: Ctx, opts: Options) => (opts.env ? resolve(opts.env) : join(ctx.repoRoot, ".env"));

const pythonEnv = (ctx: Ctx) => ({ PYTHONPATH: join(ctx.repoRoot, "backend", "src"), PYTHONUTF8: "1" });

export function isFailure(x: Analysis | AnalysisFailure): x is AnalysisFailure {
  return "error" in x;
}

/** Satu-satunya perekomendasi ada di Python; di sini hanya memanggilnya dan membaca dokumen JSON-nya. */
export async function analyze(ctx: Ctx, opts: Options): Promise<Analysis | AnalysisFailure> {
  const argv = [...ctx.py, "-m", "metups.setup_asr", "--json", "--env", envPathFor(ctx, opts), "--target", opts.target];
  const r = await ctx.spawn(argv, { cwd: ctx.repoRoot, env: pythonEnv(ctx) });
  let doc: unknown = null;
  try {
    doc = JSON.parse(r.stdout);
  } catch {
    doc = null;
  }
  if (doc && typeof doc === "object" && "error" in doc && (doc as { error: string }).error === "docker_unreachable") return { error: "docker_unreachable", detail: "" };
  if (r.code === 0 && doc && typeof doc === "object" && "models" in doc) return doc as Analysis;
  const detail = (r.stderr.trim() || r.stdout.trim()).split(/\r?\n/).slice(-3).join("\n");
  return { error: "python_failed", detail };
}

/** .env ditulis dulu (lewat Python, yang menjaga bita dan atomik), lalu membangun, lalu mengunduh. Perintahnya disusun Python (`plan`). */
export function buildSteps(a: Analysis, sel: Selection, ctx: Ctx, envPath: string): Step[] {
  const row = a.models.find((m) => m.id === sel.modelId) as ModelRow;
  const steps: Step[] = [
    {
      id: "env",
      argv: [...ctx.py, "-m", "metups.setup_asr", "--env", envPath, "--model", sel.modelId, "--yes", "--no-build", "--no-download", "--target", a.target],
      cwd: ctx.repoRoot,
      env: pythonEnv(ctx),
    },
  ];
  if (sel.build && row.plan.build) steps.push({ id: "build", argv: row.plan.build, cwd: row.plan.cwd });
  if (sel.download) steps.push({ id: "download", argv: row.plan.download, cwd: row.plan.cwd });
  return steps;
}

export type RunResult = { ok: true } | { ok: false; step: Step; code: number };

export async function runSteps(steps: Step[], spawn: Spawn, hooks: { onStart?: (s: Step) => void; onLine?: (l: string) => void } = {}): Promise<RunResult> {
  for (const step of steps) {
    hooks.onStart?.(step);
    const r = await spawn(step.argv, { cwd: step.cwd, env: step.env, onLine: hooks.onLine });
    if (r.code !== 0) return { ok: false, step, code: r.code };
  }
  return { ok: true };
}

export function failureText(t: T, f: AnalysisFailure): string {
  return f.error === "docker_unreachable" ? t("detect.docker_unreachable") : t("detect.failed", { detail: f.detail });
}

export function failedStepLines(t: T, r: { step: Step }): string[] {
  const lines = [t("run.failed", { step: t(`step.${r.step.id}` as Key) })];
  if (r.step.id !== "env") lines.push(t("run.saved_retry"));
  lines.push(`> ${r.step.argv.join(" ")}`);
  return lines;
}

export function nextStepLines(t: T, a: Analysis, row: ModelRow): string[] {
  const e = row.plan.env;
  return [
    t("done.env", { model: e.ASR_MODEL, device: e.ASR_DEVICE, compute: e.ASR_COMPUTE_TYPE }),
    "",
    t("done.next"),
    row.plan.up ? `  ${row.plan.up.join(" ")}` : `  ${t("done.next_native")}`,
    t("done.lazy_download"),
    t("done.change_later"),
  ];
}

/** Mode tanpa TUI (`--yes` atau terminal bukan TTY): sama alurnya, keluaran berupa teks biasa. Mengembalikan kode keluar. */
export async function runPlain(opts: Options, ctx: Ctx, say: (line: string) => void): Promise<number> {
  const t = translator(opts.lang ?? detectLang(process.env, Intl.DateTimeFormat().resolvedOptions().locale));
  const a = await analyze(ctx, opts);
  if (isFailure(a)) {
    say(failureText(t, a));
    return 1;
  }
  for (const l of describeHardware(t, a)) say(l);
  say("");
  for (const l of plainTable(t, a)) say(l);
  const chosen = opts.model ?? a.recommended_id;
  if (opts.model === undefined) {
    if (chosen === null) {
      say(t("select.none"));
      return 1;
    }
    const best = a.models.find((m) => m.id === chosen)!;
    say(t("select.recommended", { id: chosen, device: best.option.device, compute: best.option.compute_type }));
  }
  const row = a.models.find((m) => m.id === chosen);
  if (!row) {
    say(t("err.unknown_model", { id: String(chosen) }));
    return 2;
  }
  if (!row.fits) say(t("warn.not_fit"));
  const e = row.plan.env;
  if (!opts.write) {
    say(t("plain.no_write", { model: e.ASR_MODEL, device: e.ASR_DEVICE, compute: e.ASR_COMPUTE_TYPE }));
    return 0;
  }
  const steps = buildSteps(a, { modelId: row.id, build: opts.build ?? true, download: opts.download ?? true }, ctx, envPathFor(ctx, opts));
  const result = await runSteps(steps, ctx.spawn, { onStart: (s) => say(`\n> ${s.argv.join(" ")}`), onLine: say });
  if (!result.ok) {
    for (const l of failedStepLines(t, result)) say(l);
    return 1;
  }
  say("");
  for (const l of nextStepLines(t, a, row)) say(l);
  return 0;
}

/** Mencari Python lebih dulu; null bila tak ada (antarmuka menampilkan petunjuk memasangnya). */
export async function resolveCtx(spawn: Spawn, repoRoot: string): Promise<Ctx | null> {
  const py = await findPython(spawn);
  return py ? { repoRoot, py, spawn } : null;
}
