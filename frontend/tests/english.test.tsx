import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminPage from "@/app/(app)/admin/page";
import LoginContent from "@/app/login/LoginContent";
import Pagination from "@/components/Pagination";
import Sidebar from "@/components/Sidebar";
import WeekStrip from "@/components/WeekStrip";
import { I18nProvider } from "@/i18n/provider";
import { setCsrfToken } from "@/lib/api";
import { MeContext, type Me } from "@/lib/me";
import { jsonResponse } from "./helpers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/admin" }));

/** Kata Indonesia yang tak boleh muncul di layar berbahasa Inggris (data pengguna seperti judul rapat tak ikut diperiksa). */
const INDONESIAN = /\b(yang|dan|untuk|tidak|kamu|belum|atau|dengan|dari|sudah|akan|bisa|coba|lagi|memuat|rapat|pembicara|rekaman|tugas|simpan|hapus|batal|keluar|masuk|pengaturan|anggota|peserta|suara|terdaftar|kata sandi|selesai|gagal|beranda|tanya)\b/i;
const ATTRS = ["aria-label", "placeholder", "title", "alt", "aria-valuetext"];

/** Teks terlihat dan atribut teks (aria-label dan kawan-kawan) yang masih berbahasa Indonesia. */
function indonesianLeft(root: HTMLElement): string[] {
  const found: string[] = [];
  const texts = [root.textContent ?? "", ...[...root.querySelectorAll("*")].flatMap((el) => ATTRS.map((a) => el.getAttribute(a) ?? ""))];
  for (const text of texts) {
    const hit = INDONESIAN.exec(text);
    if (hit) found.push(`${hit[0]}: …${text.slice(Math.max(0, hit.index - 40), hit.index + 40)}…`);
  }
  return found;
}

const admin: Me = { id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin", locale: "en", csrf_token: "t" };
const inEnglish = (ui: React.ReactNode) => (
  <I18nProvider initialLocale="en">
    <MeContext.Provider value={admin}>{ui}</MeContext.Provider>
  </I18nProvider>
);

beforeEach(() => setCsrfToken("tok"));

test("the sidebar is fully English", () => {
  const { container } = render(inEnglish(<Sidebar user={{ name: "Rani Wulandari", role: "admin" }} pathname="/" onLogout={() => {}} />));
  expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ask Comi" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(indonesianLeft(container)).toEqual([]);
});

test("the sign-in page is fully English", () => {
  const { container } = render(
    <I18nProvider initialLocale="en">
      <LoginContent />
    </I18nProvider>,
  );
  expect(screen.getByRole("heading", { name: "Welcome." })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  expect(indonesianLeft(container)).toEqual([]);
});

test("pagination and the week strip are fully English", () => {
  const { container } = render(
    inEnglish(
      <>
        <Pagination page={1} pageSize={20} shown={20} total={48} onPage={() => {}} />
        <WeekStrip today="2026-12-16" counts={{ "2026-12-16": 2, "2026-12-14": 1 }} />
      </>,
    ),
  );
  expect(screen.getByText("1–20 of 48")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Wednesday, 16 Dec, today, 2 meetings/ })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Monday, 14 Dec, 1 meeting$/ })).toBeInTheDocument();
  expect(indonesianLeft(container)).toEqual([]);
});

test("the admin page is fully English on every tab", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/admin/settings") return jsonResponse({ llm: { base_url: "http://192.168.1.20:8080/v1", model: "m", has_key: true, is_local: true }, retention: { audio_days: 90 } });
    if (url === "/api/admin/health") return jsonResponse({ db: "ok", worker_last_seen: null, llm: "ok", disk_free_gb: 100, disk_total_gb: 500, audio_used_bytes: 5e9 });
    if (url === "/api/admin/users") return jsonResponse([{ id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin", active: true, has_voice: false, created_at: "2026-12-01T00:00:00Z" }]);
    throw new Error(`fetch tak terduga: ${url}`);
  });
  const user = userEvent.setup();
  const { container } = render(inEnglish(<AdminPage />));
  await screen.findByLabelText("Base URL");
  expect(indonesianLeft(container)).toEqual([]);

  await user.click(screen.getByRole("tab", { name: "Storage" }));
  await screen.findByText(/of 500 GB/);
  expect(indonesianLeft(container)).toEqual([]);

  await user.click(screen.getByRole("tab", { name: "Members" }));
  await screen.findByText("rani@example.test");
  await waitFor(() => expect(screen.queryByText(/Loading/)).not.toBeInTheDocument());
  expect(indonesianLeft(container)).toEqual([]);

  await user.click(screen.getByRole("button", { name: /Invite/ }));
  expect(indonesianLeft(document.body)).toEqual([]);
});

test("the transcription settings screen is fully English", async () => {
  const opt = { device: "cuda", compute_type: "int8_float16", memory_mb: 2209, budget_mb: 2802, rtf: null, fits: true, reason: null, reason_code: null };
  const view = {
    hardware: { cpu_count: 12, ram_total_mb: 16384, ram_available_mb: 9000, gpus: [], cuda_usable: false, cuda_problem: null, in_docker: true },
    hardware_at: "2026-12-17T12:00:00Z", recommended: "small", gpu_note: null, selected: null, effective: { model: "small", device: "auto", compute_type: "int8" },
    download: { model: "medium", state: "failed", error: "network down" }, needs_choice: true, providers_mode: "demo", in_docker_cpu_only: true,
    models: [
      { id: "medium", params_m: 769, wer_id: 10.2, wer_estimated: false, wer_en: 4.4, download_mb: 1538, fits: false, best: null, recommended: false, cached: false, options: [{ ...opt, device: "cpu", reason_code: "speed", fits: false, rtf: 1.2 }, { ...opt, reason_code: "memory", fits: false }] },
      { id: "small", params_m: 244, wer_id: 16.3, wer_estimated: true, wer_en: 6.1, download_mb: 488, fits: true, best: opt, recommended: true, cached: false, options: [opt] },
    ],
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse(view));
  const { default: AsrSettings } = await import("@/components/AsrSettings");
  const { container } = render(inEnglish(<AsrSettings />));
  await screen.findByRole("region", { name: "Worker hardware" });
  expect(indonesianLeft(container)).toEqual([]);
});
