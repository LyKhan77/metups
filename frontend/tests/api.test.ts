import * as navigation from "@/lib/navigation";
import { ApiError, apiFetch, apiFetchWithTotal, setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

function mockFetch(...responses: Response[]) {
  const spy = vi.spyOn(globalThis, "fetch");
  for (const r of responses) spy.mockResolvedValueOnce(r);
  return spy;
}
const lastInit = (spy: ReturnType<typeof mockFetch>) => spy.mock.calls.at(-1)![1] as RequestInit;
const headerOf = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

beforeEach(() => {
  setCsrfToken(null);
  vi.spyOn(navigation, "goto").mockImplementation(() => {});
});

test("apiFetch prefixes /api, includes cookies and parses json", async () => {
  const spy = mockFetch(jsonResponse({ ok: 1 }));
  expect(await apiFetch<{ ok: number }>("/x")).toEqual({ ok: 1 });
  expect(spy.mock.calls[0][0]).toBe("/api/x");
  expect(lastInit(spy).credentials).toBe("same-origin");
});

test("apiFetch sends csrf header on POST only", async () => {
  setCsrfToken("tok");
  const spy = mockFetch(jsonResponse({}), jsonResponse({}));
  await apiFetch("/x", { method: "POST" });
  expect(headerOf(lastInit(spy), "X-CSRF-Token")).toBe("tok");
  await apiFetch("/y");
  expect(headerOf(lastInit(spy), "X-CSRF-Token")).toBeNull();
});

test("apiFetch fetches the csrf token from /me when it has none (page reload)", async () => {
  const spy = mockFetch(jsonResponse({ csrf_token: "dari-me" }), jsonResponse({}));
  await apiFetch("/x", { method: "PATCH" });
  expect(spy.mock.calls[0][0]).toBe("/api/me");
  expect(headerOf(lastInit(spy), "X-CSRF-Token")).toBe("dari-me");
});

test("json option serialises the body and sets content-type", async () => {
  setCsrfToken("tok");
  const spy = mockFetch(jsonResponse({}));
  await apiFetch("/x", { method: "POST", json: { a: 1 } });
  expect(lastInit(spy).body).toBe('{"a":1}');
  expect(headerOf(lastInit(spy), "Content-Type")).toBe("application/json");
});

test("204 returns undefined", async () => {
  setCsrfToken("tok");
  mockFetch(jsonResponse(null, 204));
  expect(await apiFetch("/x", { method: "POST" })).toBeUndefined();
});

test("401 redirects to login and remembers page", async () => {
  window.history.pushState({}, "", "/meetings/3?tab=transkrip");
  mockFetch(jsonResponse({ detail: "Silakan masuk terlebih dahulu." }, 401));
  await expect(apiFetch("/me")).rejects.toThrow(ApiError);
  expect(sessionStorage.getItem("returnTo")).toBe("/meetings/3?tab=transkrip");
  expect(navigation.goto).toHaveBeenCalledWith("/login");
});

test("401 on the login page is a normal error: no redirect loop, nothing remembered", async () => {
  window.history.pushState({}, "", "/login");
  mockFetch(jsonResponse({ detail: "Email atau kata sandi salah." }, 401));
  await expect(apiFetch("/auth/login", { method: "POST", json: {} })).rejects.toMatchObject({
    status: 401,
    detail: "Email atau kata sandi salah.",
  });
  expect(navigation.goto).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("returnTo")).toBeNull();
});

test("ApiError carries status and the server's Indonesian detail", async () => {
  mockFetch(jsonResponse({ detail: "Rapat tidak ditemukan." }, 404));
  await expect(apiFetch("/meetings/9")).rejects.toMatchObject({ status: 404, detail: "Rapat tidak ditemukan." });
});

test("validation errors (422 list) become a readable message", async () => {
  mockFetch(jsonResponse({ detail: [{ msg: "String should have at least 8 characters" }] }, 422));
  await expect(apiFetch("/x")).rejects.toMatchObject({ status: 422, detail: "Data yang dikirim tidak valid." });
});

test("network failure becomes ApiError(0) with a recoverable message", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await expect(apiFetch("/x")).rejects.toMatchObject({ status: 0, detail: expect.stringContaining("Periksa koneksi") });
});

test("non-json error body falls back to a generic message", async () => {
  mockFetch(new Response("<html>Bad gateway</html>", { status: 502 }));
  await expect(apiFetch("/x")).rejects.toMatchObject({ status: 502, detail: "Terjadi kesalahan pada server (502)." });
});

test("apiFetchWithTotal returns the body and the X-Total-Count header as a number", async () => {
  const res = new Response(JSON.stringify([{ id: 1 }]), { headers: { "content-type": "application/json", "X-Total-Count": "48" } });
  const spy = mockFetch(res);
  expect(await apiFetchWithTotal<{ id: number }[]>("/meetings?limit=1")).toEqual({ data: [{ id: 1 }], total: 48 });
  expect(spy.mock.calls[0][0]).toBe("/api/meetings?limit=1");
});

test.each([[null], [""], ["abc"], ["-3"], ["1.5"]])("apiFetchWithTotal gives total null for a missing or bad header (%s)", async (value) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (value !== null) headers["X-Total-Count"] = value;
  mockFetch(new Response("[]", { headers }));
  expect((await apiFetchWithTotal("/x")).total).toBeNull();
});

test("apiFetchWithTotal raises the same ApiError as apiFetch and still handles an expired session", async () => {
  mockFetch(jsonResponse({ detail: "Sesi habis." }, 401));
  await expect(apiFetchWithTotal("/x")).rejects.toMatchObject({ status: 401, detail: "Sesi habis." });
  expect(navigation.goto).toHaveBeenCalledWith("/login");
});
