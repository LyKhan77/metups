import React from "react";
import { render } from "ink";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { App, type ExitState } from "./App.js";
import { runCli } from "./cli.js";
import { detectLang } from "./i18n.js";
import { nodeSpawn } from "./process.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;

const code = await runCli(process.argv.slice(2), {
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  spawn: nodeSpawn,
  repoRoot,
  say: (line) => console.log(line),
  envVars: process.env,
  intlLocale,
  runInteractive: async (opts) => {
    const exit: ExitState = { code: 1 };
    const app = render(<App opts={opts} spawn={nodeSpawn} repoRoot={repoRoot} initialLang={detectLang(process.env, intlLocale)} exit={exit} />);
    await app.waitUntilExit();
    return exit.code;
  },
});
process.exit(code);
