import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import { I18nProvider, useLocale, useT } from "@/i18n/provider";
import { setCsrfToken } from "@/lib/api";
import { MeContext, type Me } from "@/lib/me";
import { jsonResponse } from "./helpers";

const me: Me = { id: 1, email: "rani@example.test", name: "Rani", role: "admin", locale: "id", csrf_token: "tok" };

function Probe() {
  const t = useT();
  const { locale } = useLocale();
  return <p data-testid="probe">{`${locale}: ${t("locale.label")}`}</p>;
}

const clearCookie = () => {
  document.cookie = "metups_locale=; path=/; max-age=0";
};
beforeEach(() => {
  clearCookie();
  setCsrfToken("tok");
  document.documentElement.lang = "id";
});
afterEach(clearCookie);

test("without a provider the text is Indonesian, so existing screens keep working", () => {
  render(<Probe />);
  expect(screen.getByTestId("probe")).toHaveTextContent("id: Bahasa antarmuka");
});

test("a provider starts in the language it is given", () => {
  render(
    <I18nProvider initialLocale="en">
      <Probe />
    </I18nProvider>,
  );
  expect(screen.getByTestId("probe")).toHaveTextContent("en: Interface language");
});

test("choosing English changes the text, the cookie and <html lang> at once", async () => {
  render(
    <I18nProvider initialLocale="id">
      <Probe />
      <LocaleSwitcher />
    </I18nProvider>,
  );
  const group = screen.getByRole("group", { name: "Bahasa antarmuka" });
  expect(group).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Indonesia" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "false");

  await userEvent.setup().click(screen.getByRole("button", { name: "English" }));

  expect(screen.getByTestId("probe")).toHaveTextContent("en: Interface language");
  expect(screen.getByRole("group", { name: "Interface language" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  expect(document.cookie).toContain("metups_locale=en");
  expect(document.documentElement.lang).toBe("en");
});

test("the language names are never translated: each is written in its own language", async () => {
  render(
    <I18nProvider initialLocale="en">
      <LocaleSwitcher />
    </I18nProvider>,
  );
  expect(screen.getByRole("button", { name: "Indonesia" })).toHaveAttribute("lang", "id");
  expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("lang", "en");
});

test("signed in: the choice is saved on the account with the CSRF token", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ ...me, locale: "en" }));
  render(
    <I18nProvider initialLocale="id">
      <MeContext.Provider value={me}>
        <LocaleSwitcher />
      </MeContext.Provider>
    </I18nProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "English" }));
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  const [url, init] = spy.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/api/me");
  expect(init.method).toBe("PATCH");
  expect(JSON.parse(init.body as string)).toEqual({ locale: "en" });
  expect((init.headers as Headers).get("X-CSRF-Token")).toBe("tok");
});

test("signed out (login page): nothing is sent to the server", async () => {
  const spy = vi.spyOn(globalThis, "fetch");
  render(
    <I18nProvider initialLocale="id">
      <LocaleSwitcher />
    </I18nProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "English" }));
  expect(spy).not.toHaveBeenCalled();
  expect(document.cookie).toContain("metups_locale=en");
});

test("clicking the language already in use does nothing", async () => {
  const spy = vi.spyOn(globalThis, "fetch");
  render(
    <I18nProvider initialLocale="id">
      <MeContext.Provider value={me}>
        <LocaleSwitcher />
      </MeContext.Provider>
    </I18nProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Indonesia" }));
  expect(spy).not.toHaveBeenCalled();
  expect(document.cookie).not.toContain("metups_locale");
});

test("when saving to the account fails the choice still applies in this browser", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ detail: "x" }, 500));
  render(
    <I18nProvider initialLocale="id">
      <MeContext.Provider value={me}>
        <Probe />
        <LocaleSwitcher />
      </MeContext.Provider>
    </I18nProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "English" }));
  await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("en:"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
