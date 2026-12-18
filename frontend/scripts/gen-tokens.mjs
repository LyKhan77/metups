// Menghasilkan src/styles/tokens.css dari frontmatter ../DESIGN.md. Jangan mengedit tokens.css dengan tangan.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const need = (obj, path) => {
  const v = path.split(".").reduce((o, k) => o?.[k], obj);
  if (v === undefined) throw new Error(`DESIGN.md: "${path}" tidak ada di frontmatter`);
  return v;
};

export function buildTokensCss(markdown) {
  const m = markdown.match(/^---\n([\s\S]*?)\n---/);
  if (!m) throw new Error("DESIGN.md tidak punya frontmatter YAML");
  const design = parse(m[1]);
  const { colors, typography, rounded, spacing, components } = design;
  if (!colors) throw new Error("DESIGN.md: frontmatter tanpa bagian colors");

  const out = [];
  const group = (title, lines) => out.push(`  /* ${title} */`, ...lines.map((l) => `  ${l};`), "");

  group("Warna (DESIGN.md colors)", Object.entries(colors).map(([k, v]) => `--${k}: ${v}`));
  group("Radius (rounded)", Object.entries(rounded).map(([k, v]) => `--rounded-${k}: ${v}`));
  group("Spasi (spacing)", Object.entries(spacing).map(([k, v]) => `--space-${k}: ${v}`));

  group("Keluarga font", [
    `--font-serif: ${need(typography, "display.fontFamily")}`,
    `--font-sans: ${need(typography, "body.fontFamily")}`,
  ]);
  group(
    "Gaya tipografi: font shorthand + tracking",
    Object.entries(typography).flatMap(([k, t]) => [
      `--type-${k}: ${t.fontWeight} ${t.fontSize}/${t.lineHeight} ${t.fontFamily}`,
      ...(t.letterSpacing ? [`--type-${k}-tracking: ${t.letterSpacing}`] : []),
    ]),
  );

  group("Turunan dari bagian components dan aturan status", [
    `--tag-bg: ${need(components, "tag.backgroundColor")}`,
    `--field-bg: ${need(components, "input.backgroundColor")}`,
    `--field-bg-focus: rgba(255, 255, 255, 0.06)`,
    `--prompt-bg: ${need(components, "prompt-box.backgroundColor")}`,
    `--on-aura: ${need(components, "button-aura.textColor")}`,
    `--row-hover: rgba(255, 255, 255, 0.035)`,
    ...["signal-green", "signal-amber", "signal-red", "aura-pink"].map(
      (c) => `--${c}-wash: color-mix(in srgb, var(--${c}) 15%, transparent)`,
    ),
    `--ease: cubic-bezier(0.16, 1, 0.3, 1)`,
  ]);

  return [
    "/* DIHASILKAN dari DESIGN.md oleh scripts/gen-tokens.mjs. Jangan edit; jalankan `npm run tokens`. */",
    ":root {",
    ...out.slice(0, -1),
    "}",
    "",
  ].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const design = readFileSync(fileURLToPath(new URL("../../DESIGN.md", import.meta.url)), "utf8");
  const target = fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url));
  writeFileSync(target, buildTokensCss(design));
  console.log(`tokens.css ditulis: ${target}`);
}
