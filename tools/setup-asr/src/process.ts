import { spawn as nodeSpawnProcess } from "node:child_process";

export interface SpawnResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface SpawnOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Dipanggil untuk tiap baris keluaran (stdout dan stderr); \r juga memisahkan baris (kemajuan Docker). */
  onLine?: (line: string) => void;
}

export type Spawn = (argv: string[], options?: SpawnOptions) => Promise<SpawnResult>;

/** Menjalankan perintah tanpa shell (argumen tak ditafsirkan ulang). Biner tak ada: kode 127. */
export const nodeSpawn: Spawn = (argv, options = {}) =>
  new Promise((resolve) => {
    const [cmd, ...args] = argv;
    let stdout = "";
    let stderr = "";
    const pending = { out: "", err: "" };
    const feed = (key: "out" | "err", chunk: string) => {
      const parts = (pending[key] + chunk).split(/\r\n|\n|\r/);
      pending[key] = parts.pop() ?? "";
      for (const line of parts) if (line.trim() !== "") options.onLine?.(line);
    };
    let child;
    try {
      child = nodeSpawnProcess(cmd!, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, windowsHide: true });
    } catch (e) {
      resolve({ code: 127, stdout: "", stderr: String(e) });
      return;
    }
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      stdout += d;
      feed("out", d);
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => {
      stderr += d;
      feed("err", d);
    });
    child.on("error", (e) => resolve({ code: 127, stdout, stderr: stderr + String(e) }));
    child.on("close", (code) => {
      for (const key of ["out", "err"] as const) if (pending[key].trim() !== "") options.onLine?.(pending[key]);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
