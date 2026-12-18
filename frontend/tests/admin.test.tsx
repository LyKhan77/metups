import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminPage from "@/app/(app)/admin/page";
import { setCsrfToken } from "@/lib/api";
import { MeContext, type Me } from "@/lib/me";
import { jsonResponse } from "./helpers";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/admin" }));

const admin = { id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin" as const, locale: "id" as const, csrf_token: "t" };
const member = { ...admin, id: 2, role: "member" as const };

type Llm = { base_url: string; model: string; has_key: boolean; is_local: boolean };
const LOCAL: Llm = { base_url: "http://192.168.1.20:8080/v1", model: "Qwen3.8-Flash-Next", has_key: true, is_local: true };
const EXTERNAL: Llm = { base_url: "https://api.example.com/v1", model: "m", has_key: true, is_local: false };

type Call = { url: string; method: string; body: any };
type Handlers = Record<string, (c: Call) => Response>;

function server(initial: Llm = LOCAL, handlers: Handlers = {}, state: { retention: number | null } = { retention: 90 }) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const call = { url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null };
    calls.push(call);
    const handler = handlers[`${method} ${url}`];
    if (handler) return handler(call);
    if (method === "GET" && url === "/api/admin/settings") return jsonResponse({ llm: initial, retention: { audio_days: state.retention } });
    if (method === "PUT" && url === "/api/admin/settings") {
      if (call.body.retention) state.retention = call.body.retention.audio_days;
      if (!call.body.llm) return jsonResponse({ llm: initial, retention: { audio_days: state.retention } });
      const { base_url, model, api_key } = call.body.llm;
      return jsonResponse({ llm: { ...initial, base_url, model, has_key: api_key === null ? initial.has_key : api_key !== "" }, retention: { audio_days: state.retention } });
    }
    throw new Error(`fetch tak terduga: ${method} ${url}`);
  });
  return calls;
}

const renderAs = (me: Me = admin) =>
  render(
    <MeContext.Provider value={me}>
      <AdminPage />
    </MeContext.Provider>,
  );

const puts = (calls: Call[]) => calls.filter((c) => c.method === "PUT");

beforeEach(() => {
  replace.mockClear();
  setCsrfToken("tok");
});

test("member is redirected away from admin without loading any setting", async () => {
  const calls = server();
  renderAs(member);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  expect(calls).toEqual([]);
  expect(screen.queryByLabelText("Base URL")).not.toBeInTheDocument();
});

test("admin sees the saved address and model", async () => {
  server();
  renderAs();
  expect(await screen.findByLabelText("Base URL")).toHaveValue(LOCAL.base_url);
  expect(screen.getByLabelText("Model ID")).toHaveValue(LOCAL.model);
  expect(replace).not.toHaveBeenCalled();
});

test("local url shows the Jaringan lokal tag", async () => {
  server();
  renderAs();
  expect(await screen.findByText("Jaringan lokal")).toBeInTheDocument();
  expect(screen.queryByText(/Di luar jaringan lokal/)).not.toBeInTheDocument();
});

test("external url shows a warning instead of the local tag", async () => {
  server(EXTERNAL);
  renderAs();
  expect(await screen.findByText("Di luar jaringan lokal")).toBeInTheDocument();
  expect(screen.queryByText("Jaringan lokal")).not.toBeInTheDocument();
});

test("an unconfigured model says so instead of warning about an address that does not exist", async () => {
  server({ base_url: "", model: "", has_key: false, is_local: false });
  renderAs();
  expect(await screen.findByText(/Belum diatur/)).toBeInTheDocument();
  expect(screen.queryByText("Di luar jaringan lokal")).not.toBeInTheDocument();
  expect(screen.queryByText("Jaringan lokal")).not.toBeInTheDocument();
});

test("the url tag describes the saved address, so it hides while that address is being edited", async () => {
  server();
  renderAs();
  const url = await screen.findByLabelText("Base URL");
  await userEvent.setup().type(url, "0");
  expect(screen.queryByText("Jaringan lokal")).not.toBeInTheDocument();
});

