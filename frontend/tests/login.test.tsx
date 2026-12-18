import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginForm from "@/app/login/LoginForm";
import { apiFetch, setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/login" }));

beforeEach(() => {
  push.mockReset();
  setCsrfToken(null);
  window.history.pushState({}, "", "/login");
});

async function fillAndSubmit(email = "rani@example.test", password = "kata-sandi-aman-123") {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Kata sandi"), password);
  await user.click(screen.getByRole("button", { name: "Masuk" }));
}

const profile = { id: 1, email: "rani@example.test", name: "Rani", role: "admin", csrf_token: "tok-login" };

test("fields are labelled with the right autocomplete hints", () => {
  render(<LoginForm />);
  expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "username");
  expect(screen.getByLabelText("Kata sandi")).toHaveAttribute("type", "password");
  expect(screen.getByLabelText("Kata sandi")).toHaveAttribute("autocomplete", "current-password");
});

test("successful login posts credentials and goes home", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(profile));
  render(<LoginForm />);
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  expect(spy.mock.calls[0][0]).toBe("/api/auth/login");
  expect(JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string)).toEqual({
    email: "rani@example.test",
    password: "kata-sandi-aman-123",
  });
});

test("login returns to the saved page and forgets it", async () => {
  sessionStorage.setItem("returnTo", "/meetings/3");
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(profile));
  render(<LoginForm />);
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/meetings/3"));
  expect(sessionStorage.getItem("returnTo")).toBeNull();
});

test.each(["//evil.example/x", "https://evil.example", "javascript:alert(1)", "meetings/3"])(
  "a saved returnTo that is not an in-app path (%s) is ignored",
  async (bad) => {
    sessionStorage.setItem("returnTo", bad);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(profile));
    render(<LoginForm />);
    await fillAndSubmit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  },
);

test("the csrf token from login is used by the next write", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(profile)).mockResolvedValueOnce(jsonResponse({}));
  render(<LoginForm />);
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalled());
  await apiFetch("/x", { method: "POST" });
  expect(new Headers((spy.mock.calls[1][1] as RequestInit).headers).get("X-CSRF-Token")).toBe("tok-login");
});

test("wrong credentials show the server message, keep the email and clear the password", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "Email atau kata sandi salah." }, 401));
  render(<LoginForm />);
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Email atau kata sandi salah.");
  expect(screen.getByLabelText("Email")).toHaveValue("rani@example.test");
  expect(screen.getByLabelText("Kata sandi")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Masuk" })).toBeEnabled();
  expect(push).not.toHaveBeenCalled();
});

test("rate limit (429) message is shown as is", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi." }, 429));
  render(<LoginForm />);
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Terlalu banyak percobaan masuk");
});

test("server unreachable shows a recoverable message", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
  render(<LoginForm />);
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Periksa koneksi");
});

test("button is busy and disabled while the request is pending", async () => {
  let release!: (r: Response) => void;
  vi.spyOn(globalThis, "fetch").mockReturnValueOnce(new Promise((res) => (release = res)));
  render(<LoginForm />);
  await fillAndSubmit();
  const btn = screen.getByRole("button", { name: "Masuk" });
  expect(btn).toBeDisabled();
  expect(btn).toHaveAttribute("aria-busy", "true");
  release(jsonResponse(profile));
  await waitFor(() => expect(push).toHaveBeenCalled());
});

test("empty fields are not submitted", async () => {
  const spy = vi.spyOn(globalThis, "fetch");
  render(<LoginForm />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Masuk" }));
  expect(spy).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Email")).toBeInvalid();
});

// --- S15.2: bahasa antarmuka ---

import { I18nProvider } from "@/i18n/provider";

const clearLocaleCookie = () => {
  document.cookie = "metups_locale=; path=/; max-age=0";
};

test("with no earlier choice in this browser, the account's language is adopted", async () => {
  clearLocaleCookie();
  document.documentElement.lang = "id";
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ ...profile, locale: "en" }));
  render(
    <I18nProvider initialLocale="id">
      <LoginForm />
    </I18nProvider>,
  );
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  expect(document.documentElement.lang).toBe("en");
  expect(spy).toHaveBeenCalledTimes(1); // tak ada PATCH: akun sudah berbahasa itu
  clearLocaleCookie();
});

test("a language picked in this browser before signing in is saved on the account", async () => {
  document.cookie = "metups_locale=en; path=/";
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse({ ...profile, locale: "id" }))
    .mockResolvedValueOnce(jsonResponse({ ...profile, locale: "en" }));
  render(
    <I18nProvider initialLocale="id">
      <LoginForm />
    </I18nProvider>,
  );
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  const [url, init] = spy.mock.calls[1] as [string, RequestInit];
  expect(url).toBe("/api/me");
  expect(init.method).toBe("PATCH");
  expect(JSON.parse(init.body as string)).toEqual({ locale: "en" });
  expect(document.cookie).toContain("metups_locale=en"); // pilihan peramban tidak ditimpa bahasa akun
  clearLocaleCookie();
});

test("failing to save the language never blocks signing in", async () => {
  document.cookie = "metups_locale=en; path=/";
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse({ ...profile, locale: "id" }))
    .mockResolvedValueOnce(jsonResponse({ detail: "x" }, 500));
  render(
    <I18nProvider initialLocale="id">
      <LoginForm />
    </I18nProvider>,
  );
  await fillAndSubmit();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
  clearLocaleCookie();
});
