import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import Avatar from "@/components/Avatar";
import Button, { ButtonLink } from "@/components/Button";
import Citation from "@/components/Citation";
import Icon, { type IconName } from "@/components/Icon";
import Input from "@/components/Input";
import Panel from "@/components/Panel";
import Row from "@/components/Row";
import Seg from "@/components/Seg";
import Tag from "@/components/Tag";
import { speakerColor, speakerKeyFor, type SpeakerKey } from "@/lib/speakers";
import { cssFiles, cssOf, countGradients, tokensCss } from "./helpers";

// --- Button ---------------------------------------------------------------------

test("aura variant is the only gradient button", () => {
  const css = cssOf("Button");
  expect(countGradients(css)).toBe(1);
  expect(css).toMatch(/\.aura[^{]*\{[^}]*linear-gradient/);
});

test("button loading is disabled and busy", () => {
  render(<Button variant="primary" loading>Simpan</Button>);
  expect(screen.getByRole("button")).toBeDisabled();
  expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true");
});

test("idle button is enabled and not busy; default type is button so it never submits a form by accident", () => {
  render(<Button>Simpan</Button>);
  const b = screen.getByRole("button", { name: "Simpan" });
  expect(b).toBeEnabled();
  expect(b).not.toHaveAttribute("aria-busy");
  expect(b).toHaveAttribute("type", "button");
});

test("button fires onClick, but not while loading or disabled", async () => {
  const f = vi.fn();
  const { rerender } = render(<Button onClick={f}>Ok</Button>);
  await userEvent.setup().click(screen.getByRole("button"));
  expect(f).toHaveBeenCalledTimes(1);
  rerender(<Button onClick={f} loading>Ok</Button>);
  await userEvent.setup().click(screen.getByRole("button"));
  rerender(<Button onClick={f} disabled>Ok</Button>);
  await userEvent.setup().click(screen.getByRole("button"));
  expect(f).toHaveBeenCalledTimes(1);
});

test.each(["primary", "ghost", "danger", "aura"] as const)("button variant %s and size lg map to classes", (variant) => {
  render(<Button variant={variant} size="lg">x</Button>);
  expect(screen.getByRole("button")).toHaveClass(variant, "lg");
});

test("ButtonLink is a real link with the button look", () => {
  render(<ButtonLink href="/meetings/new" variant="aura" size="lg">Rekam rapat</ButtonLink>);
  const a = screen.getByRole("link", { name: "Rekam rapat" });
  expect(a).toHaveAttribute("href", "/meetings/new");
  expect(a).toHaveClass("aura", "lg");
});

// --- Tag ------------------------------------------------------------------------

test("tag has 20px height token", () => {
  expect(cssOf("Tag")).toMatch(/height:\s*20px/);
  expect(cssOf("Tag")).toMatch(/border-radius:\s*var\(--rounded-tag\)/);
});

test.each(["neutral", "success", "warning", "danger", "pink"] as const)("tag tone %s", (tone) => {
  render(<Tag tone={tone}>Siap</Tag>);
  expect(screen.getByText("Siap")).toHaveClass(tone);
});

// --- Avatar ---------------------------------------------------------------------

test("unknown avatar is dashed and labelled", () => {
  render(<Avatar speaker="s0" initials="?" unknown />);
  expect(screen.getByLabelText("Pembicara belum dikenali")).toHaveClass("unknown");
  expect(cssOf("Avatar")).toMatch(/\.unknown[^{]*\{[^}]*border-style:\s*dashed/);
});

test("known avatar shows initials and is decorative unless given a label", () => {
  const { rerender } = render(<Avatar speaker="s2" initials="DP" />);
  expect(screen.getByText("DP")).toHaveAttribute("aria-hidden", "true");
  rerender(<Avatar speaker="s2" initials="DP" label="Dimas Prasetyo" />);
  expect(screen.getByRole("img", { name: "Dimas Prasetyo" }).style.getPropertyValue("--c")).toBe("var(--speaker-coral)");
});

test("every speaker key maps to a speaker token that exists in tokens.css", () => {
  const expected = { s0: "unknown", s1: "gold", s2: "coral", s3: "teal", s4: "lilac", s5: "sky" } as const;
  for (const [key, name] of Object.entries(expected)) {
    expect(speakerColor(key as SpeakerKey)).toBe(`var(--speaker-${name})`);
    expect(tokensCss()).toContain(`--speaker-${name}:`);
  }
});

test("speakerKeyFor is stable and null maps to s0", () => {
  expect(speakerKeyFor(null)).toBe("s0");
  expect(speakerKeyFor(7)).toBe(speakerKeyFor(7));
});

test("speakerKeyFor never returns the 'unknown' colour for a real person and spreads across five colours", () => {
  const keys = new Set(Array.from({ length: 50 }, (_, i) => speakerKeyFor(i + 1)));
  expect(keys.has("s0")).toBe(false);
  expect(keys.size).toBe(5);
});

// --- Citation -------------------------------------------------------------------

test("citation is keyboard activatable", async () => {
  const f = vi.fn();
  render(<Citation speaker="s2" time="31:42" label="Dimas" onSelect={f} />);
  await userEvent.setup().tab();
  await userEvent.setup().keyboard("{Enter}");
  expect(f).toHaveBeenCalledTimes(1);
});

test("citation name carries speaker and time; time uses tabular numerals", () => {
  render(<Citation speaker="s2" time="31:42" label="Dimas" onSelect={() => {}} />);
  expect(screen.getByRole("button", { name: /31:42 · Dimas/ })).toBeInTheDocument();
  expect(screen.getByText("31:42")).toHaveClass("num");
});

test("a citation with an href is a link, not a button, and keeps its colour and accessible name", () => {
  render(<Citation speaker="s2" time="31:42" label="Dimas" href="/meetings/12?t=1902" />);
  const link = screen.getByRole("link", { name: "31:42 · Dimas" });
  expect(link).toHaveAttribute("href", "/meetings/12?t=1902");
  expect(link.style.getPropertyValue("--c")).toBe("var(--speaker-coral)");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("citation without a label still shows the time", () => {
  render(<Citation speaker="s0" time="00:05" onSelect={() => {}} />);
  expect(screen.getByRole("button", { name: /00:05/ })).toBeInTheDocument();
});

// --- Input ----------------------------------------------------------------------

test("input label is associated and help text describes the field", () => {
  render(<Input label="Judul rapat" help="Contoh: Sinkronisasi mingguan" />);
  const field = screen.getByLabelText("Judul rapat");
  expect(field).toHaveAccessibleDescription("Contoh: Sinkronisasi mingguan");
});

test("input error is announced, marks the field invalid and is part of its description", () => {
  render(<Input label="Email" error="Format email tidak valid." />);
  const field = screen.getByLabelText("Email");
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription("Format email tidak valid.");
  expect(screen.getByRole("alert")).toHaveTextContent("Format email tidak valid.");
});

test("input forwards native props", () => {
  render(<Input label="Kata sandi" type="password" autoComplete="current-password" required />);
  expect(screen.getByLabelText("Kata sandi")).toHaveAttribute("type", "password");
  expect(screen.getByLabelText("Kata sandi")).toBeRequired();
});

// --- Seg ------------------------------------------------------------------------

function SegHarness() {
  const [v, setV] = useState("rekam");
  return (
    <Seg label="Sumber audio" value={v} onChange={setV} options={[{ value: "rekam", label: "Rekam" }, { value: "unggah", label: "Unggah" }]} />
  );
}

test("seg is a radiogroup with one checked option", () => {
  render(<SegHarness />);
  expect(screen.getByRole("radiogroup", { name: "Sumber audio" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Rekam" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Unggah" })).not.toBeChecked();
});

test("seg changes on click and with arrow keys, wrapping around", async () => {
  const user = userEvent.setup();
  render(<SegHarness />);
  await user.click(screen.getByRole("radio", { name: "Unggah" }));
  expect(screen.getByRole("radio", { name: "Unggah" })).toBeChecked();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("radio", { name: "Rekam" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Rekam" })).toHaveFocus();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("radio", { name: "Unggah" })).toBeChecked();
});

test("only the checked seg option is in the tab order", () => {
  render(<SegHarness />);
  expect(screen.getByRole("radio", { name: "Rekam" })).toHaveAttribute("tabindex", "0");
  expect(screen.getByRole("radio", { name: "Unggah" })).toHaveAttribute("tabindex", "-1");
});

// --- Panel dan Row --------------------------------------------------------------

test("panel renders children; line variant is border-only", () => {
  render(<Panel line data-testid="p">isi</Panel>);
  expect(screen.getByTestId("p")).toHaveClass("line");
  expect(cssOf("Panel")).toMatch(/border-radius:\s*var\(--rounded-panel\)/);
  expect(cssOf("Panel")).not.toMatch(/box-shadow/);
});

test("row is a link when given href, a plain block otherwise", () => {
  const { rerender } = render(<Row href="/meetings/3">Sinkronisasi</Row>);
  expect(screen.getByRole("link", { name: "Sinkronisasi" })).toHaveAttribute("href", "/meetings/3");
  rerender(<Row>Statis</Row>);
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

test("row separators stay straight: rounded only on hover", () => {
  const css = cssOf("Row");
  expect(css).toMatch(/\.row\s*\{[^}]*border-radius:\s*0/);
  expect(css).toMatch(/:hover[^{]*\{[^}]*border-radius:\s*var\(--rounded-row\)/);
});

// --- Icon -----------------------------------------------------------------------

test("every icon is a decorative 1.75-stroke svg", () => {
  const names: IconName[] = ["home", "calendar", "check", "chat", "mic", "upload", "sliders", "voice", "play", "pause", "stop", "search", "plus", "copy", "download", "chev", "send", "shield", "clock", "users", "trash", "tick", "alert", "server", "lock", "edit", "logout"];
  for (const name of names) {
    const { container, unmount } = render(<Icon name={name} />);
    const svg = container.querySelector("svg")!;
    expect(svg, name).toHaveAttribute("aria-hidden", "true");
    expect(svg, name).toHaveAttribute("stroke-width", "1.75");
    expect(svg.querySelector("path,rect,circle"), name).not.toBeNull();
    unmount();
  }
});

// --- Disiplin token -------------------------------------------------------------

test("component and page css use tokens only: no raw hex or rgb()/rgba() colours", () => {
  for (const { path, text } of cssFiles()) {
    if (path.endsWith("tokens.css") || path.includes("comi")) continue;
    expect(text, path).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text, path).not.toMatch(/\brgba?\(/);
  }
});
