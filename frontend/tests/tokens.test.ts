import { existsSync, readdirSync } from "node:fs";
import { buildTokensCss } from "../scripts/gen-tokens.mjs";
import { allCss, cssFiles, designColors, designFrontmatter, designMd, publicPath, srcFile, tokensCss } from "./helpers";

test("tokens.css matches DESIGN.md colors", () => {
  for (const [k, v] of Object.entries(designColors())) expect(tokensCss()).toContain(`--${k}: ${v}`);
});

test("tokens.css carries radii, spacing and type styles from DESIGN.md", () => {
  const css = tokensCss();
  expect(css).toContain("--rounded-panel: 24px");
  expect(css).toContain("--rounded-pill: 9999px");
  expect(css).toContain("--space-md: 16px");
  expect(css).toMatch(/--type-label: 500 0\.875rem\/20px 'Inter Tight'/);
  expect(css).toContain("--font-serif: 'Instrument Serif'");
});

test("committed tokens.css is exactly what the generator produces (no drift)", () => {
  expect(tokensCss()).toBe(buildTokensCss(designMd()));
});

test("generator fails loudly when DESIGN.md has no colors", () => {
  expect(() => buildTokensCss("# kosong")).toThrow(/frontmatter/i);
});

test("every typography style in DESIGN.md has a token", () => {
  for (const name of Object.keys(designFrontmatter().typography)) expect(tokensCss()).toContain(`--type-${name}:`);
});

test("no pure white text color in app css", () => {
  expect(allCss()).not.toMatch(/(^|[;{\s])color:\s*#fff(fff)?\b/i);
  expect(allCss()).not.toMatch(/(^|[;{\s])color:\s*white\b/i);
});

test("aura gradient is only used by Rekam, aura variants and Comi", () => {
  for (const { path, text } of cssFiles()) {
    if (path.includes("comi")) continue;
    for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/gradient\(/.test(body) && /--aura-/.test(body)) expect(selector, `${path}: ${selector.trim()}`).toMatch(/aura|rekam/i);
    }
  }
});

test("fonts are self-hosted: no CDN urls and every @font-face file exists in public/fonts", () => {
  expect(allCss()).not.toMatch(/googleapis|gstatic|cdn\./i);
  const urls = [...allCss().matchAll(/@font-face[^}]*url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]);
  expect(urls.length).toBeGreaterThanOrEqual(2);
  for (const u of urls) {
    expect(u.startsWith("/fonts/")).toBe(true);
    expect(existsSync(publicPath(u)), u).toBe(true);
  }
  const licenses = readdirSync(publicPath("/fonts")).filter((f) => f.startsWith("LICENSE"));
  expect(licenses.length).toBeGreaterThanOrEqual(2);
});

test("prefers-reduced-motion switches animation and transition off globally", () => {
  const css = srcFile("app/globals.css");
  expect(css).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*animation-duration:\s*\.?0?\.001ms/);
});

test("html is dark and selection/caret use warm ink, not white", () => {
  const css = srcFile("app/globals.css");
  expect(css).toMatch(/color-scheme:\s*dark/);
  expect(css).toMatch(/::selection\s*\{[^}]*var\(--ink-bright\)/);
});

// --- Responsif ---------------------------------------------------------------------

test("single-column layouts use minmax(0, 1fr), or wide content pushes the page past the screen", () => {
  for (const { path, text } of cssFiles()) {
    expect(text, path).not.toMatch(/grid-template-columns:\s*1fr\s*;/);
  }
});

test("the audio lane's bars may shrink and the player gives the lane its own row on narrow screens", () => {
  const css = srcFile("components/AudioPlayer.module.css");
  expect(css).not.toMatch(/\.lane i \{[^}]*min-width:\s*[1-9]/);
  expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*\.lane \{[^}]*grid-column:\s*1 \/ -1/);
});

test("css modules never target the global .num class by bare name (it would silently match nothing)", () => {
  for (const { path, text } of cssFiles()) {
    if (!path.endsWith(".module.css")) continue;
    expect(text.replace(/:global\(\.num\)/g, ""), path).not.toMatch(/\.num\b/);
  }
});
