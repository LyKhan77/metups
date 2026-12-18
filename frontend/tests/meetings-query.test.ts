import { DEFAULT_FILTER, PAGE_SIZE, hasActiveFilter, parseFilter, toApiQuery, toSearchParams, type MeetingsFilter } from "@/lib/meetingsQuery";

const f = (over: Partial<MeetingsFilter> = {}): MeetingsFilter => ({ ...DEFAULT_FILTER, ...over });
const search = (x: MeetingsFilter) => toSearchParams(x).toString();

describe("parseFilter", () => {
  test("an empty URL gives the defaults", () => {
    expect(parseFilter("")).toEqual(DEFAULT_FILTER);
    expect(DEFAULT_FILTER).toMatchObject({ q: "", status: [], mine: false, review: false, from: null, to: null, participant: null, sort: "date", order: "desc", page: 1 });
  });

  test("reads every field, with repeated status values", () => {
    const got = parseFilter("q=anggaran&status=done&status=failed&mine=1&review=1&from=2026-12-01&to=2026-12-15&participant=7&sort=title&order=asc&page=3");
    expect(got).toEqual({ q: "anggaran", status: ["done", "failed"], mine: true, review: true, from: "2026-12-01", to: "2026-12-15", participant: 7, sort: "title", order: "asc", page: 3 });
  });

  test("accepts a URLSearchParams and a leading question mark", () => {
    expect(parseFilter(new URLSearchParams("q=a")).q).toBe("a");
    expect(parseFilter("?q=a").q).toBe("a");
  });

  test.each([
    ["status=bukan&status=done", { status: ["done"] }],
    ["status=done&status=done", { status: ["done"] }],
    ["sort=warna", { sort: "date" }],
    ["order=miring", { order: "desc" }],
    ["page=0", { page: 1 }],
    ["page=-4", { page: 1 }],
    ["page=abc", { page: 1 }],
    ["page=2.5", { page: 1 }],
    ["page=99999999", { page: 1 }],
    ["participant=abc", { participant: null }],
    ["participant=0", { participant: null }],
    ["from=kemarin", { from: null }],
    ["to=2026-02-30", { to: null }],
    ["from=2026-12-15&to=2026-12-01", { from: "2026-12-15", to: null }],
    ["mine=ya", { mine: false }],
  ])("ignores invalid value %s", (qs, expected) => {
    expect(parseFilter(qs)).toMatchObject(expected);
  });

  test("trims the search text and caps it at the server limit of 200 characters", () => {
    expect(parseFilter("q=%20%20halo%20%20").q).toBe("halo");
    expect(parseFilter(`q=${"x".repeat(300)}`).q).toHaveLength(200);
  });
});

describe("toSearchParams", () => {
  test("defaults are left out so the plain page keeps a clean URL", () => {
    expect(search(DEFAULT_FILTER)).toBe("");
    expect(search(f({ page: 1, order: "desc", sort: "date" }))).toBe("");
  });

  test("writes only what differs from the defaults", () => {
    expect(search(f({ q: "rilis", mine: true }))).toBe("q=rilis&mine=1");
    expect(search(f({ status: ["done", "failed"], page: 2 }))).toBe("status=done&status=failed&page=2");
    expect(search(f({ sort: "duration", order: "asc" }))).toBe("sort=duration&order=asc");
  });

  test.each([
    f({ q: "a b & c%" }),
    f({ status: ["queued", "processing"], mine: true, review: true, from: "2026-12-01", to: "2026-12-31", participant: 4, sort: "status", order: "asc", page: 5 }),
  ])("round-trips through parseFilter", (filter) => {
    expect(parseFilter(search(filter))).toEqual(filter);
  });
});

describe("toApiQuery", () => {
  test("always carries limit and offset for the page", () => {
    expect(toApiQuery(DEFAULT_FILTER)).toBe(`limit=${PAGE_SIZE}&offset=0`);
    expect(toApiQuery(f({ page: 3 }))).toBe(`limit=${PAGE_SIZE}&offset=${PAGE_SIZE * 2}`);
  });

  test("maps the filter onto the API parameters", () => {
    const qs = new URLSearchParams(toApiQuery(f({ q: "dana", status: ["done", "failed"], mine: true, review: true, from: "2026-12-01", to: "2026-12-15", participant: 9, sort: "title", order: "asc" })));
    expect(qs.get("q")).toBe("dana");
    expect(qs.getAll("status")).toEqual(["done", "failed"]);
    expect(qs.get("mine")).toBe("true");
    expect(qs.get("review")).toBe("true");
    expect(qs.get("from")).toBe("2026-12-01");
    expect(qs.get("to")).toBe("2026-12-15");
    expect(qs.get("participant_id")).toBe("9");
    expect(qs.get("sort")).toBe("title");
    expect(qs.get("order")).toBe("asc");
  });

  test("leaves out parameters that are at their default so the server defaults apply", () => {
    const qs = new URLSearchParams(toApiQuery(DEFAULT_FILTER));
    expect([...qs.keys()].sort()).toEqual(["limit", "offset"]);
  });
});

describe("hasActiveFilter", () => {
  test("is false for the defaults and for a non-first page or other sort alone", () => {
    expect(hasActiveFilter(DEFAULT_FILTER)).toBe(false);
    expect(hasActiveFilter(f({ page: 3, sort: "title", order: "asc" }))).toBe(false);
  });

  test.each([[{ q: "x" }], [{ status: ["done"] as const }], [{ mine: true }], [{ review: true }], [{ from: "2026-12-01" }], [{ participant: 2 }]])("is true for %j", (over) => {
    expect(hasActiveFilter(f(over as Partial<MeetingsFilter>))).toBe(true);
  });
});
