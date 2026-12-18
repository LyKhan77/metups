export type Provider = {
  id: string;
  /** Nama merek: tak diterjemahkan. */
  name: string;
  /** Alamat dasar OpenAI-compatible; klien menambahkan /chat/completions dan /models sendiri, jadi tanpa garis miring penutup. */
  baseUrl: string;
  /** Alamat lain yang sama dengan penyedia ini (alias lama yang masih hidup). */
  aliases?: string[];
  docs?: string;
  /** Server di mesin ini: tak butuh kunci dan transkrip tak keluar jaringan. */
  local?: boolean;
};

/** Penyedia siap pakai. Alamatnya dicek pada dokumentasi resmi masing-masing dan, untuk `/models`, langsung ke servernya (2026-12-17). */
export const PROVIDERS: Provider[] = [
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", docs: "https://openrouter.ai/docs/api-reference/overview" },
  { id: "opencode-zen", name: "OpenCode Zen", baseUrl: "https://opencode.ai/inference/v1", aliases: ["https://opencode.ai/zen/v1"], docs: "https://opencode.ai/docs/zen/" },
  { id: "opencode-go", name: "OpenCode Go", baseUrl: "https://opencode.ai/inference/go/v1", aliases: ["https://opencode.ai/zen/go/v1"], docs: "https://opencode.ai/docs/go/" },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", docs: "https://platform.openai.com/docs/api-reference/chat/create" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", docs: "https://ai.google.dev/gemini-api/docs/openai" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", docs: "https://console.groq.com/docs/openai" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.ai/v1", docs: "https://docs.together.ai/docs/openai-api-compatibility" },
  { id: "mistral", name: "Mistral AI", baseUrl: "https://api.mistral.ai/v1", docs: "https://docs.mistral.ai/api/" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com", docs: "https://api-docs.deepseek.com/" },
  { id: "cerebras", name: "Cerebras", baseUrl: "https://api.cerebras.ai/v1", docs: "https://inference-docs.cerebras.ai/resources/openai" },
  { id: "fireworks", name: "Fireworks AI", baseUrl: "https://api.fireworks.ai/inference/v1", docs: "https://docs.fireworks.ai/tools-sdks/openai-compatibility" },
  { id: "xai", name: "xAI", baseUrl: "https://api.x.ai/v1", docs: "https://docs.x.ai/docs/api-reference" },
  { id: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1", local: true },
  { id: "lmstudio", name: "LM Studio", baseUrl: "http://localhost:1234/v1", local: true },
];

const normalise = (url: string) => url.trim().replace(/\/+$/, "").toLowerCase();

/** Penyedia yang alamatnya sama dengan `url` (abaikan huruf besar, spasi, dan garis miring penutup), atau undefined untuk alamat sendiri. */
export function matchProvider(url: string): Provider | undefined {
  const wanted = normalise(url);
  if (!wanted) return undefined;
  return PROVIDERS.find((p) => [p.baseUrl, ...(p.aliases ?? [])].some((u) => normalise(u) === wanted));
}
