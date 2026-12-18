import type { Spawn } from "./process.js";

const CANDIDATES = [["py", "-3"], ["python"], ["python3"]];

/** Penerjemah Python 3.10+ pertama yang sungguh Python (bukan stub Microsoft Store, bukan biner yang tak ada). */
export async function findPython(spawn: Spawn): Promise<string[] | null> {
  for (const cmd of CANDIDATES) {
    const r = await spawn([...cmd, "--version"]);
    const m = /Python (\d+)\.(\d+)/.exec(`${r.stdout}\n${r.stderr}`);
    if (r.code === 0 && m && Number(m[1]) === 3 && Number(m[2]) >= 10) return cmd;
  }
  return null;
}
