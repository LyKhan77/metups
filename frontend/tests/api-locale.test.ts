import { setCurrentLocale } from "@/i18n/core";
import { apiFetch, apiStream, apiUpload, setCsrfToken } from "@/lib/api";
import { FakeXhr, jsonResponse } from "./helpers";

beforeEach(() => {
  setCsrfToken("tok");
  FakeXhr.instances = [];
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
});
afterEach(() => {
  setCurrentLocale("id");
  vi.unstubAllGlobals();
});

const sentLanguage = (spy: ReturnType<typeof vi.spyOn>) => ((spy.mock.calls[0][1] as RequestInit).headers as Headers).get("Accept-Language");

test("every request tells the server which language the screen is in, so errors come back in it", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  await apiFetch("/me");
  expect(sentLanguage(spy)).toBe("id");
  spy.mockClear();
  setCurrentLocale("en");
  await apiFetch("/meetings", { method: "POST", json: { title: "x" } });
  expect(sentLanguage(spy)).toBe("en");
});

test("the streaming request carries the language too", async () => {
  setCurrentLocale("en");
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 200 }));
  await apiStream("/chat/sessions/1/messages", { content: "hi" });
  expect(sentLanguage(spy)).toBe("en");
});

test("the upload request carries the language too", () => {
  setCurrentLocale("en");
  void apiUpload("/meetings/1/audio", new File(["x"], "a.wav")).catch(() => undefined);
  return vi.waitFor(() => expect(FakeXhr.last.headers["Accept-Language"]).toBe("en"));
});
