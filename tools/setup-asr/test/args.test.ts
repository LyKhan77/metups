import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";

describe("parseArgs", () => {
  it("has interactive defaults", () => {
    expect(parseArgs([])).toEqual({ yes: false, target: "auto", write: true, help: false });
  });

  it("reads every flag", () => {
    const o = parseArgs(["--lang", "en", "--yes", "--target", "native", "--model", "small", "--env", "x/.env", "--no-build", "--download", "--no-write"]);
    expect(o).toEqual({ lang: "en", yes: true, target: "native", model: "small", env: "x/.env", build: false, download: true, write: false, help: false });
  });

  it("accepts -y, --flag=value and --help", () => {
    expect(parseArgs(["-y", "--lang=id", "--model=base"])).toMatchObject({ yes: true, lang: "id", model: "base" });
    expect(parseArgs(["--help"])).toMatchObject({ help: true });
  });

  it("rejects unknown flags, bad values and missing values with a code, not a throw", () => {
    expect(parseArgs(["--wat"])).toEqual({ error: "unknown_flag", detail: "--wat" });
    expect(parseArgs(["--lang", "fr"])).toEqual({ error: "bad_value", detail: "--lang fr" });
    expect(parseArgs(["--target", "cloud"])).toEqual({ error: "bad_value", detail: "--target cloud" });
    expect(parseArgs(["--model"])).toEqual({ error: "missing_value", detail: "--model" });
  });
});
