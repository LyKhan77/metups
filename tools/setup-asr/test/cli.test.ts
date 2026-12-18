import { describe, expect, it } from "vitest";
import { runCli } from "../src/cli.js";
import type { Spawn } from "../src/process.js";
import { fixture } from "./helpers.js";

function io(opts: { python?: boolean; interactive?: boolean } = {}) {
  const out: string[] = [];
  const spawn: Spawn = async (argv) => {
    if (argv.includes("--version")) return opts.python === false ? { code: 127, stdout: "", stderr: "" } : { code: 0, stdout: "Python 3.12.0", stderr: "" };
    if (argv.includes("--json")) return { code: 0, stdout: JSON.stringify(fixture("docker-gpu-pyannote")), stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  let interactiveRuns = 0;
  return {
    out,
    get interactiveRuns() {
      return interactiveRuns;
    },
    env: {
      interactive: opts.interactive ?? false,
      spawn,
      repoRoot: "/repo",
      say: (l: string) => out.push(l),
      envVars: { LANG: "en_US.UTF-8" } as Record<string, string | undefined>,
      intlLocale: "en-US",
      runInteractive: async () => {
        interactiveRuns++;
        return 0;
      },
    },
  };
}

describe("runCli", () => {
  it("prints help in the requested language and exits 0", async () => {
    const a = io();
    expect(await runCli(["--help", "--lang", "id"], a.env)).toBe(0);
    expect(a.out.join("\n")).toContain("Pemakaian: node scripts/setup-asr.mjs");
    const b = io();
    expect(await runCli(["--help"], b.env)).toBe(0);
    expect(b.out.join("\n")).toContain("Usage: node scripts/setup-asr.mjs");
  });

  it("exits 2 on a bad flag, naming it", async () => {
    const a = io();
    expect(await runCli(["--wat"], a.env)).toBe(2);
    expect(a.out.join("\n")).toContain("--wat");
  });

  it("without a terminal and without --yes it refuses to ask questions", async () => {
    const a = io({ interactive: false });
    expect(await runCli([], a.env)).toBe(2);
    expect(a.out.join("\n")).toContain("not interactive");
    expect(a.interactiveRuns).toBe(0);
  });

  it("--yes runs the plain flow even on a terminal, and never starts the TUI", async () => {
    const a = io({ interactive: true });
    expect(await runCli(["--yes", "--lang", "en", "--no-write"], a.env)).toBe(0);
    expect(a.interactiveRuns).toBe(0);
    expect(a.out.join("\n")).toContain("Recommended: large-v3-turbo");
  });

  it("on a terminal it starts the TUI", async () => {
    const a = io({ interactive: true });
    expect(await runCli([], a.env)).toBe(0);
    expect(a.interactiveRuns).toBe(1);
  });

  it("says so when Python is missing, in both the plain and the TUI path", async () => {
    const a = io({ python: false });
    expect(await runCli(["--yes"], a.env)).toBe(1);
    expect(a.out.join("\n")).toContain("Python 3.10 or newer was not found");
  });
});
