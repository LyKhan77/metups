import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import "../promo/fonts";
import { C } from "../promo/theme";

/** Tutorial terminal: layar-layar TUI `node scripts/setup-asr.mjs` dengan teks dari keluaran sungguhan (docs/promo dan tools/setup-asr/test/fixtures). */
const FPS = 30;
const MONO = "ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace";
type Tone = "dim" | "cyan" | "green" | "red" | "yellow" | "pink" | "bold" | "";
type L = [string, Tone?];
const color: Record<string, string> = { dim: "#7d7a72", cyan: "#5fd7ff", green: "#5fd49a", red: "#ff7a6b", yellow: "#f5b942", pink: "#ff4f8b", bold: "#f7f2e7", "": "#d8d3c6" };
const SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const sec = (s: number) => Math.round(s * FPS);

const ROWS = [
  ["large-v3", "6%≈", "2.7 GB", "-", false, "Estimated at 1.59× the meeting length (slower than the meeting itself) on 12 CPUs."],
  ["large-v3-turbo", "7.1%≈", "2.2 GB", "cuda int8_float16", true, "fits · recommended · already cached"],
  ["large-v2", "7.1%", "2.7 GB", "-", false, "Estimated at 1.59× the meeting length (slower than the meeting itself) on 12 CPUs."],
  ["medium", "10.2%", "2.1 GB", "cuda int8_float16", true, "fits"],
  ["small", "16.3%", "1.8 GB", "cuda float16", true, "fits"],
  ["base", "33.1%", "1.5 GB", "cuda float16", true, "fits"],
  ["tiny", "51.7%", "1.4 GB", "cuda float16", true, "fits"],
] as const;

const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - s.length));

export const TutorialSetup: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const lines: L[] = [];
  const title: L = ["Metups: choose a transcription model", "cyan"];
  if (t < 1.3) {
    const cmd = "node scripts/setup-asr.mjs";
    const n = Math.min(cmd.length, Math.floor(t * 28));
    lines.push([`$ ${cmd.slice(0, n)}${Math.floor(f / 8) % 2 ? "▌" : " "}`]);
  } else if (t < 3.4) {
    const idx = t < 2.1 ? 0 : 1; // sorot bergeser dari Indonesia ke English sebelum Enter
    lines.push(["Bahasa / Language", "cyan"], ["", ""], [`${idx === 0 ? "❯ " : "  "}Bahasa Indonesia`, idx === 0 ? "cyan" : ""], [`${idx === 1 ? "❯ " : "  "}English`, idx === 1 ? "cyan" : ""], ["↑↓ · Enter", "dim"]);
  } else if (t < 5.2) {
    lines.push(title, ["", ""], [`${SPIN[Math.floor(f / 3) % 10]} Checking this machine (testing the GPU inside Docker can take a few seconds)…`, "cyan"]);
  } else if (t < 11.4) {
    const sel = t < 7.4 ? 1 : t < 8.6 ? 0 : t < 9.8 ? 0 : 1; // turbo -> large-v3 (tak muat) -> turbo
    lines.push(title, ["", ""], ["Target: Docker (12 CPUs and 7.6 GB RAM for the Docker VM)"], ["Hardware: 12 CPUs, 7.6 GB RAM, GPU: NVIDIA GeForce RTX 3050 Laptop GPU (4.0 GB)"], ["A Hugging Face token was found: memory is set aside for pyannote.", "yellow"], ["", ""]);
    lines.push([`    ${pad("Model", 16)}${pad("Indonesian WER", 16)}${pad("Memory", 8)}Device`, "dim"]);
    ROWS.forEach((r, i) => {
      const [m, w, mem, dev, ok] = r;
      lines.push([`${i === sel ? "❯ " : "  "}${i === 1 ? "★ " : "  "}${pad(m, 16)}${pad(w, 16)}${pad(mem, 8)}${pad(dev, 19)}${ok ? "✓" : "✗"}`, i === sel ? "cyan" : ""]);
    });
    lines.push(["", ""], [ROWS[sel]![5], ROWS[sel]![4] ? "green" : "red"], [sel === 1 ? "Already in the Hugging Face cache on this machine; it will not be downloaded again." : "large-v3 download: about 3100 MB", "dim"], ["≈ estimate from OpenAI's statements (no Indonesian WER has been published for this model)", "dim"], ["↑↓ choose · Enter to continue · q to quit", "dim"]);
  } else if (t < 14.2) {
    lines.push(title, ["", ""]);
    if (t < 12.6) lines.push(["Build the Docker images now? Needed to download the model; takes a few minutes. [Y/n]", "yellow"], [t > 12.0 ? "y" : "", ""]);
    else lines.push(["✓ Build the Docker images now? [Y/n] y", "green"], ["Copy model large-v3-turbo from the host cache now (no download)? [Y/n]", "yellow"], [t > 13.5 ? "y" : "", ""]);
  } else if (t < 20) {
    lines.push(title, ["", ""], ["✓ Writing .env", "green"]);
    if (t < 18) {
      lines.push([`${SPIN[Math.floor(f / 3) % 10]} Building the Docker images`, "cyan"], ["> docker compose -f docker-compose.yml -f docker-compose.gpu.yml build", "dim"]);
      const tail = ["#17 109.0 npm notice To update run: npm install -g npm@12.2.3", "#17 DONE 109.9s", "#18 [api 5/9] RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project", "#19 [web build 3/5] COPY --from=deps /app/node_modules ./node_modules"];
      tail.slice(0, Math.min(tail.length, Math.floor((t - 14.2) / 0.9) + 1)).forEach((x) => lines.push([`  ${x}`, "dim"]));
    } else {
      lines.push(["✓ Building the Docker images", "green"], [`${SPIN[Math.floor(f / 3) % 10]} Copying the model`, "cyan"], ["> docker compose … run --rm --no-deps -v …:/seed:ro worker python -m metups.cli download-asr --model large-v3-turbo --seed /seed", "dim"]);
    }
  } else {
    lines.push(title, ["", ""], ["Done.", "green"], ["", ""], ["Written to .env: ASR_MODEL=large-v3-turbo, ASR_DEVICE=cuda, ASR_COMPUTE_TYPE=int8_float16"], ["", ""], ["Next steps:", "bold"], ["  docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build", "pink"], ["", ""], ["To change the model later: run this again and then `docker compose up -d`,", "dim"], ["or pick one in Settings, Transcription (no restart).", "dim"]);
  }
  return (
    <AbsoluteFill style={{ background: "#09090b", justifyContent: "center", alignItems: "center" }}>
      <div style={{ width: 1180, height: 640, borderRadius: 18, background: "#101012", boxShadow: "0 30px 80px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(239,233,220,0.12)", overflow: "hidden", position: "relative" }}>
        <div style={{ height: 42, background: "#18181b", display: "flex", alignItems: "center", gap: 8, padding: "0 16px", fontFamily: MONO, fontSize: 14, color: C.inkMuted }}>
          {["#ff5f57", "#febc2e", "#28c840"].map((c) => <span key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c }} />)}
          <span style={{ marginLeft: 12 }}>metups ~ setup</span>
        </div>
        <div style={{ padding: "22px 28px", fontFamily: MONO, fontSize: 19.5, lineHeight: 1.42, whiteSpace: "pre", color: color[""] }}>
          {lines.map(([text, tone], i) => (
            <div key={i} style={{ color: color[tone ?? ""], fontWeight: tone === "bold" || tone === "cyan" ? 700 : 400, minHeight: "1.42em" }}>{text}</div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};
