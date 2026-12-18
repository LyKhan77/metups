import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Admin sekali pakai untuk satu putaran uji, dibuat lewat CLI di kontainer api (tanpa sandi yang tertulis di repo). */
export default function globalSetup() {
  if (process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD) return;
  const email = `e2e-${Date.now()}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const repoRoot = path.resolve(here, "..", "..");
  try {
    execFileSync("docker", ["compose", "exec", "-T", "-e", `ADMIN_PASSWORD=${password}`, "api", "python", "-m", "metups.cli", "create-admin", "--email", email, "--name", "Admin E2E"], {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    throw new Error(`Tak bisa membuat admin uji lewat docker compose (jalankan tumpukan dulu, atau isi E2E_ADMIN_EMAIL dan E2E_ADMIN_PASSWORD): ${(e as Error).message}`);
  }
  process.env.E2E_ADMIN_EMAIL = email;
  process.env.E2E_ADMIN_PASSWORD = password;
}