test("api key field is never prefilled with the real key", async () => {
  server();
  renderAs();
  const key = await screen.findByLabelText("API key");
  expect(key).toHaveValue("");
  expect(key).toHaveAttribute("type", "password");
  expect(key).toHaveAttribute("placeholder", "••••••••");
});

test("api key field without a stored key has no mask", async () => {
  server({ ...LOCAL, has_key: false });
  renderAs();
  expect(await screen.findByLabelText("API key")).not.toHaveAttribute("placeholder", "••••••••");
});

test("saving without touching the key keeps it (api_key null)", async () => {
  const calls = server();
  renderAs();
  const user = userEvent.setup();
  const model = await screen.findByLabelText("Model ID");
  await user.clear(model);
  await user.type(model, "Baru");
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  await waitFor(() => expect(puts(calls)).toHaveLength(1));
  expect(puts(calls)[0].body).toEqual({ llm: { base_url: LOCAL.base_url, model: "Baru", api_key: null, confirm_external: false } });
});

test("a typed key is sent once and the field is empty afterwards", async () => {
  const calls = server();
  renderAs();
  const user = userEvent.setup();
  const key = await screen.findByLabelText("API key");
  await user.type(key, "kunci-baru");
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  await waitFor(() => expect(puts(calls)[0].body.llm.api_key).toBe("kunci-baru"));
  await waitFor(() => expect(screen.getByLabelText("API key")).toHaveValue(""));
});

test("the stored key can be removed, which sends an empty key", async () => {
  const calls = server();
  renderAs();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Hapus kunci tersimpan" }));
  expect(screen.getByText(/Kunci akan dihapus saat disimpan/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  await waitFor(() => expect(puts(calls)[0].body.llm.api_key).toBe(""));
  await waitFor(() => expect(screen.queryByText(/Kunci akan dihapus/)).not.toBeInTheDocument());
});

test("saving an external url asks for confirmation with the server's reason, then sends confirm_external", async () => {
  const reason = "Alamat ini di luar jaringan lokal: transkrip rapat akan dikirim ke server tersebut. Konfirmasi untuk melanjutkan.";
  const calls = server(LOCAL, {
    "PUT /api/admin/settings": (c) => (c.body.llm.confirm_external ? jsonResponse({ llm: EXTERNAL }) : jsonResponse({ detail: reason }, 409)),
  });
  renderAs();
  const user = userEvent.setup();
  const url = await screen.findByLabelText("Base URL");
  await user.clear(url);
  await user.type(url, EXTERNAL.base_url);
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  const dialog = await screen.findByRole("dialog", { name: /Kirim transkrip ke luar jaringan/ });
  expect(dialog).toHaveTextContent(reason);
  expect(puts(calls)).toHaveLength(1);

  await user.click(within(dialog).getByRole("button", { name: "Batal" }));
  expect(puts(calls)).toHaveLength(1); // membatalkan tidak mengirim apa pun lagi

  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  await user.click(within(await screen.findByRole("dialog", { name: /Kirim transkrip ke luar jaringan/ })).getByRole("button", { name: "Tetap simpan" }));
  await waitFor(() => expect(puts(calls)).toHaveLength(3));
  expect(puts(calls)[2].body.llm.confirm_external).toBe(true);
  expect(await screen.findByText("Di luar jaringan lokal")).toBeInTheDocument();
});

test("a first save never pre-confirms an external address", async () => {
  const calls = server(LOCAL, { "PUT /api/admin/settings": () => jsonResponse({ detail: "x" }, 409) });
  renderAs();
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Model ID"), "x");
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  await screen.findByRole("dialog");
  expect(puts(calls)[0].body.llm.confirm_external).toBe(false);
});

test("a rejected url shows the server's message and keeps what was typed", async () => {
  server(LOCAL, { "PUT /api/admin/settings": () => jsonResponse({ detail: "Alamat LLM harus berupa URL http:// atau https://." }, 422) });
  renderAs();
  const user = userEvent.setup();
  const url = await screen.findByLabelText("Base URL");
  await user.clear(url);
  await user.type(url, "ftp://salah");
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Alamat LLM harus berupa URL");
  expect(screen.getByLabelText("Base URL")).toHaveValue("ftp://salah");
});

test("save is disabled until something changes and while the address or model is empty", async () => {
  server();
  renderAs();
  const user = userEvent.setup();
  const save = await screen.findByRole("button", { name: "Simpan perubahan" });
  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText("Model ID"), "x");
  expect(save).toBeEnabled();
  await user.clear(screen.getByLabelText("Model ID"));
  expect(save).toBeDisabled();
});

test("after saving the form is clean again and says it was saved", async () => {
  server();
  renderAs();
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Model ID"), "x");
  await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
  expect(await screen.findByText("Tersimpan")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Simpan perubahan" })).toBeDisabled();
});

test("test connection is disabled with a hint while there are unsaved edits", async () => {
  server();
  renderAs();
  const user = userEvent.setup();
  const test_ = await screen.findByRole("button", { name: "Tes koneksi" });
  expect(test_).toBeEnabled();
  await user.type(screen.getByLabelText("Model ID"), "x");
  expect(test_).toBeDisabled();
  expect(screen.getByText(/Simpan perubahan dulu/)).toBeInTheDocument();
});

test("test connection shows the success message", async () => {
  server(LOCAL, { "POST /api/admin/llm/test": () => jsonResponse({ ok: true, detail: "Terhubung. Model menjawab: ok" }) });
  renderAs();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Tes koneksi" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Terhubung. Model menjawab: ok");
});

test("test connection failure shows the reason as an alert", async () => {
  server(LOCAL, { "POST /api/admin/llm/test": () => jsonResponse({ ok: false, detail: "Server LLM tidak terjangkau." }) });
  renderAs();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Tes koneksi" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Server LLM tidak terjangkau.");
});

