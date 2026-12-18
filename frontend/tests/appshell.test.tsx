import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AppShell from "@/components/AppShell";
import * as navigation from "@/lib/navigation";
import { setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));

const me = { id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin", csrf_token: "tok" };

beforeEach(() => {
  setCsrfToken(null);
  vi.spyOn(navigation, "goto").mockImplementation(() => {});
});

test("renders the sidebar and page once /me answers; nothing private while loading", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(me));
  render(<AppShell><p>isi halaman</p></AppShell>);
  expect(screen.queryByText("isi halaman")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Memuat");
  expect(await screen.findByText("isi halaman")).toBeInTheDocument();
  expect(screen.getByText("Rani Wulandari")).toBeInTheDocument();
});

test("an expired session sends the user to login and never shows the page", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "Silakan masuk terlebih dahulu." }, 401));
  render(<AppShell><p>isi halaman</p></AppShell>);
  await waitFor(() => expect(navigation.goto).toHaveBeenCalledWith("/login"));
  expect(screen.queryByText("isi halaman")).not.toBeInTheDocument();
});

test("a server error shows a retryable message instead of a blank screen", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "x" }, 500)).mockResolvedValueOnce(jsonResponse(me));
  render(<AppShell><p>isi halaman</p></AppShell>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Coba lagi");
  await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByText("isi halaman")).toBeInTheDocument();
});

test("Keluar logs out on the server then goes to login", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse(me))
    .mockResolvedValueOnce(jsonResponse(null, 204));
  render(<AppShell><p>isi</p></AppShell>);
  await userEvent.setup().click(await screen.findByRole("button", { name: "Keluar" }));
  await waitFor(() => expect(navigation.goto).toHaveBeenCalledWith("/login"));
  expect(spy.mock.calls[1][0]).toBe("/api/auth/logout");
  expect((spy.mock.calls[1][1] as RequestInit).method).toBe("POST");
});

test("a failed logout keeps the user on the page and says so", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse(me))
    .mockResolvedValueOnce(jsonResponse({ detail: "x" }, 500));
  render(<AppShell><p>isi</p></AppShell>);
  await userEvent.setup().click(await screen.findByRole("button", { name: "Keluar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Gagal keluar");
  expect(navigation.goto).not.toHaveBeenCalled();
});

// --- S15.2: bahasa antarmuka mengikuti akun ---

import { I18nProvider } from "@/i18n/provider";

test("the account's language wins once /me answers: <html lang> and cookie follow it", async () => {
  document.cookie = "metups_locale=; path=/; max-age=0";
  document.documentElement.lang = "id";
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ ...me, locale: "en" }));
  render(
    <I18nProvider initialLocale="id">
      <AppShell><p>isi halaman</p></AppShell>
    </I18nProvider>,
  );
  await screen.findByText("isi halaman");
  await waitFor(() => expect(document.documentElement.lang).toBe("en"));
  expect(document.cookie).toContain("metups_locale=en");
});

test("an account already in the browser's language changes nothing", async () => {
  document.cookie = "metups_locale=; path=/; max-age=0";
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ ...me, locale: "id" }));
  render(
    <I18nProvider initialLocale="id">
      <AppShell><p>isi halaman</p></AppShell>
    </I18nProvider>,
  );
  await screen.findByText("isi halaman");
  expect(document.cookie).not.toContain("metups_locale");
});

test("choosing a language in the sidebar sticks: the account's older value does not pull it back", async () => {
  document.cookie = "metups_locale=; path=/; max-age=0";
  document.documentElement.lang = "id";
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse({ ...me, locale: "id" })) // GET /me
    .mockResolvedValue(jsonResponse({ ...me, locale: "en" })); // PATCH /me
  render(
    <I18nProvider initialLocale="id">
      <AppShell><p>isi halaman</p></AppShell>
    </I18nProvider>,
  );
  await screen.findByText("isi halaman");
  await userEvent.setup().click(screen.getByRole("button", { name: "English" }));
  await waitFor(() => expect(spy.mock.calls.some(([url, init]) => url === "/api/me" && (init as RequestInit).method === "PATCH")).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 50)); // beri kesempatan efek lama menarik kembali ke bahasa akun
  expect(document.documentElement.lang).toBe("en");
  expect(document.cookie).toContain("metups_locale=en");
  expect(screen.getByRole("link", { name: "Meetings" })).toBeInTheDocument();
});
