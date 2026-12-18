import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

const MB = 1024 * 1024;

// Next meneruskan /api ke FastAPI lewat rewrite dan, bila ada proxy, menyangga isi permintaan di memori. Batas bawaan 10 MB memotong
// unggahan rekaman yang lebih besar (socket hang up, 500). Batas backend (MAX_UPLOAD_MB) bawaan 500 MB; jalur web harus setidaknya sebesar itu.
describe("next.config: unggahan rekaman lewat proxy", () => {
  it("menaikkan batas isi permintaan proxy sampai batas unggah backend (500 MB)", () => {
    const limit = nextConfig.experimental?.proxyClientMaxBodySize;
    expect(limit).toBeDefined();
    const bytes = typeof limit === "number" ? limit : parseSize(String(limit));
    expect(bytes).toBeGreaterThanOrEqual(500 * MB);
  });
});

function parseSize(s: string): number {
  const m = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)$/i.exec(s.trim());
  if (!m) throw new Error(`format ukuran tak dikenal: ${s}`);
  return Number(m[1]) * { b: 1, kb: 1024, mb: MB, gb: 1024 * MB }[m[2].toLowerCase() as "b" | "kb" | "mb" | "gb"];
}