test("test connection that cannot be requested says so instead of staying silent", async () => {
  server(LOCAL, { "POST /api/admin/llm/test": () => jsonResponse({ detail: "x" }, 500) });
  renderAs();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Tes koneksi" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa menjalankan tes koneksi/i);
});

test("a result of test connection is cleared when the form is edited", async () => {
  server(LOCAL, { "POST /api/admin/llm/test": () => jsonResponse({ ok: true, detail: "Terhubung. Model menjawab: ok" }) });
  renderAs();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Tes koneksi" }));
  await screen.findByText(/Terhubung\. Model menjawab/);
  await user.type(screen.getByLabelText("Model ID"), "x");
  expect(screen.queryByText(/Terhubung\. Model menjawab/)).not.toBeInTheDocument();
});

test("settings that fail to load are recoverable", async () => {
  let attempts = 0;
  server(LOCAL, { "GET /api/admin/settings": () => (++attempts === 1 ? jsonResponse({ detail: "x" }, 500) : jsonResponse({ llm: LOCAL })) });
  renderAs();
  expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa memuat pengaturan/i);
  await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByLabelText("Base URL")).toHaveValue(LOCAL.base_url);
});


// ===================== S9.2: tab, retensi, anggota =====================

const HEALTH = { db: "ok", worker_last_seen: new Date().toISOString(), llm: { configured: true, is_local: true }, disk_free_gb: 461.6, disk_total_gb: 500, audio_used_bytes: 38.4e9 };
const tab = (name: string) => screen.getByRole("tab", { name });
const openTab = async (name: string, user = userEvent.setup()) => {
  await user.click(await screen.findByRole("tab", { name }));
  return user;
};

