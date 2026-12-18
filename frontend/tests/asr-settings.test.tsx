import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AsrSettings from "@/components/AsrSettings";
import { I18nProvider } from "@/i18n/provider";
import { setCsrfToken } from "@/lib/api";
import type { AsrModelRow, AsrOption, AsrView } from "@/lib/types";
import { jsonResponse } from "./helpers";

const opt = (over: Partial<AsrOption> = {}): AsrOption => ({ device: "cuda", compute_type: "int8_float16", memory_mb: 2209, budget_mb: 2802, rtf: null, fits: true, reason: null, reason_code: null, ...over });
const row = (id: string, wer: number, over: Partial<AsrModelRow> = {}): AsrModelRow => ({
  id, params_m: 809, wer_id: wer, wer_estimated: false, wer_en: 4.2, download_mb: 1618, options: [opt()], fits: true, best: opt(), recommended: false, cached: false, ...over,
});

const NO_FIT = opt({ memory_mb: 2950, budget_mb: 2802, fits: false, reason: "x", reason_code: "memory" });
const SLOW_CPU = opt({ device: "cpu", compute_type: "int8", memory_mb: 2750, budget_mb: 5734, rtf: 1.59, fits: false, reason: "x", reason_code: "speed" });

const VIEW: AsrView = {
  hardware: { cpu_count: 12, ram_total_mb: 16384, ram_available_mb: 9000, gpus: [{ name: "NVIDIA GeForce RTX 3050 Laptop GPU", vram_total_mb: 4096, vram_free_mb: 3500 }], cuda_usable: true, cuda_problem: null, in_docker: false },
  hardware_at: "2026-12-17T12:00:00Z",
  recommended: "large-v3-turbo",
  gpu_note: null,
  models: [
    row("large-v3", 6.0, { wer_estimated: true, params_m: 1550, download_mb: 3100, fits: false, best: null, options: [NO_FIT, SLOW_CPU] }),
    row("large-v3-turbo", 7.1, { wer_estimated: true, recommended: true, cached: true }),
    row("small", 16.3, { params_m: 244, download_mb: 488, options: [opt({ device: "cpu", compute_type: "int8", rtf: 0.25, memory_mb: 1444, budget_mb: 5734 })], best: opt({ device: "cpu", compute_type: "int8", rtf: 0.25, memory_mb: 1444, budget_mb: 5734 }) }),
  ],
  selected: null,
  effective: { model: "large-v3-turbo", device: "auto", compute_type: "int8" },
  download: null,
  needs_choice: true,
  providers_mode: "real",
  in_docker_cpu_only: false,
};

type Call = { url: string; method: string; body: any };

function server(view: AsrView = VIEW) {
  const calls: Call[] = [];
  let current = view;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    if (method === "GET" && url === "/api/admin/asr") return jsonResponse(current);
    if (method === "PUT" && url === "/api/admin/asr") {
      current = { ...current, selected: { model: body.model, device: "cuda", compute_type: "int8_float16", fits: true }, needs_choice: false };
      return jsonResponse(current);
    }
    if (method === "POST" && url === "/api/admin/asr/download") {
      current = { ...current, download: { model: body.model, state: "requested", error: null } };
      return jsonResponse({ download: current.download }, 202);
    }
    throw new Error(`fetch tak terduga: ${method} ${url}`);
  });
  return calls;
}

const show = (locale: "id" | "en" = "id") =>
  render(
    <I18nProvider initialLocale={locale}>
      <AsrSettings />
    </I18nProvider>,
  );

beforeEach(() => setCsrfToken("tok"));

test("the worker's hardware is shown: CPU, RAM and the GPU with its memory", async () => {
  server();
  show();
  const panel = await screen.findByRole("region", { name: "Perangkat worker" });
  expect(within(panel).getByText(/12 CPU/)).toBeInTheDocument();
  expect(within(panel).getByText(/RAM 16 GB/)).toBeInTheDocument();
  expect(within(panel).getByText(/RTX 3050/)).toHaveTextContent(/4 GB/);
});

test("no GPU inside Docker explains how to get one", async () => {
  server({ ...VIEW, hardware: { ...VIEW.hardware!, gpus: [], cuda_usable: false, in_docker: true }, in_docker_cpu_only: true });
  show();
  expect(await screen.findByText(/Tidak ada GPU yang terlihat oleh worker/)).toBeInTheDocument();
  expect(screen.getByText(/docker-compose\.gpu\.yml/)).toBeInTheDocument();
});

test("a GPU that cannot be used says why", async () => {
  server({ ...VIEW, gpu_note: "GPU terlihat, tetapi pustaka CUDA 12 (cuBLAS, cuDNN 9) tidak ditemukan; pakai image GPU atau pasang pustakanya." });
  show();
  expect(await screen.findByText(/cuBLAS/)).toBeInTheDocument();
});

test("before the worker reports, the catalogue is shown without any fit or recommendation", async () => {
  server({ ...VIEW, hardware: null, hardware_at: null, recommended: null, needs_choice: false, models: VIEW.models.map((m) => ({ ...m, fits: null, best: null, options: [], recommended: false })) });
  show();
  expect(await screen.findByText(/Worker belum melapor/)).toBeInTheDocument();
  expect(screen.queryByText("Direkomendasikan")).not.toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(3);
});

