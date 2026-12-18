import { PROVIDERS, matchProvider } from "@/lib/llmProviders";

test("every preset is an http(s) address with a unique id and a unique address", () => {
  for (const p of PROVIDERS) expect(p.baseUrl, p.id).toMatch(/^https?:\/\/[^/\s]+/);
  expect(new Set(PROVIDERS.map((p) => p.id)).size).toBe(PROVIDERS.length);
  expect(new Set(PROVIDERS.map((p) => p.baseUrl)).size).toBe(PROVIDERS.length);
});

test("the popular hosted providers and the local servers are all offered", () => {
  const ids = PROVIDERS.map((p) => p.id);
  for (const id of ["openrouter", "opencode-zen", "opencode-go", "openai", "groq", "together", "mistral", "deepseek", "gemini", "cerebras", "fireworks", "xai", "ollama", "lmstudio"]) expect(ids).toContain(id);
});

test("addresses carry no trailing slash because the server appends /chat/completions itself", () => {
  for (const p of PROVIDERS) expect(p.baseUrl.endsWith("/"), p.id).toBe(false);
});

test("only the local servers are marked local, and they are on this machine", () => {
  const local = PROVIDERS.filter((p) => p.local).map((p) => p.id);
  expect(local.sort()).toEqual(["lmstudio", "ollama"]);
  for (const p of PROVIDERS.filter((x) => x.local)) expect(p.baseUrl).toMatch(/^http:\/\/localhost:/);
});

test.each([
  ["https://openrouter.ai/api/v1", "openrouter"],
  ["https://openrouter.ai/api/v1/", "openrouter"],
  ["  HTTPS://OpenRouter.ai/api/v1  ", "openrouter"],
  ["https://opencode.ai/zen/v1", "opencode-zen"], // alias lama yang masih hidup
  ["https://opencode.ai/inference/v1", "opencode-zen"],
  ["https://opencode.ai/zen/go/v1", "opencode-go"],
  ["https://opencode.ai/inference/go/v1", "opencode-go"],
  ["https://generativelanguage.googleapis.com/v1beta/openai/", "gemini"],
  ["https://api.deepseek.com", "deepseek"],
  ["http://localhost:11434/v1", "ollama"],
  ["http://192.168.1.20:8080/v1", undefined],
  ["", undefined],
  ["bukan url", undefined],
])("matchProvider(%j) = %s", (url, id) => {
  expect(matchProvider(url)?.id).toBe(id);
});
