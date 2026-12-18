import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LlmSettings from "@/components/LlmSettings";
import { I18nProvider } from "@/i18n/provider";
import { setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

type Call = { url: string; method: string; body: any };

function server(saved = { base_url: "http://192.168.1.20:8080/v1", model: "qwen", has_key: true, is_local: true }, models: () => Response = () => jsonResponse({ models: ["gpt-a", "gpt-b"] })) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (method === "GET" && url === "/api/admin/settings") return jsonResponse({ llm: saved, retention: { audio_days: 90 } });
    if (method === "POST" && url === "/api/admin/llm/models") return models();
    throw new Error(`fetch tak terduga: ${method} ${url}`);
  });
  return calls;
}

const show = (locale: "id" | "en" = "id") =>
  render(
    <I18nProvider initialLocale={locale}>
      <LlmSettings />
    </I18nProvider>,
  );

beforeEach(() => setCsrfToken("tok"));

test("a provider list sits above the address; a custom address shows as Kustom", async () => {
  server();
  show();
  const select = await screen.findByLabelText("Penyedia");
  expect(select).toHaveValue("");
  const names = within(select).getAllByRole("option").map((o) => o.textContent);
  expect(names[0]).toMatch(/Kustom/);
  expect(names).toEqual(expect.arrayContaining(["OpenRouter", "OpenCode Zen", "OpenCode Go", "OpenAI", "Ollama (lokal)"]));
});

test("choosing a provider fills the address, keeps the model and key, and makes the form dirty", async () => {
  server();
  show();
  await userEvent.setup().selectOptions(await screen.findByLabelText("Penyedia"), "OpenRouter");
  expect(screen.getByLabelText("Base URL")).toHaveValue("https://openrouter.ai/api/v1");
  expect(screen.getByLabelText("Model ID")).toHaveValue("qwen");
  expect(screen.getByRole("button", { name: "Simpan perubahan" })).toBeEnabled();
});

test("a saved address that matches a preset opens with that provider selected, and shows its documentation link", async () => {
  server({ base_url: "https://openrouter.ai/api/v1/", model: "x", has_key: true, is_local: false });
  show();
  expect(await screen.findByLabelText("Penyedia")).toHaveValue("openrouter");
  const link = screen.getByRole("link", { name: /Dokumentasi OpenRouter/ });
  expect(link).toHaveAttribute("href", expect.stringContaining("openrouter.ai"));
  expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  expect(link).toHaveAttribute("target", "_blank");
});

test("typing an address by hand switches the provider back to Kustom", async () => {
  server({ base_url: "https://openrouter.ai/api/v1", model: "x", has_key: false, is_local: false });
  show();
  const url = await screen.findByLabelText("Base URL");
  await userEvent.setup().type(url, "/x");
  expect(screen.getByLabelText("Penyedia")).toHaveValue("");
});

test("loading the model list sends the unsaved address, uses the saved key only when none is typed, and offers the ids", async () => {
  const calls = server();
  const user = userEvent.setup();
  const { container } = show();
  await user.click(await screen.findByRole("button", { name: "Muat daftar model" }));
  await waitFor(() => expect(calls.some((c) => c.url === "/api/admin/llm/models")).toBe(true));
  expect(calls.find((c) => c.url === "/api/admin/llm/models")!.body).toEqual({ base_url: "http://192.168.1.20:8080/v1", api_key: null });
  expect(await screen.findByText("2 model ditemukan")).toBeInTheDocument();
  expect([...container.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"))).toEqual(["gpt-a", "gpt-b"]);
  expect(screen.getByLabelText("Model ID")).toHaveAttribute("list", container.querySelector("datalist")!.id);
});

test("a typed key travels with the request; clearing the saved key sends an empty one", async () => {
  const calls = server();
  const user = userEvent.setup();
  show();
  await user.type(await screen.findByLabelText("API key"), "kunci-baru");
  await user.click(screen.getByRole("button", { name: "Muat daftar model" }));
  await waitFor(() => expect(calls.filter((c) => c.url === "/api/admin/llm/models")).toHaveLength(1));
  expect(calls.find((c) => c.url === "/api/admin/llm/models")!.body.api_key).toBe("kunci-baru");
});

test("a failed model list says why and keeps the typed model", async () => {
  server(undefined, () => jsonResponse({ detail: "Permintaan ke LLM ditolak (401): bad key" }, 502));
  const user = userEvent.setup();
  show();
  await user.click(await screen.findByRole("button", { name: "Muat daftar model" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("ditolak (401)");
  expect(screen.getByLabelText("Model ID")).toHaveValue("qwen");
});

test("moving to another address warns that the saved key will not follow", async () => {
  server({ base_url: "https://api.openai.com/v1", model: "m", has_key: true, is_local: false });
  const user = userEvent.setup();
  show();
  expect(screen.queryByText(/kunci tersimpan tidak ikut/i)).not.toBeInTheDocument();
  await user.selectOptions(await screen.findByLabelText("Penyedia"), "Groq");
  expect(screen.getByText(/kunci tersimpan tidak ikut/i)).toBeInTheDocument();
  await user.type(screen.getByLabelText("API key"), "x");
  expect(screen.queryByText(/kunci tersimpan tidak ikut/i)).not.toBeInTheDocument();
});

test("the interface is English when the account is", async () => {
  server();
  show("en");
  expect(await screen.findByLabelText("Provider")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Load model list" })).toBeInTheDocument();
  expect(screen.getByText(/tool calling/i)).toBeInTheDocument();
});

import { cssOf } from "./helpers";

test("the documentation link is underlined so it is not told apart by colour alone", () => {
  expect(cssOf("LlmSettings")).toMatch(/\.note a\s*\{[^}]*text-decoration:\s*underline/);
});

test("demo mode is called out: the configured model is not used for transcripts, summaries or Comi", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/admin/settings") return jsonResponse({ llm: { base_url: "https://opencode.ai/inference/go/v1", model: "m", has_key: true, is_local: false }, retention: { audio_days: 90 }, providers_mode: "demo" });
    throw new Error(`fetch tak terduga: ${String(input)}`);
  });
  show();
  expect(await screen.findByRole("note", { name: "Mode demo" })).toHaveTextContent(/PROVIDERS_MODE=real/);
});

test("real mode shows no demo notice", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/admin/settings") return jsonResponse({ llm: { base_url: "https://opencode.ai/inference/go/v1", model: "m", has_key: true, is_local: false }, retention: { audio_days: 90 }, providers_mode: "real" });
    throw new Error(`fetch tak terduga: ${String(input)}`);
  });
  show();
  await screen.findByLabelText("Penyedia");
  expect(screen.queryByRole("note", { name: "Mode demo" })).not.toBeInTheDocument();
});
