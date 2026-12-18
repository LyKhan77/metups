import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Sidebar from "@/components/Sidebar";

const member = { name: "Dimas Prasetyo", role: "member" as const };
const admin = { name: "Rani Wulandari", role: "admin" as const };
const noop = () => {};

test("main navigation lists Beranda, Rapat and Tanya Comi", () => {
  render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  const nav = screen.getByRole("navigation", { name: "Utama" });
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Beranda", "Rapat", "Tanya Comi"]);
});

test("Rekam rapat opens the new-meeting page and Tanya Comi opens the assistant", () => {
  render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Rekam rapat" })).toHaveAttribute("href", "/meetings/new");
  expect(screen.getByRole("link", { name: "Tanya Comi" })).toHaveAttribute("href", "/assistant");
});

test("Tanya Comi is the current page on /assistant", () => {
  render(<Sidebar user={member} pathname="/assistant" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Tanya Comi" })).toHaveAttribute("aria-current", "page");
});

test("current page is marked with aria-current", () => {
  render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Beranda" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Rapat" })).not.toHaveAttribute("aria-current");
});

test("Pengaturan is only shown to admins", () => {
  const { rerender } = render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.queryByText("Pengaturan")).not.toBeInTheDocument();
  rerender(<Sidebar user={admin} pathname="/" onLogout={noop} />);
  expect(screen.getByText("Pengaturan")).toBeInTheDocument();
});

test("Pengaturan is a working link to /admin for admins", () => {
  render(<Sidebar user={admin} pathname="/admin" onLogout={noop} />);
  const link = screen.getByRole("link", { name: "Pengaturan" });
  expect(link).toHaveAttribute("href", "/admin");
  expect(link).toHaveAttribute("aria-current", "page");
});

test("shows the user's name, role label and initials", () => {
  render(<Sidebar user={admin} pathname="/" onLogout={noop} />);
  expect(screen.getByText("Rani Wulandari")).toBeInTheDocument();
  expect(screen.getByText("Admin")).toBeInTheDocument();
  expect(screen.getByText("RW")).toBeInTheDocument();
});

test("member role is labelled Anggota", () => {
  render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.getByText("Anggota")).toBeInTheDocument();
});

test("Keluar calls onLogout", async () => {
  const onLogout = vi.fn();
  render(<Sidebar user={member} pathname="/" onLogout={onLogout} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Keluar" }));
  expect(onLogout).toHaveBeenCalledOnce();
});

test("icons are decorative", () => {
  const { container } = render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  const svgs = container.querySelectorAll("svg");
  expect(svgs.length).toBeGreaterThan(3);
  svgs.forEach((s) => expect(s).toHaveAttribute("aria-hidden", "true"));
});

test("Suara saya links to /voice and is current there", () => {
  const { rerender } = render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Suara saya" })).toHaveAttribute("href", "/voice");
  expect(screen.getByRole("link", { name: "Suara saya" })).not.toHaveAttribute("aria-current");
  rerender(<Sidebar user={member} pathname="/voice" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Suara saya" })).toHaveAttribute("aria-current", "page");
});

test("Rapat links to the meetings list, no longer to a section of Beranda", () => {
  render(<Sidebar user={member} pathname="/" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Rapat" })).toHaveAttribute("href", "/meetings");
});

test.each([["/meetings"], ["/meetings/12"], ["/meetings/12/anything"]])("Rapat is the current page on %s, and Beranda is not", (pathname) => {
  render(<Sidebar user={member} pathname={pathname} onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Rapat" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Beranda" })).not.toHaveAttribute("aria-current");
});

test("on the new-meeting page the Rekam rapat button is current, not Rapat", () => {
  render(<Sidebar user={member} pathname="/meetings/new" onLogout={noop} />);
  expect(screen.getByRole("link", { name: "Rekam rapat" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Rapat" })).not.toHaveAttribute("aria-current");
});
