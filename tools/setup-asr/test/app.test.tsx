import React from "react";
import { render } from "ink-testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App, type ExitState } from "../src/App.js";
import { parseArgs, type Options } from "../src/args.js";
import type { Spawn, SpawnResult } from "../src/process.js";
import type { Analysis } from "../src/types.js";
import { fixture } from "./helpers.js";

const DOWN = "\u001B[B";
const UP = "\u001B[A";
const ENTER = "\r";

function opts(...argv: string[]): Options {
  const o = parseArgs(argv);
  if ("error" in o) throw new Error(o.error);
  return o;
}

function makeSpawn(analysis: Analysis, { python = true, fail = {} as Record<string, number> } = {}) {
  const calls: string[] = [];
  const spawn: Spawn = async (argv, o): Promise<SpawnResult> => {
    const line = argv.join(" ");
    calls.push(line);
    if (argv.includes("--version")) return python && argv[0] === "py" ? { code: 0, stdout: "Python 3.12.1", stderr: "" } : { code: 127, stdout: "", stderr: "" };
    if (argv.includes("--json")) return { code: 0, stdout: JSON.stringify(analysis), stderr: "" };
    o?.onLine?.(`log: ${argv[0]} ${argv[argv.length - 1]}`);
    await new Promise((r) => setTimeout(r, 5));
    const key = Object.keys(fail).find((k) => line.includes(k));
    return { code: key ? fail[key]! : 0, stdout: "", stderr: "" };
  };
  return { spawn, calls };
}

async function until(read: () => string | undefined, needle: string, ms = 3000) {
  const t0 = Date.now();
  while (!(read() ?? "").includes(needle)) {
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for "${needle}". Last frame:\n${read()}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

/** Ink memasang pendengar masukan sesudah bingkai tergambar; seorang pengguna selalu lebih lambat dari itu, jadi tes memberi jeda sebelum menekan. */
async function press(m: { stdin: { write: (s: string) => void } }, key: string) {
  await new Promise((r) => setTimeout(r, 40));
  m.stdin.write(key);
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function mount(analysis: Analysis, o: Options, extra: { python?: boolean; fail?: Record<string, number>; lang?: "id" | "en" } = {}) {
  const { spawn, calls } = makeSpawn(analysis, extra);
  const exit: ExitState = { code: 1 };
  const app = render(<App opts={o} spawn={spawn} repoRoot="/repo" initialLang={extra.lang ?? "id"} exit={exit} />);
  cleanups.push(() => app.unmount());
  const frame = () => app.lastFrame();
  return { ...app, frame, calls, exit };
}

describe("language first", () => {
  it("asks for the language before anything else, highlighting the detected one", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts(), { lang: "id" });
    await until(m.frame, "Bahasa / Language");
    expect(m.frame()).toMatch(/❯ Bahasa Indonesia/);
    expect(m.calls).toEqual([]); // belum memeriksa apa pun
  });

  it("switches the whole screen to English after choosing English", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts(), { lang: "id" });
    await until(m.frame, "Bahasa / Language");
    await press(m, DOWN);
    await until(m.frame, "❯ English");
    await press(m, ENTER);
    await until(m.frame, "Indonesian WER");
    expect(m.frame()).toContain("Metups: choose a transcription model");
  });

  it("skips the language screen with --lang", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    expect(m.frame()).not.toContain("Bahasa / Language");
  });
});

describe("choosing a model", () => {
  it("lists the models with the recommended one highlighted and explains the highlighted row", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    expect(m.frame()).toMatch(/❯ ★? ?large-v3-turbo/);
    expect(m.frame()).toContain("fits · recommended");
    expect(m.frame()).toContain("Target: Docker");
    await press(m, UP); // large-v3: tidak muat
    await until(m.frame, "Estimated at");
    expect(m.frame()).toMatch(/❯ .*large-v3 /);
  });

  it("moves with the arrows and stays inside the list", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    for (let i = 0; i < 12; i++) await press(m, DOWN);
    await until(m.frame, "❯ ");
    expect(m.frame()).toMatch(/❯ .*tiny/);
    for (let i = 0; i < 12; i++) await press(m, UP);
    await until(m.frame, "large-v3 ");
    expect(m.frame()).toMatch(/❯ .*large-v3 /);
  });

  it("q quits without writing anything", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    await press(m, "q");
    await until(m.frame, "Cancelled. .env was not changed.");
    expect(m.exit.code).toBe(1);
    expect(m.calls.some((c) => c.includes("metups.setup_asr") && !c.includes("--json"))).toBe(false);
  });
});