test("models are listed with WER (estimates marked), the recommended one tagged, and what does not fit explained", async () => {
  server();
  show();
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("large-v3");
  expect(rows[0]).toHaveTextContent("≈6");
  expect(rows[0]).toHaveTextContent("Tidak muat");
  expect(rows[0]).toHaveTextContent("Butuh sekitar 2,9 GB memori GPU, jatah 2,7 GB.");
  expect(rows[0]).toHaveTextContent(/lebih lambat dari rapat itu sendiri/);
  expect(rows[1]).toHaveTextContent("Direkomendasikan");
  expect(rows[1]).toHaveTextContent("GPU int8_float16");
  expect(rows[2]).toHaveTextContent("16,3");
  expect(rows[2]).not.toHaveTextContent("≈");
  expect(rows[2]).toHaveTextContent(/sekitar 0,25/);
  expect(screen.getAllByText("Direkomendasikan")).toHaveLength(1);
});

test("the recommended model is pre-selected; choosing another and saving sends the choice", async () => {
  const calls = server();
  const user = userEvent.setup();
  show();
  const turbo = await screen.findByRole("radio", { name: /large-v3-turbo/ });
  expect(turbo).toBeChecked();
  await user.click(screen.getByRole("radio", { name: /^small/ }));
  await user.click(screen.getByRole("button", { name: "Pakai model ini" }));
  await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
  expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ model: "small" });
  expect(await screen.findByText("Tersimpan")).toBeInTheDocument();
});

test("choosing a model that does not fit is allowed but warned about", async () => {
  server();
  show();
  await userEvent.setup().click(await screen.findByRole("radio", { name: /^large-v3$/ }));
  expect(screen.getByRole("alert")).toHaveTextContent(/tidak muat/i);
});

test("a model not yet downloaded has a download button; a downloaded one says so", async () => {
  const calls = server();
  const user = userEvent.setup();
  show();
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(within(rows[1]).getByText("Terunduh")).toBeInTheDocument();
  await user.click(within(rows[2]).getByRole("button", { name: /Unduh/ }));
  await waitFor(() => expect(calls.some((c) => c.url === "/api/admin/asr/download")).toBe(true));
  expect(calls.find((c) => c.url === "/api/admin/asr/download")!.body).toEqual({ model: "small" });
  expect(await screen.findByText(/Menunggu worker/)).toBeInTheDocument();
});

test("while a download runs the other buttons are off and progress shows", async () => {
  server({ ...VIEW, download: { model: "small", state: "downloading", error: null, progress_mb: 300 } });
  show();
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(rows[2]).toHaveTextContent("Mengunduh… 300 dari 488 MB");
  const buttons = screen.queryAllByRole("button", { name: /^Unduh/ });
  buttons.forEach((b) => expect(b).toBeDisabled());
});

test("a failed download shows the error and offers a retry", async () => {
  server({ ...VIEW, download: { model: "small", state: "failed", error: "jaringan putus", progress_mb: null } });
  show();
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(rows[2]).toHaveTextContent("jaringan putus");
  expect(within(rows[2]).getByRole("button", { name: /Coba lagi/ })).toBeEnabled();
});

test("demo mode says the choice is not used yet", async () => {
  server({ ...VIEW, providers_mode: "demo" });
  show();
  expect(await screen.findByRole("note", { name: "Mode demo" })).toHaveTextContent(/PROVIDERS_MODE=real/);
});

test("the English screen speaks English, including the reasons built from codes", async () => {
  server();
  show("en");
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(rows[0]).toHaveTextContent("Does not fit");
  expect(rows[0]).toHaveTextContent("Needs about 2.9 GB of GPU memory, budget 2.7 GB.");
  expect(rows[0]).toHaveTextContent(/slower than the meeting itself/);
  expect(rows[1]).toHaveTextContent("Recommended");
  expect(screen.getByRole("button", { name: "Use this model" })).toBeInTheDocument();
});

import AdminPage from "@/app/(app)/admin/page";
import { MeContext, type Me } from "@/lib/me";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/admin" }));

const ADMIN: Me = { id: 1, email: "rani@example.test", name: "Rani", role: "admin", locale: "id", csrf_token: "t" };

function adminServer(view: AsrView) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/admin/asr") return jsonResponse(view);
    if (url === "/api/admin/settings") return jsonResponse({ llm: { base_url: "", model: "", has_key: false, is_local: false }, retention: { audio_days: 90 }, providers_mode: "real" });
    throw new Error(`fetch tak terduga: ${url}`);
  });
}

test("the first-run notice names the recommended model and jumps to the Transkripsi tab", async () => {
  adminServer(VIEW);
  const user = userEvent.setup();
  render(
    <I18nProvider initialLocale="id">
      <MeContext.Provider value={ADMIN}>
        <AdminPage />
      </MeContext.Provider>
    </I18nProvider>,
  );
  const note = await screen.findByRole("note");
  expect(note).toHaveTextContent("Model transkripsi belum dipilih. Direkomendasikan untuk perangkat ini: large-v3-turbo.");
  await user.click(within(note).getByRole("button", { name: "Pilih model" }));
  expect(await screen.findByRole("region", { name: "Perangkat worker" })).toBeInTheDocument();
  expect(screen.queryByText(/Model transkripsi belum dipilih/)).not.toBeInTheDocument();
});

test("once a model is chosen the notice is gone", async () => {
  adminServer({ ...VIEW, needs_choice: false, selected: { model: "small", device: "cpu", compute_type: "int8", fits: true } });
  render(
    <I18nProvider initialLocale="id">
      <MeContext.Provider value={ADMIN}>
        <AdminPage />
      </MeContext.Provider>
    </I18nProvider>,
  );
  await screen.findByLabelText("Penyedia");
  expect(screen.queryByText(/Model transkripsi belum dipilih/)).not.toBeInTheDocument();
});
