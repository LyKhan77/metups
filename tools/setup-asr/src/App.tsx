import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp } from "ink";
import type { Options } from "./args.js";
import { describeHardware, rowNote, tableHeader, tableRow } from "./describe.js";
import { analyze, buildSteps, envPathFor, failedStepLines, failureText, isFailure, nextStepLines, resolveCtx, runSteps, type Ctx, type Step } from "./flow.js";
import { translator, type Key } from "./i18n.js";
import type { Spawn } from "./process.js";
import type { Analysis, Lang, ModelRow } from "./types.js";
import { Confirm, Select, Spinner } from "./ui.js";

export interface ExitState {
  code: number;
}

interface AppProps {
  opts: Options;
  spawn: Spawn;
  repoRoot: string;
  initialLang: Lang;
  exit: ExitState;
}

type Screen =
  | { name: "lang" }
  | { name: "detect" }
  | { name: "select" }
  | { name: "keep" }
  | { name: "build" }
  | { name: "download"; build: boolean }
  | { name: "run" }
  | { name: "end"; ok: boolean; lines: string[] };

export function App({ opts, spawn, repoRoot, initialLang, exit }: AppProps) {
  const { exit: quit, waitUntilRenderFlush } = useApp();
  const [lang, setLang] = useState<Lang>(opts.lang ?? initialLang);
  const [screen, setScreen] = useState<Screen>(opts.lang ? { name: "detect" } : { name: "lang" });
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [row, setRow] = useState<ModelRow | null>(null);
  const [tail, setTail] = useState<string[]>([]);
  const [current, setCurrent] = useState<Step | null>(null);
  const [done, setDone] = useState<Step["id"][]>([]);
  const ctx = useRef<Ctx | null>(null);
  const t = useMemo(() => translator(lang), [lang]);

  const finish = (ok: boolean, lines: string[]) => {
    exit.code = ok ? 0 : 1;
    setScreen({ name: "end", ok, lines });
  };

  useEffect(() => {
    if (screen.name !== "end") return;
    // Bingkai penutup harus sudah tertulis sebelum keluar, kalau tidak terminal kehilangan pesan terakhir.
    void waitUntilRenderFlush().then(() => quit());
  }, [screen.name, quit, waitUntilRenderFlush]);

  useEffect(() => {
    if (screen.name !== "detect") return;
    let cancelled = false;
    (async () => {
      const c = await resolveCtx(spawn, repoRoot);
      if (cancelled) return;
      if (!c) return finish(false, [t("detect.no_python")]);
      ctx.current = c;
      const a = await analyze(c, opts);
      if (cancelled) return;
      if (isFailure(a)) return finish(false, [failureText(t, a)]);
      setAnalysis(a);
      setScreen({ name: "select" });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.name]);

  const run = async (r: ModelRow, a: Analysis, build: boolean, download: boolean) => {
    const c = ctx.current!;
    const steps = buildSteps(a, { modelId: r.id, build, download }, c, envPathFor(c, opts));
    setScreen({ name: "run" });
    const result = await runSteps(steps, spawn, {
      onStart: (s) => {
        setCurrent(s);
        setTail([]);
      },
      onLine: (l) => setTail((old) => [...old.slice(-5), l]),
    });
    setCurrent(null);
    if (!result.ok) return finish(false, failedStepLines(t, result));
    finish(true, [t("done.title"), "", ...nextStepLines(t, a, r)]);
  };

  const askDownload = (r: ModelRow, a: Analysis, build: boolean) => {
    if (opts.download === undefined) setScreen({ name: "download", build });
    else void run(r, a, build, opts.download);
  };

  const afterConfirmedModel = (r: ModelRow, a: Analysis) => {
    const e = r.plan.env;
    if (!opts.write) return finish(true, [t("plain.no_write", { model: e.ASR_MODEL, device: e.ASR_DEVICE, compute: e.ASR_COMPUTE_TYPE })]);
    if (r.plan.build && opts.build === undefined) setScreen({ name: "build" });
    else askDownload(r, a, r.plan.build ? (opts.build ?? false) : false);
  };

  const title = (
    <Box marginBottom={1}>
      <Text bold color="cyan">
        {screen.name === "lang" ? "Bahasa / Language" : t("app.title")}
      </Text>
    </Box>
  );

  if (screen.name === "lang") {
    return (
      <Box flexDirection="column">
        {title}
        <Select
          items={[
            { value: "id" as Lang, label: translator("id")("lang.id") },
            { value: "en" as Lang, label: translator("en")("lang.en") },
          ]}
          initial={initialLang === "en" ? 1 : 0}
          onSubmit={(v) => {
            setLang(v);
            setScreen({ name: "detect" });
          }}
        />
        <Text dimColor>↑↓ · Enter</Text>
      </Box>
    );
  }

  if (screen.name === "detect") {
    return (
      <Box flexDirection="column">
        {title}
        <Spinner label={t("detect.running")} />
      </Box>
    );
  }

  if (screen.name === "end") {
    return (
      <Box flexDirection="column">
        {title}
        {screen.lines.map((l, i) => (
          <Text key={i} color={i === 0 ? (screen.ok ? "green" : "red") : undefined}>
            {l}
          </Text>
        ))}
      </Box>
    );
  }

  const a = analysis!;
  const header = (
    <Box flexDirection="column" marginBottom={1}>
      {describeHardware(t, a).map((l, i) => (
        <Text key={i} dimColor={i > 1} color={i > 1 ? "yellow" : undefined}>
          {l}
        </Text>
      ))}
    </Box>
  );

  if (screen.name === "select") {
    const rec = a.models.findIndex((m) => m.recommended);
    const items = a.models.map((m) => {
      return {
        value: m,
        label: (
          <Text>
            {m.recommended ? "★ " : "  "}
            {tableRow(t, a, m)}
            <Text color={m.fits ? "green" : "red"}>{m.fits ? "✓" : "✗"}</Text>
          </Text>
        ),
      };
    });
    return (
      <Box flexDirection="column">
        {title}
        {header}
        <Text dimColor>{`    ${tableHeader(t, a)}`}</Text>
        {a.recommended_id === null ? <Text color="red">{t("select.none")}</Text> : null}
        <Select
          items={items}
          initial={Math.max(0, rec)}
          onSubmit={(m) => {
            setRow(m);
            if (!m.fits) setScreen({ name: "keep" });
            else afterConfirmedModel(m, a);
          }}
          onQuit={() => finish(false, [t("quit.cancelled")])}
          detail={(m) => (
            <Box flexDirection="column">
              <Text color={m.fits ? "green" : "red"}>{rowNote(t, m, a)}</Text>
              <Text dimColor>{m.host_cached ? t("select.cached") : t("select.download", { id: m.id, size: m.download_mb })}</Text>
            </Box>
          )}
        />
        {a.models.some((m) => m.wer_estimated) ? <Text dimColor>{t("wer.estimated")}</Text> : null}
        <Text dimColor>{t("select.hint")}</Text>
      </Box>
    );
  }

  const r = row!;
  if (screen.name === "keep") {
    return (
      <Box flexDirection="column">
        {title}
        <Text color="red">{t("warn.not_fit")}</Text>
        <Text color="red">{rowNote(t, r, a)}</Text>
        <Confirm question={t("confirm.keep")} defaultYes={false} onAnswer={(yes) => (yes ? afterConfirmedModel(r, a) : setScreen({ name: "select" }))} />
      </Box>
    );
  }
  if (screen.name === "build") {
    return (
      <Box flexDirection="column">
        {title}
        <Confirm question={t("confirm.build")} defaultYes onAnswer={(yes) => askDownload(r, a, yes)} />
      </Box>
    );
  }
  if (screen.name === "download") {
    const build = screen.build;
    return (
      <Box flexDirection="column">
        {title}
        <Confirm question={r.host_cached && a.docker ? t("confirm.seed", { id: r.id }) : t("confirm.download", { id: r.id, size: r.download_mb })} defaultYes onAnswer={(yes) => void run(r, a, build, yes)} />
      </Box>
    );
  }

  // run
  return (
    <Box flexDirection="column">
      {title}
      {done.map((id) => (
        <Text key={id} color="green">{`✓ ${t(`step.${id}` as Key)}`}</Text>
      ))}
      {current ? <Spinner label={t(`step.${current.id}` as Key)} /> : null}
      {current ? <Text dimColor>{`> ${current.argv.join(" ")}`}</Text> : null}
      {tail.map((l, i) => (
        <Text key={i} dimColor wrap="truncate-end">{`  ${l}`}</Text>
      ))}
    </Box>
  );
}