describe("tabs", () => {
  test("the page has four tabs and starts on Model AI", async () => {
    server();
    renderAs();
    await screen.findByLabelText("Base URL");
    expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual(["Model AI", "Transkripsi", "Penyimpanan", "Anggota"]);
    expect(tab("Model AI")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Model AI");
  });

  test("only the active panel is mounted, so other tabs load nothing until opened", async () => {
    const calls = server(LOCAL, { "GET /api/admin/health": () => jsonResponse(HEALTH), "GET /api/admin/users": () => jsonResponse([]) });
    renderAs();
    await screen.findByLabelText("Base URL");
    expect(calls.some((c) => c.url === "/api/admin/users" || c.url === "/api/admin/health")).toBe(false);
    await openTab("Anggota");
    expect(screen.queryByLabelText("Base URL")).not.toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url === "/api/admin/users")).toBe(true));
  });

  test("arrow keys move between tabs and Home/End jump to the ends", async () => {
    server(LOCAL, { "GET /api/admin/health": () => jsonResponse(HEALTH), "GET /api/admin/users": () => jsonResponse([]) });
    renderAs();
    const user = userEvent.setup();
    await screen.findByLabelText("Base URL");
    tab("Model AI").focus();
    await user.keyboard("{ArrowRight}");
    expect(tab("Transkripsi")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}");
    expect(tab("Penyimpanan")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(tab("Anggota")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}");
    expect(tab("Model AI")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(tab("Anggota")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(tab("Model AI")).toHaveAttribute("aria-selected", "true");
  });

  test("only the selected tab is in the tab order", async () => {
    server();
    renderAs();
    await screen.findByLabelText("Base URL");
    expect(tab("Model AI")).toHaveAttribute("tabindex", "0");
    expect(tab("Penyimpanan")).toHaveAttribute("tabindex", "-1");
  });
});

describe("retention", () => {
  const stored = (extra: Handlers = {}, state = { retention: 90 as number | null }) => {
    const calls = server(LOCAL, { "GET /api/admin/health": () => jsonResponse(HEALTH), ...extra }, state);
    return { calls, state };
  };
  const select = () => screen.getByLabelText("Audio asli") as HTMLSelectElement;
  const save = () => screen.getByRole("button", { name: "Simpan retensi" });
  const retentionPuts = (calls: Call[]) => puts(calls).map((c) => c.body);

  test("shows the saved period and every choice from the design", async () => {
    stored();
    renderAs();
    await openTab("Penyimpanan");
    await screen.findByLabelText("Audio asli");
    expect(select()).toHaveDisplayValue("Hapus otomatis setelah 90 hari");
    expect([...select().options].map((o) => o.textContent)).toEqual([
      "Hapus otomatis setelah 30 hari",
      "Hapus otomatis setelah 90 hari",
      "Hapus otomatis setelah 180 hari",
      "Simpan selamanya",
      "Hapus segera setelah transkrip jadi",
    ]);
    expect(screen.getByText("Tanpa audio, rapat tidak bisa diputar ulang atau diproses ulang.")).toBeInTheDocument();
  });

  test.each([
    [null, "Simpan selamanya"],
    [0, "Hapus segera setelah transkrip jadi"],
    [30, "Hapus otomatis setelah 30 hari"],
  ])("a saved value of %s is shown as %s", async (days, label) => {
    stored({}, { retention: days });
    renderAs();
    await openTab("Penyimpanan");
    await screen.findByLabelText("Audio asli");
    expect(select()).toHaveDisplayValue(label);
  });

  test("a period set through the API that is not a preset is shown truthfully, not replaced by a preset", async () => {
    stored({}, { retention: 45 });
    renderAs();
    await openTab("Penyimpanan");
    await screen.findByLabelText("Audio asli");
    expect(select()).toHaveDisplayValue("Hapus otomatis setelah 45 hari");
    expect(save()).toBeDisabled();
  });

  test("saving is disabled until the choice changes", async () => {
    stored();
    renderAs();
    const user = await openTab("Penyimpanan");
    await screen.findByLabelText("Audio asli");
    expect(save()).toBeDisabled();
    await user.selectOptions(select(), "Hapus otomatis setelah 180 hari");
    expect(save()).toBeEnabled();
    await user.selectOptions(select(), "Hapus otomatis setelah 90 hari");
    expect(save()).toBeDisabled();
  });

  test("lengthening the period saves at once without asking, sending only the retention", async () => {
    const { calls } = stored();
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Hapus otomatis setelah 180 hari");
    await user.click(save());
    await waitFor(() => expect(retentionPuts(calls)).toEqual([{ retention: { audio_days: 180 } }]));
    expect(await screen.findByText("Tersimpan")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  test("forever is sent as null", async () => {
    const { calls } = stored();
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Simpan selamanya");
    await user.click(save());
    await waitFor(() => expect(retentionPuts(calls)).toEqual([{ retention: { audio_days: null } }]));
  });

  test("shortening the period asks first, says what will be deleted, and sends nothing until confirmed", async () => {
    const { calls } = stored();
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Hapus otomatis setelah 30 hari");
    await user.click(save());
    const dialog = await screen.findByRole("dialog", { name: /Hapus audio lama/ });
    expect(dialog).toHaveTextContent(/lebih dari 30 hari/);
    expect(dialog).toHaveTextContent(/tidak bisa dipulihkan/i);
    expect(retentionPuts(calls)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Batal" }));
    expect(retentionPuts(calls)).toEqual([]);
    expect(select()).toHaveDisplayValue("Hapus otomatis setelah 30 hari"); // pilihan tetap, bisa diubah lagi
    await user.click(save());
    await user.click(within(await screen.findByRole("dialog", { name: /Hapus audio lama/ })).getByRole("button", { name: "Hapus audio lama" }));
    await waitFor(() => expect(retentionPuts(calls)).toEqual([{ retention: { audio_days: 30 } }]));
  });

  test("'hapus segera' warns that replay is impossible", async () => {
    const { calls } = stored();
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Hapus segera setelah transkrip jadi");
    await user.click(save());
    const dialog = await screen.findByRole("dialog", { name: /Hapus audio lama/ });
    expect(dialog).toHaveTextContent(/tidak bisa diputar ulang/i);
    expect(dialog).toHaveTextContent(/semua rapat yang sudah selesai/i);
    await user.click(within(dialog).getByRole("button", { name: "Hapus audio lama" }));
    await waitFor(() => expect(retentionPuts(calls)).toEqual([{ retention: { audio_days: 0 } }]));
  });

  test("going from immediate deletion to a longer period needs no confirmation", async () => {
    const { calls } = stored({}, { retention: 0 });
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Hapus otomatis setelah 30 hari");
    await user.click(save());
    await waitFor(() => expect(retentionPuts(calls)).toEqual([{ retention: { audio_days: 30 } }]));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("a failed save keeps the choice and says why", async () => {
    stored({ "PUT /api/admin/settings": () => jsonResponse({ detail: "Batas retensi audio harus 0 sampai 3650 hari." }, 422) });
    renderAs();
    const user = await openTab("Penyimpanan");
    await user.selectOptions(await screen.findByLabelText("Audio asli"), "Hapus otomatis setelah 180 hari");
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Batas retensi audio");
    expect(select()).toHaveDisplayValue("Hapus otomatis setelah 180 hari");
    expect(save()).toBeEnabled();
  });

  test("it lists what is kept regardless of the setting", async () => {
    stored();
    renderAs();
    await openTab("Penyimpanan");
    await screen.findByLabelText("Audio asli");
    expect(screen.getByText("Transkrip dan rekap")).toBeInTheDocument();
    expect(screen.getByText("Voice print")).toBeInTheDocument();
    expect(screen.getByText("Sampai anggota menghapusnya")).toBeInTheDocument();
  });

  test("a settings load failure is recoverable", async () => {
    let n = 0;
    // panggilan pertama milik tab Model AI yang terbuka lebih dulu; yang kedua milik tab Penyimpanan
    stored({ "GET /api/admin/settings": () => (++n === 2 ? jsonResponse({ detail: "x" }, 500) : jsonResponse({ llm: LOCAL, retention: { audio_days: 90 } })) });
    renderAs();
    const user = await openTab("Penyimpanan");
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa memuat pengaturan penyimpanan/i);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByLabelText("Audio asli")).toBeInTheDocument();
  });

  test("disk usage shows audio against the disk with a progress bar", async () => {
    stored();
    renderAs();
    await openTab("Penyimpanan");
    const bar = await screen.findByRole("progressbar", { name: "Pemakaian disk" });
    expect(bar).toHaveAttribute("aria-valuenow", "8");
    expect(screen.getByText(/38,4 GB dari 500 GB/)).toBeInTheDocument();
  });

  test("an unreadable disk status does not break the retention form", async () => {
    stored({ "GET /api/admin/health": () => jsonResponse({ detail: "x" }, 500) });
    renderAs();
    await openTab("Penyimpanan");
    expect(await screen.findByLabelText("Audio asli")).toBeInTheDocument();
    expect(await screen.findByText(/tidak bisa memuat status disk/i)).toBeInTheDocument();
  });

  test("the worker row shows alive, or since when it was not seen", async () => {
    stored({ "GET /api/admin/health": () => jsonResponse({ ...HEALTH, worker_last_seen: new Date(Date.now() - 10_000).toISOString() }) });
    const { unmount } = renderAs();
    await openTab("Penyimpanan");
    expect(await screen.findByText("Pemroses rapat aktif")).toBeInTheDocument();
    unmount();
    stored({ "GET /api/admin/health": () => jsonResponse({ ...HEALTH, worker_last_seen: new Date(Date.now() - 20 * 60_000).toISOString() }) });
    renderAs();
    await openTab("Penyimpanan");
    expect(await screen.findByText(/Pemroses rapat tidak terlihat/)).toBeInTheDocument();
    cleanup();
    stored({ "GET /api/admin/health": () => jsonResponse({ ...HEALTH, worker_last_seen: null }) });
    renderAs();
    await openTab("Penyimpanan");
    expect(await screen.findByText(/Pemroses rapat belum pernah terlihat/)).toBeInTheDocument();
  });
});

describe("members", () => {
  const U = (over: object = {}) => ({ id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin", active: true, created_at: "2026-12-01T00:00:00Z", has_voice: true, ...over });
  const mk = () => [
    U(),
    U({ id: 2, email: "dimas@example.test", name: "Dimas Pratama", role: "member" }),
    U({ id: 3, email: "budi@example.test", name: "Budi Santoso", role: "member", has_voice: false }),
    U({ id: 4, email: "sinta@example.test", name: "Sinta Maharani", role: "member", active: false }),
  ];
  const withUsers = (users: object[], extra: Handlers = {}) =>
    server(LOCAL, { "GET /api/admin/users": () => jsonResponse(users), ...extra });
  const row = (name: string) => screen.getByText(name).closest("tr")!;
  const open = async () => {
    renderAs();
    const user = await openTab("Anggota");
    await screen.findByText("Dimas Pratama");
    return user;
  };

  test("lists everybody with role, voice and status, and counts them", async () => {
    withUsers(mk());
    await open();
    expect(screen.getByRole("heading", { name: /Anggota/ })).toHaveTextContent("4 anggota");
    const dimas = within(row("Dimas Pratama"));
    expect(dimas.getByText("dimas@example.test")).toBeInTheDocument();
    expect(dimas.getByText("Anggota")).toBeInTheDocument();
    expect(dimas.getByText("Terdaftar")).toBeInTheDocument();
    expect(dimas.getByText("Aktif")).toBeInTheDocument();
    expect(within(row("Rani Wulandari")).getByText("Admin")).toBeInTheDocument();
    expect(within(row("Budi Santoso")).getByText("Belum daftar")).toBeInTheDocument();
    expect(within(row("Sinta Maharani")).getByText("Nonaktif")).toBeInTheDocument();
  });

  test("your own row is marked", async () => {
    withUsers(mk());
    await open();
    expect(within(row("Rani Wulandari")).getByText("(kamu)")).toBeInTheDocument();
    expect(within(row("Dimas Pratama")).queryByText("(kamu)")).not.toBeInTheDocument();
  });

  test("a members list that cannot load is recoverable", async () => {
    let n = 0;
    withUsers([], { "GET /api/admin/users": () => (++n === 1 ? jsonResponse({ detail: "x" }, 500) : jsonResponse(mk())) });
    renderAs();
    const user = await openTab("Anggota");
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa memuat anggota/i);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByText("Dimas Pratama")).toBeInTheDocument();
  });

  // --- mengundang ---

  async function fillInvite(user: ReturnType<typeof userEvent.setup>, v: { name?: string; email?: string; password?: string } = {}) {
    await user.click(screen.getByRole("button", { name: "Undang anggota" }));
    const dialog = await screen.findByRole("dialog", { name: "Undang anggota" });
    const f = within(dialog);
    await user.type(f.getByLabelText("Nama"), v.name ?? "Sari Dewi");
    await user.type(f.getByLabelText("Email"), v.email ?? "sari@example.test");
    await user.type(f.getByLabelText("Kata sandi awal"), v.password ?? "sandi-awal-1");
    return f;
  }

  test("inviting posts the person, closes the dialog and shows them in the list", async () => {
    const users = mk();
    const calls = withUsers(users, {
      "POST /api/admin/users": (c) => {
        users.push(U({ id: 5, email: c.body.email, name: c.body.name, role: c.body.role, has_voice: false }));
        return jsonResponse(users[4], 201);
      },
    });
    const user = await open();
    const f = await fillInvite(user);
    await user.click(f.getByRole("button", { name: "Undang" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ name: "Sari Dewi", email: "sari@example.test", password: "sandi-awal-1", role: "member" });
    expect(await screen.findByText("Sari Dewi")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Anggota/ })).toHaveTextContent("5 anggota");
  });

  test("the role can be set to admin when inviting", async () => {
    const calls = withUsers(mk(), { "POST /api/admin/users": () => jsonResponse(U({ id: 9 }), 201) });
    const user = await open();
    const f = await fillInvite(user);
    await user.selectOptions(f.getByLabelText("Peran"), "Admin");
    await user.click(f.getByRole("button", { name: "Undang" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")!.body.role).toBe("admin"));
  });

  test("invite rejects duplicate email with clear message and keeps what was typed", async () => {
    withUsers(mk(), { "POST /api/admin/users": () => jsonResponse({ detail: "Email sudah terdaftar." }, 409) });
    const user = await open();
    const f = await fillInvite(user, { email: "dimas@example.test" });
    await user.click(f.getByRole("button", { name: "Undang" }));
    expect(await f.findByRole("alert")).toHaveTextContent("Email sudah terdaftar.");
    expect(f.getByLabelText("Email")).toHaveValue("dimas@example.test");
    expect(f.getByLabelText("Nama")).toHaveValue("Sari Dewi");
  });

  test("a short password, a missing name and a bad email are caught before anything is sent", async () => {
    const calls = withUsers(mk());
    const user = await open();
    await user.click(screen.getByRole("button", { name: "Undang anggota" }));
    const f = within(await screen.findByRole("dialog", { name: "Undang anggota" }));
    await user.type(f.getByLabelText("Email"), "bukan-email");
    await user.type(f.getByLabelText("Kata sandi awal"), "pendek");
    await user.click(f.getByRole("button", { name: "Undang" }));
    expect(f.getByText("Nama wajib diisi.")).toBeInTheDocument();
    expect(f.getByText("Masukkan alamat email yang valid.")).toBeInTheDocument();
    expect(f.getByText("Kata sandi minimal 8 karakter.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  test("cancelling the invitation sends nothing and forgets the typed values", async () => {
    const calls = withUsers(mk());
    const user = await open();
    const f = await fillInvite(user);
    await user.click(f.getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undang anggota" }));
    expect(within(await screen.findByRole("dialog")).getByLabelText("Nama")).toHaveValue("");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  test("the initial password is shown plainly as to be passed on, and the field is a password field", async () => {
    withUsers(mk());
    const user = await open();
    await user.click(screen.getByRole("button", { name: "Undang anggota" }));
    const f = within(await screen.findByRole("dialog", { name: "Undang anggota" }));
    expect(f.getByLabelText("Kata sandi awal")).toHaveAttribute("type", "password");
    expect(f.getByText(/sampaikan kepada anggota lewat saluran yang aman/i)).toBeInTheDocument();
  });

  // --- mengelola ---

  async function manage(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(within(row(name)).getByRole("button", { name: "Kelola" }));
    return within(await screen.findByRole("dialog", { name: `Kelola ${name}` }));
  }

  test("managing sends only what changed", async () => {
    const calls = withUsers(mk(), { "PATCH /api/admin/users/2": () => jsonResponse(U({ id: 2, role: "admin" })) });
    const user = await open();
    const f = await manage(user, "Dimas Pratama");
    expect(f.getByLabelText("Nama")).toHaveValue("Dimas Pratama");
    await user.selectOptions(f.getByLabelText("Peran"), "Admin");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ role: "admin" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("saving with nothing changed sends nothing", async () => {
    const calls = withUsers(mk());
    const user = await open();
    const f = await manage(user, "Dimas Pratama");
    expect(f.getByRole("button", { name: "Simpan" })).toBeDisabled();
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  test("deactivating says what it means and an inactive member can be reactivated", async () => {
    const calls = withUsers(mk(), { "PATCH /api/admin/users/2": () => jsonResponse(U({ id: 2, active: false })), "PATCH /api/admin/users/4": () => jsonResponse(U({ id: 4 })) });
    const user = await open();
    let f = await manage(user, "Dimas Pratama");
    await user.click(f.getByLabelText("Akun aktif"));
    expect(f.getByText(/tidak bisa masuk; rapat dan transkripnya tetap ada/i)).toBeInTheDocument();
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH" && c.url.endsWith("/2"))!.body).toEqual({ active: false }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    f = await manage(user, "Sinta Maharani");
    expect(f.getByLabelText("Akun aktif")).not.toBeChecked();
    await user.click(f.getByLabelText("Akun aktif"));
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH" && c.url.endsWith("/4"))!.body).toEqual({ active: true }));
  });

  test("a new password is optional, checked for length, and sent only when typed", async () => {
    const calls = withUsers(mk(), { "PATCH /api/admin/users/2": () => jsonResponse(U({ id: 2 })) });
    const user = await open();
    const f = await manage(user, "Dimas Pratama");
    await user.type(f.getByLabelText("Kata sandi baru"), "pendek");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    expect(f.getByText("Kata sandi minimal 8 karakter.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    await user.clear(f.getByLabelText("Kata sandi baru"));
    await user.type(f.getByLabelText("Kata sandi baru"), "sandi-baru-77");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ password: "sandi-baru-77" }));
  });

  test("the server's refusal (last admin) is shown in the dialog and nothing is lost", async () => {
    withUsers(mk(), { "PATCH /api/admin/users/1": () => jsonResponse({ detail: "Harus tersisa minimal satu admin aktif." }, 409) });
    const user = await open();
    const f = await manage(user, "Rani Wulandari");
    await user.selectOptions(f.getByLabelText("Peran"), "Anggota");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await user.click(within(await screen.findByRole("dialog", { name: /Kehilangan akses admin/ })).getByRole("button", { name: "Lanjutkan" }));
    expect(await f.findByRole("alert")).toHaveTextContent("Harus tersisa minimal satu admin aktif.");
    expect(f.getByLabelText("Peran")).toHaveValue("member");
  });

  test("demoting or deactivating yourself asks first, cancelling sends nothing", async () => {
    const calls = withUsers(mk(), { "PATCH /api/admin/users/1": () => jsonResponse(U({ role: "member" })) });
    const user = await open();
    const f = await manage(user, "Rani Wulandari");
    await user.selectOptions(f.getByLabelText("Peran"), "Anggota");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    const confirm = await screen.findByRole("dialog", { name: /Kehilangan akses admin/ });
    expect(confirm).toHaveTextContent(/kamu tidak akan bisa membuka halaman ini lagi/i);
    await user.click(within(confirm).getByRole("button", { name: "Batal" }));
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await user.click(within(await screen.findByRole("dialog", { name: /Kehilangan akses admin/ })).getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ role: "member" }));
  });

  test("changing only your own name needs no warning", async () => {
    const calls = withUsers(mk(), { "PATCH /api/admin/users/1": () => jsonResponse(U({ name: "Rani W." })) });
    const user = await open();
    const f = await manage(user, "Rani Wulandari");
    await user.clear(f.getByLabelText("Nama"));
    await user.type(f.getByLabelText("Nama"), "Rani W.");
    await user.click(f.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ name: "Rani W." }));
    expect(screen.queryByRole("dialog", { name: /Kehilangan akses admin/ })).not.toBeInTheDocument();
  });
});