describe("the whole path", () => {
  it("recommended model, build yes, download yes: writes .env, builds, downloads, shows the start command", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    await press(m, ENTER);
    await until(m.frame, "Build the Docker images now?");
    await press(m, "y");
    await until(m.frame, "Download model large-v3-turbo now");
    await press(m, "y");
    await until(m.frame, "Done.");
    expect(m.frame()).toContain("docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build");
    expect(m.frame()).toContain("ASR_DEVICE=cuda");
    expect(m.exit.code).toBe(0);
    const steps = m.calls.filter((c) => !c.includes("--version") && !c.includes("--json"));
    expect(steps.map((c) => (c.includes("metups.setup_asr") ? "env" : c.includes("build") ? "build" : "download"))).toEqual(["env", "build", "download"]);
  });

  it("Enter takes the default (yes) and n skips the download", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    await press(m, ENTER);
    await until(m.frame, "Build the Docker images now?");
    await press(m, ENTER);
    await until(m.frame, "Download model");
    await press(m, "n");
    await until(m.frame, "Done.");
    expect(m.calls.some((c) => c.includes("download-asr"))).toBe(false);
    expect(m.calls.some((c) => c.endsWith("build"))).toBe(true);
  });

  it("flags answer the questions: --no-build --no-download goes straight to writing .env", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en", "--no-build", "--no-download"));
    await until(m.frame, "Indonesian WER");
    await press(m, ENTER);
    await until(m.frame, "Done.");
    expect(m.frame()).not.toContain("Build the Docker images now?");
  });

  it("a model that does not fit asks for confirmation; n goes back to the list", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    await press(m, UP);
    await until(m.frame, "Estimated at");
    await press(m, ENTER);
    await until(m.frame, "Use this model anyway?");
    expect(m.frame()).toContain("not expected to fit");
    await press(m, "n");
    await until(m.frame, "Indonesian WER");
    expect(m.calls.some((c) => c.includes("metups.setup_asr") && !c.includes("--json"))).toBe(false);
  });

  it("a failed build stops, shows how to retry, and exits 1", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"), { fail: { " build": 1 } });
    await until(m.frame, "Indonesian WER");
    await press(m, ENTER);
    await until(m.frame, "Build the Docker images now?");
    await press(m, "y");
    await until(m.frame, "Download model");
    await press(m, "y");
    await until(m.frame, "Failed at step: Building the Docker images.");
    expect(m.frame()).toContain("already saved in .env");
    expect(m.frame()).toContain("docker compose -f docker-compose.yml -f docker-compose.gpu.yml build");
    expect(m.exit.code).toBe(1);
    expect(m.calls.some((c) => c.includes("download-asr"))).toBe(false);
  });

  it("--no-write shows the plan and stops", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en", "--no-write"));
    await until(m.frame, "Indonesian WER");
    await press(m, ENTER);
    await until(m.frame, "(--no-write) nothing written");
    expect(m.exit.code).toBe(0);
  });
});

describe("when the check cannot run", () => {
  it("tells how to get Python when none is found", async () => {
    const m = mount(fixture("docker-gpu-pyannote"), opts("--lang", "en"), { python: false });
    await until(m.frame, "Python 3.10 or newer was not found");
    expect(m.exit.code).toBe(1);
  });
});

describe("a model that is already on this machine", () => {
  it("says it will not be downloaded again, and asks to copy instead of download", async () => {
    const m = mount(fixture("docker-gpu-seeded"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    expect(m.frame()).toContain("will not be downloaded again");
    await press(m, ENTER);
    await until(m.frame, "Build the Docker images now?");
    await press(m, "y");
    await until(m.frame, "Copy model large-v3-turbo from the host cache");
    expect(m.frame()).not.toContain("Download model");
    await press(m, "y");
    await until(m.frame, "Done.");
    const download = m.calls.find((c) => c.includes("download-asr"))!;
    expect(download).toContain("--seed /seed");
  });

  it("keeps the normal download question for a model that is not cached", async () => {
    const m = mount(fixture("docker-gpu-seeded"), opts("--lang", "en"));
    await until(m.frame, "Indonesian WER");
    for (let i = 0; i < 3; i++) await press(m, DOWN); // turbo -> large-v2 -> medium -> small
    await until(m.frame, "❯   small");
    expect(m.frame()).not.toContain("will not be downloaded again");
    await press(m, ENTER);
    await until(m.frame, "Build the Docker images now?");
    await press(m, "y");
    await until(m.frame, "Download model small now");
  });
});
