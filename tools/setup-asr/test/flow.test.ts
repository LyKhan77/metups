import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { analyze, buildSteps, runPlain } from "../src/flow.js";
import type { Options } from "../src/args.js";
import type { Spawn, SpawnResult } from "../src/process.js";
import type { Analysis } from "../src/types.js";
import { fixture } from "./helpers.js";

const ROOT = "/repo";
const PY = ["py", "-3"];

function opts(...argv: string[]): Options {
  const o = parseArgs(["--lang", "en", ...argv]);
  if ("error" in o) throw new Error(o.error);
  return o;
}

/** Python palsu: jawaban analisis dari berkas contoh; perintah lain dicatat dan dijawab menurut daftar `fail`. */
function harness(analysis: Analysis | { error: string } | null, fail: Record<string, number> = {}) {
  const calls: { argv: string[]; cwd?: string; env?: Record<string, string> }[] = [];
  const spawn: Spawn = async (argv, o): Promise<SpawnResult> => {
    calls.push({ argv, cwd: o?.cwd, env: o?.env });
    const line = argv.join(" ");
    if (line.includes("metups.setup_asr") && argv.includes("--json")) {
      if (analysis === null) return { code: 1, stdout: "", stderr: "Traceback boom" };
      return { code: "error" in analysis ? 1 : 0, stdout: JSON.stringify(analysis), stderr: "" };
    }
    o?.onLine?.(`out: ${argv[0]}`);
    const key = Object.keys(fail).find((k) => line.includes(k));
    return { code: key ? fail[key]! : 0, stdout: "", stderr: "" };
  };
  const out: string[] = [];
  return { calls, spawn, out, ctx: { repoRoot: ROOT, py: PY, spawn }, say: (s: string) => out.push(s) };
}

const text = (h: { out: string[] }) => h.out.join("\n");

describe("analyze", () => {
  it("asks Python for the analysis with the project's source on PYTHONPATH and UTF-8 on", async () => {
    const h = harness(fixture("docker-gpu"));
    const a = await analyze(h.ctx, opts("--target", "docker"));
    expect("error" in a).toBe(false);
    const call = h.calls[0]!;
    expect(call.argv).toEqual(["py", "-3", "-m", "metups.setup_asr", "--json", "--env", join(ROOT, ".env"), "--target", "docker"]);
    expect(call.env?.PYTHONPATH).toMatch(/backend[\\/]src$/);
    expect(call.env?.PYTHONUTF8).toBe("1");
    expect(call.cwd).toBe(ROOT);
  });

  it("turns Python's error document and a crash into error codes", async () => {
    expect(await analyze(harness({ error: "docker_unreachable" }).ctx, opts())).toEqual({ error: "docker_unreachable", detail: "" });
    expect(await analyze(harness(null).ctx, opts())).toEqual({ error: "python_failed", detail: "Traceback boom" });
  });
});

describe("buildSteps", () => {
  it("writes .env first, then builds, then downloads, using the commands Python planned", () => {
    const a = fixture("docker-gpu");
    const steps = buildSteps(a, { modelId: "large-v3-turbo", build: true, download: true }, { repoRoot: ROOT, py: PY, spawn: async () => ({ code: 0, stdout: "", stderr: "" }) }, join(ROOT, ".env"));
    expect(steps.map((s) => s.id)).toEqual(["env", "build", "download"]);
    expect(steps[0]!.argv).toEqual(["py", "-3", "-m", "metups.setup_asr", "--env", join(ROOT, ".env"), "--model", "large-v3-turbo", "--yes", "--no-build", "--no-download", "--target", "docker"]);
    expect(steps[1]!.argv).toEqual(a.models.find((m) => m.id === "large-v3-turbo")!.plan.build);
    expect(steps[2]!.argv).toEqual(a.models.find((m) => m.id === "large-v3-turbo")!.plan.download);
    expect(steps[1]!.cwd).toBe("/proj");
  });

  it("leaves out build and download when not wanted, and has no build for native", () => {
    const ctx = { repoRoot: ROOT, py: PY, spawn: async () => ({ code: 0, stdout: "", stderr: "" }) };
    expect(buildSteps(fixture("docker-gpu"), { modelId: "small", build: false, download: false }, ctx, join(ROOT, ".env")).map((s) => s.id)).toEqual(["env"]);
    expect(buildSteps(fixture("native-small-cpu"), { modelId: "small", build: true, download: true }, ctx, join(ROOT, ".env")).map((s) => s.id)).toEqual(["env", "download"]);
  });
});

