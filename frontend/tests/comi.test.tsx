import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import Comi from "@/components/comi/Comi";
import { translate } from "@/i18n/core";
import { COMI_LABEL_KEYS, stateForSseEvent, type ComiState } from "@/lib/comiState";
import { cssOf } from "./helpers";

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: () => false,
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrap = (container: HTMLElement) => container.firstElementChild as HTMLElement;
const amp = (container: HTMLElement) => wrap(container).style.getPropertyValue("--amp");

// --- tampilan dan label --------------------------------------------------------------------------

test("renders state and dynamic aria-label", () => {
  render(<Comi state="thinking" size={116} />);
  expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Comi sedang mencari di data rapat");
});

test.each<[ComiState, string]>([
  ["idle", "Comi, asisten rapat, siap membantu"],
  ["listening", "Comi sedang mendengarkan"],
  ["thinking", "Comi sedang mencari di data rapat"],
  ["speaking", "Comi sedang menjawab"],
  ["notfound", "Comi tidak menemukan datanya"],
])("%s has its own screen-reader label", (state, label) => {
  render(<Comi state={state} size={68} />);
  expect(screen.getByRole("img", { name: label })).toBeInTheDocument();
  expect(translate("id", COMI_LABEL_KEYS[state])).toBe(label);
});

test("the wrapper carries the state for the stylesheet and the size as a custom property", () => {
  const { container } = render(<Comi state="listening" size={170} />);
  expect(wrap(container)).toHaveAttribute("data-state", "listening");
  expect(wrap(container).style.getPropertyValue("--ps")).toBe("170px");
});

test("the label follows the state when it changes", () => {
  const { rerender } = render(<Comi state="idle" size={40} />);
  rerender(<Comi state="notfound" size={40} />);
  expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Comi tidak menemukan datanya");
});

test("there is exactly one image role per instance", () => {
  render(<Comi state="idle" size={40} />);
  expect(screen.getAllByRole("img")).toHaveLength(1);
});

test("two instances have distinct gradient ids", () => {
  render(
    <>
      <Comi state="idle" size={40} />
      <Comi state="idle" size={40} />
    </>,
  );
  const ids = [...document.querySelectorAll("linearGradient,radialGradient,filter")].map((n) => n.id);
  expect(ids.length).toBeGreaterThan(8);
  expect(new Set(ids).size).toBe(ids.length);
});

test("every url(#id) reference points at an id defined in the same instance", () => {
  const { container } = render(<Comi state="idle" size={116} />);
  const defined = new Set([...container.querySelectorAll("[id]")].map((n) => n.id));
  const refs = [...container.querySelectorAll("*")].flatMap((n) => ["fill", "stroke", "filter"].map((a) => n.getAttribute(a)).filter((v): v is string => !!v?.startsWith("url(")));
  expect(refs.length).toBeGreaterThan(10);
  for (const ref of refs) expect(defined, ref).toContain(ref.slice(5, -1));
});

test("ids stay valid in url() references (no colons or guillemets from useId)", () => {
  const { container } = render(<Comi state="idle" size={40} />);
  for (const n of container.querySelectorAll("[id]")) expect(n.id).toMatch(/^[A-Za-z0-9_-]+$/);
});

// --- peta peristiwa SSE ----------------------------------------------------------------------------

test.each<[string, ComiState, ComiState]>([
  ["thinking", "idle", "thinking"],
  ["tool", "thinking", "thinking"],
  ["delta", "thinking", "speaking"],
  ["citations", "speaking", "speaking"],
  ["notfound", "thinking", "notfound"],
  ["done", "speaking", "idle"],
  ["done", "notfound", "idle"],
  ["error", "thinking", "idle"],
])("sse %s from %s goes to %s", (event, current, next) => {
  expect(stateForSseEvent(event, current)).toBe(next);
});

test("an event Comi does not know leaves her state alone", () => {
  expect(stateForSseEvent("ping", "speaking")).toBe("speaking");
  expect(stateForSseEvent("", "listening")).toBe("listening");
});

// --- amplitudo inti ----------------------------------------------------------------------------------

describe("core amplitude", () => {
  test("reduced motion: no amplitude timer while speaking", () => {
    mockReducedMotion(true);
    vi.useFakeTimers();
    const { container } = render(<Comi state="speaking" size={116} />);
    expect(vi.getTimerCount()).toBe(0);
    act(() => vi.advanceTimersByTime(1000));
    expect(amp(container)).toBe("1");
  });

  test("without reduced motion a speaking Comi pulses within a small range", () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    const { container } = render(<Comi state="speaking" size={116} />);
    expect(vi.getTimerCount()).toBe(1);
    const seen = new Set<number>();
    for (let i = 0; i < 20; i++) {
      act(() => vi.advanceTimersByTime(140));
      seen.add(Number(amp(container)));
    }
    expect(seen.size).toBeGreaterThan(1);
    for (const v of seen) {
      expect(v).toBeGreaterThanOrEqual(0.95);
      expect(v).toBeLessThanOrEqual(1.09);
    }
  });

  test("a given amplitude replaces the random pulse and is clamped", () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    const { container, rerender } = render(<Comi state="speaking" size={116} amplitude={1.05} />);
    expect(vi.getTimerCount()).toBe(0);
    expect(amp(container)).toBe("1.05");
    rerender(<Comi state="speaking" size={116} amplitude={9} />);
    expect(Number(amp(container))).toBeLessThanOrEqual(1.3);
    rerender(<Comi state="speaking" size={116} amplitude={-3} />);
    expect(Number(amp(container))).toBeGreaterThanOrEqual(0.8);
  });

  test("leaving the speaking state stops the timer and resets the core", () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    const { container, rerender } = render(<Comi state="speaking" size={116} />);
    act(() => vi.advanceTimersByTime(300));
    rerender(<Comi state="idle" size={116} />);
    expect(vi.getTimerCount()).toBe(0);
    expect(amp(container)).toBe("1");
  });

  test("unmounting clears the timer", () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    const { unmount } = render(<Comi state="speaking" size={116} />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  test("other states never run a timer", () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    for (const state of ["idle", "listening", "thinking", "notfound"] as const) {
      const { unmount } = render(<Comi state={state} size={68} />);
      expect(vi.getTimerCount(), state).toBe(0);
      unmount();
    }
  });

  test("it renders where matchMedia does not exist", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(() => render(<Comi state="speaking" size={40} />)).not.toThrow();
  });
});

// --- CSS -------------------------------------------------------------------------------------------------

test("css disables animation under reduced motion", () => {
  expect(cssOf("comi/comi")).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*animation:\s*none/);
});

test("persona css keeps transform fix for attribute transforms", () => {
  expect(cssOf("comi/comi")).toMatch(/\[transform\][\s\S]*transform-origin:\s*0 0/);
});

test("every state of the design has its own stylesheet rules", () => {
  const css = cssOf("comi/comi");
  for (const state of ["listening", "thinking", "speaking", "notfound"]) expect(css).toContain(`data-state=${state}`);
});
