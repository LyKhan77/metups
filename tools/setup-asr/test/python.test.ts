import { describe, expect, it } from "vitest";
import { findPython } from "../src/python.js";
import type { Spawn, SpawnResult } from "../src/process.js";

const ok = (stdout: string): SpawnResult => ({ code: 0, stdout, stderr: "" });
const fake = (answers: Record<string, SpawnResult>): { spawn: Spawn; tried: string[] } => {
  const tried: string[] = [];
  return {
    tried,
    spawn: async (argv) => {
      tried.push(argv.join(" "));
      return answers[argv.join(" ")] ?? { code: 127, stdout: "", stderr: "" };
    },
  };
};

describe("findPython", () => {
  it("takes the first interpreter that really is Python 3.10 or newer", async () => {
    const { spawn, tried } = fake({ "py -3 --version": ok("Python 3.12.4\n"), "python --version": ok("Python 3.12.4\n") });
    expect(await findPython(spawn)).toEqual(["py", "-3"]);
    expect(tried).toEqual(["py -3 --version"]);
  });

  it("skips the Microsoft Store stub, a missing binary and Python that is too old", async () => {
    const { spawn } = fake({
      "py -3 --version": { code: 9009, stdout: "", stderr: "Python was not found; run without arguments to install from the Microsoft Store" },
      "python --version": ok("Python 3.9.18"),
      "python3 --version": ok("Python 3.11.2"),
    });
    expect(await findPython(spawn)).toEqual(["python3"]);
  });

  it("reads the version from stderr too (very old builds) and returns null when nothing works", async () => {
    expect(await findPython(fake({ "py -3 --version": { code: 0, stdout: "", stderr: "Python 3.10.0" } }).spawn)).toEqual(["py", "-3"]);
    expect(await findPython(fake({}).spawn)).toBeNull();
  });
});