describe("runPlain", () => {
  it("--yes takes the recommendation, writes .env, builds, downloads and prints the way to start", async () => {
    const h = harness(fixture("docker-gpu"));
    const code = await runPlain(opts("--yes"), h.ctx, h.say);
    expect(code).toBe(0);
    expect(h.calls.map((c) => c.argv.includes("metups.setup_asr") ? (c.argv.includes("--json") ? "analyze" : "env") : c.argv.includes("build") ? "build" : "download")).toEqual(["analyze", "env", "build", "download"]);
    const t = text(h);
    expect(t).toContain("large-v3-turbo");
    expect(t).toContain("ASR_DEVICE=cuda");
    expect(t).toContain("docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build");
    expect(t).toContain("Recommended");
  });

  it("--no-build --no-download only writes .env; --no-write touches nothing", async () => {
    const a = harness(fixture("docker-gpu"));
    expect(await runPlain(opts("--yes", "--no-build", "--no-download"), a.ctx, a.say)).toBe(0);
    expect(a.calls).toHaveLength(2);
    const b = harness(fixture("docker-gpu"));
    expect(await runPlain(opts("--yes", "--no-write"), b.ctx, b.say)).toBe(0);
    expect(b.calls).toHaveLength(1);
    expect(text(b)).toContain("--no-write");
  });

  it("--model picks that model; an unknown model is exit 2 before anything is written", async () => {
    const h = harness(fixture("docker-gpu"));
    expect(await runPlain(opts("--yes", "--model", "small", "--no-build", "--no-download"), h.ctx, h.say)).toBe(0);
    expect(h.calls[1]!.argv).toContain("small");
    const bad = harness(fixture("docker-gpu"));
    expect(await runPlain(opts("--yes", "--model", "gpt-4"), bad.ctx, bad.say)).toBe(2);
    expect(bad.calls).toHaveLength(1);
    expect(text(bad)).toContain("Unknown model: gpt-4");
  });

  it("warns about a model that does not fit but still proceeds when it was asked for", async () => {
    const h = harness(fixture("native-small-cpu"));
    expect(await runPlain(opts("--yes", "--model", "large-v3", "--no-download"), h.ctx, h.say)).toBe(0);
    expect(text(h)).toContain("not expected to fit");
  });

  it("exits 1 and says so when nothing fits and no model was asked for", async () => {
    const none = { ...fixture("native-small-cpu"), recommended_id: null, models: fixture("native-small-cpu").models.map((m) => ({ ...m, fits: false, recommended: false })) };
    const h = harness(none);
    expect(await runPlain(opts("--yes"), h.ctx, h.say)).toBe(1);
    expect(text(h)).toContain("No model fits this device.");
    expect(h.calls).toHaveLength(1);
  });

  it("a failed build stops before the download and prints the command to retry, keeping the .env choice", async () => {
    const h = harness(fixture("docker-gpu-error"), { " build": 1 });
    expect(await runPlain(opts("--yes"), h.ctx, h.say)).toBe(1);
    expect(h.calls.some((c) => c.argv.includes("download-asr"))).toBe(false);
    expect(text(h)).toContain("docker compose build");
    expect(text(h)).toContain("already saved");
  });

  it("reports an unreachable Docker and a crashed Python instead of throwing", async () => {
    const d = harness({ error: "docker_unreachable" });
    expect(await runPlain(opts("--yes", "--target", "docker"), d.ctx, d.say)).toBe(1);
    expect(text(d)).toContain("Docker is not reachable");
    const p = harness(null);
    expect(await runPlain(opts("--yes"), p.ctx, p.say)).toBe(1);
    expect(text(p)).toContain("Traceback boom");
  });

  it("speaks Indonesian when asked", async () => {
    const h = harness(fixture("docker-gpu"));
    const o = parseArgs(["--lang", "id", "--yes", "--no-build", "--no-download"]) as Options;
    await runPlain(o, h.ctx, h.say);
    expect(text(h)).toContain("Direkomendasikan");
    expect(text(h)).toContain("Langkah berikutnya");
  });
});
