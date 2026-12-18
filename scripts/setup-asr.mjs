#!/usr/bin/env node
// Pilih model transkripsi yang cocok dengan perangkat ini (TUI). / Pick the transcription model that fits this machine (TUI).
// Memasang dependensi alat ini sekali (npm ci di tools/setup-asr) lalu menjalankannya. Perlu Node.js 22+ dan Python 3.10+.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`Node.js 22 or newer is required (found ${process.versions.node}). Without Node you can use: python scripts/setup-asr.py\nPerlu Node.js 22 atau lebih baru (terpasang ${process.versions.node}). Tanpa Node, pakai: python scripts/setup-asr.py`);
  process.exit(1);
}

const tool = join(dirname(fileURLToPath(import.meta.url)), "..", "tools", "setup-asr");
const loader = join(tool, "node_modules", "tsx", "dist", "esm", "index.mjs");
if (!existsSync(loader)) {
  console.log("Installing the setup tool's dependencies (one time)… / Memasang dependensi alat pemasangan (sekali)…");
  const install = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: tool, stdio: "inherit", shell: process.platform === "win32" });
  if (install.status !== 0) process.exit(install.status ?? 1);
}

// Dijalankan dari folder pemanggil (supaya --env berkas relatif tetap benar); pemuat tsx lewat alamat absolut.
const run = spawnSync(process.execPath, ["--import", pathToFileURL(loader).href, join(tool, "src", "main.tsx"), ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(run.status ?? 1);
