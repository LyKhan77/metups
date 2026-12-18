import { parseArgs, type Options } from "./args.js";
import { resolveCtx, runPlain } from "./flow.js";
import { detectLang, translator } from "./i18n.js";
import type { Spawn } from "./process.js";

export interface CliEnv {
  /** stdin dan stdout keduanya terminal (TTY): hanya itu yang boleh memakai TUI. */
  interactive: boolean;
  spawn: Spawn;
  repoRoot: string;
  say: (line: string) => void;
  envVars: Record<string, string | undefined>;
  intlLocale: string;
  runInteractive: (opts: Options) => Promise<number>;
}

/** Kode keluar: 0 selesai, 1 gagal atau dibatalkan, 2 pemakaian salah. */
export async function runCli(argv: string[], env: CliEnv): Promise<number> {
  const guess = detectLang(env.envVars, env.intlLocale);
  const parsed = parseArgs(argv);
  if ("error" in parsed) {
    env.say(translator(guess)("err.bad_args", { detail: parsed.detail }));
    return 2;
  }
  const t = translator(parsed.lang ?? guess);
  if (parsed.help) {
    env.say(t("help.text"));
    return 0;
  }
  if (!parsed.yes) {
    if (!env.interactive) {
      env.say(t("err.no_tty"));
      return 2;
    }
    return env.runInteractive(parsed);
  }
  const ctx = await resolveCtx(env.spawn, env.repoRoot);
  if (!ctx) {
    env.say(t("detect.no_python"));
    return 1;
  }
  return runPlain({ ...parsed, lang: parsed.lang ?? guess }, ctx, env.say);
}
