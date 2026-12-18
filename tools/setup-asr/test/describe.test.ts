import { describe, expect, it } from "vitest";
import { describeHardware, rowNote } from "../src/describe.js";
import { translator } from "../src/i18n.js";
import { fixture } from "./helpers.js";

describe("rowNote", () => {
  it("says why a model does not fit, in the chosen language, with GB like the web screen", () => {
    const a = fixture("docker-gpu-error");
    const big = a.models.find((m) => m.id === "large-v3")!;
    expect(rowNote(translator("id"), big, a)).toBe("Diperkirakan 1.59× durasi rapat (lebih lambat dari rapat itu sendiri) pada 12 CPU.");
    expect(rowNote(translator("en"), big, a)).toBe("Estimated at 1.59× the meeting length (slower than the meeting itself) on 12 CPUs.");
  });

  it("explains memory shortfalls for RAM and for GPU memory", () => {
    const a = fixture("native-small-cpu");
    const ram = { ...a.models[0]!, fits: false, option: { ...a.models[0]!.option, device: "cpu" as const, reason_code: "memory" as const, memory_mb: 2750, budget_mb: 2048 } };
    expect(rowNote(translator("en"), ram, a)).toBe("Needs about 2.7 GB of RAM, budget 2.0 GB.");
    const gpu = { ...a.models[0]!, fits: false, option: { ...a.models[0]!.option, device: "cuda" as const, reason_code: "memory" as const } };
    expect(rowNote(translator("id"), gpu, a)).toMatch(/memori GPU/);
  });

  it("says fits, and recommended for the top pick", () => {
    const a = fixture("docker-gpu");
    const top = a.models.find((m) => m.recommended)!;
    expect(rowNote(translator("en"), top, a)).toBe("fits · recommended");
    expect(rowNote(translator("en"), a.models.find((m) => m.fits && !m.recommended)!, a)).toBe("fits");
  });
});

describe("describeHardware", () => {
  it("states the Docker target with the VM limits and the GPU", () => {
    const lines = describeHardware(translator("en"), fixture("docker-gpu"));
    expect(lines[0]).toBe("Target: Docker (12 CPUs and 7.6 GB RAM for the Docker VM)");
    expect(lines[1]).toBe("Hardware: 12 CPUs, 7.6 GB RAM, GPU: NVIDIA GeForce RTX 3050 Laptop GPU (4.0 GB)");
  });

  it("warns when the host GPU cannot be used by Docker, with the raw reason, and when it was not tested", () => {
    expect(describeHardware(translator("en"), fixture("docker-gpu-error")).join("\n")).toContain("could not select device driver");
    expect(describeHardware(translator("id"), fixture("docker-no-image")).join("\n")).toContain("docker compose build");
  });

  it("notes the pyannote reserve and the native target", () => {
    expect(describeHardware(translator("id"), fixture("docker-gpu-pyannote")).join("\n")).toContain("pyannote");
    expect(describeHardware(translator("en"), fixture("native-small-cpu"))[0]).toBe("Target: directly on this machine, without Docker");
  });
});

describe("models already on this machine", () => {
  it("are marked in the row note, in both languages", () => {
    const a = fixture("docker-gpu-seeded");
    const turbo = a.models.find((m) => m.id === "large-v3-turbo")!;
    expect(rowNote(translator("en"), turbo, a)).toBe("fits · recommended · already cached");
    expect(rowNote(translator("id"), turbo, a)).toBe("muat · direkomendasikan · sudah ada");
    expect(rowNote(translator("en"), a.models.find((m) => m.id === "small")!, a)).toBe("fits");
  });
});
