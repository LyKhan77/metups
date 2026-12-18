import { render, screen } from "@testing-library/react";
import LoginContent from "@/app/login/LoginContent";
import LogoMark from "@/components/LogoMark";
import Sidebar from "@/components/Sidebar";
import { srcFile } from "./helpers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/login" }));

test("the mark is decorative by default, so a screen reader only hears the name next to it", () => {
  const { container } = render(<LogoMark />);
  const svg = container.querySelector("svg")!;
  expect(svg).toHaveAttribute("aria-hidden", "true");
  expect(svg).toHaveAttribute("focusable", "false");
  expect(screen.queryByRole("img")).toBeNull();
});

test("the mark can stand alone with a label", () => {
  render(<LogoMark label="Metups" />);
  expect(screen.getByRole("img", { name: "Metups" })).toBeInTheDocument();
});

test("the size is a prop and the shape is the ring with a notch and one aura dot", () => {
  const { container } = render(<LogoMark size={40} />);
  const svg = container.querySelector("svg")!;
  expect(svg).toHaveAttribute("width", "40");
  expect(svg).toHaveAttribute("height", "40");
  const ring = container.querySelector("circle[r='20']")!;
  expect(ring).toHaveAttribute("stroke", "currentColor");
  expect(ring.getAttribute("mask")).toMatch(/^url\(#/);
  expect(container.querySelector("circle[r='5.5']")).toHaveAttribute("fill", "var(--aura-pink)");
});

test("each instance has its own mask id, so two marks on a page cannot cut each other", () => {
  const { container } = render(
    <>
      <LogoMark />
      <LogoMark />
    </>,
  );
  const masks = [...container.querySelectorAll("mask")].map((m) => m.id);
  expect(masks).toHaveLength(2);
  expect(new Set(masks).size).toBe(2);
  for (const m of container.querySelectorAll("circle[r='20']")) {
    const id = /url\(#(.+)\)/.exec(m.getAttribute("mask")!)![1];
    expect(masks).toContain(id);
    expect(id).not.toMatch(/:/);
  }
});

test("the sidebar brand uses the mark instead of the old pink dot", () => {
  const { container } = render(<Sidebar user={{ name: "Dimas", role: "member" }} pathname="/" onLogout={() => {}} />);
  const brand = screen.getByText("metups").parentElement!;
  expect(brand.querySelector("svg")).not.toBeNull();
  expect(container.querySelector("i")).toBeNull();
});

test("the sign-in page shows the mark next to the name", () => {
  render(<LoginContent />);
  const brand = screen.getByText("metups");
  expect(brand.querySelector("svg") ?? brand.parentElement!.querySelector("svg")).not.toBeNull();
});

test("the favicon is the same mark on the dark canvas", () => {
  const icon = srcFile("app/icon.svg");
  expect(icon).toContain('fill="#101012"');
  expect(icon).toContain('stroke="#efe9dc"');
  expect(icon).toContain('fill="#ff4f8b"');
  expect(icon).toContain("<mask");
});
