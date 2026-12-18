import { formatIdle, jakartaLocalToIso, nowInJakartaLocal, addDays, datePresets, dayOf, formatDayLong, formatMeetingTime, weekOf } from "@/lib/dates";
import { groupByDay } from "@/lib/days";

test("nowInJakartaLocal gives wall-clock time in Jakarta, minute precision", () => {
  expect(nowInJakartaLocal(new Date("2026-12-14T02:30:45Z"))).toBe("2026-12-14T09:30");
});

test("nowInJakartaLocal crosses midnight in Jakarta, not UTC", () => {
  expect(nowInJakartaLocal(new Date("2026-12-14T17:30:00Z"))).toBe("2026-12-15T00:30");
});

test("jakartaLocalToIso attaches the +07:00 offset", () => {
  expect(jakartaLocalToIso("2026-12-14T09:30")).toBe("2026-12-14T09:30:00+07:00");
});

test("jakartaLocalToIso round-trips with nowInJakartaLocal", () => {
  const now = new Date("2026-12-14T17:30:00Z");
  expect(new Date(jakartaLocalToIso(nowInJakartaLocal(now))).toISOString()).toBe("2026-12-14T17:30:00.000Z");
});

describe("kalender untuk saringan tanggal", () => {
  test.each([
    ["2026-12-16", -6, "2026-12-10"],
    ["2026-12-03", -6, "2026-11-27"],
    ["2026-01-02", -6, "2025-12-27"],
    ["2026-03-01", -1, "2026-02-28"],
    ["2028-03-01", -1, "2028-02-29"],
    ["2026-12-30", 3, "2027-01-02"],
  ])("addDays(%s, %i) = %s", (ymd, n, expected) => {
    expect(addDays(ymd, n)).toBe(expected);
  });

  test("presets are inclusive ranges ending today", () => {
    expect(datePresets("2026-12-16")).toEqual({
      "7d": { from: "2026-12-10", to: "2026-12-16" },
      "30d": { from: "2026-11-17", to: "2026-12-16" },
      month: { from: "2026-12-01", to: "2026-12-16" },
    });
  });
});

describe("hari kalender Jakarta", () => {
  test.each([
    ["2026-12-14T07:00:00Z", "2026-12-14"],
    ["2026-12-14T16:59:59Z", "2026-12-14"],
    ["2026-12-14T17:00:00Z", "2026-12-15"], // 00:00 WIB
    ["2026-12-31T20:00:00Z", "2027-01-01"],
  ])("dayOf(%s) = %s", (iso, ymd) => {
    expect(dayOf(iso)).toBe(ymd);
  });

  test.each([
    ["2026-12-16", "Rabu, 16 Des"],
    ["2026-12-14", "Senin, 14 Des"],
    ["2026-12-20", "Minggu, 20 Des"],
    ["2026-05-02", "Sabtu, 2 Mei"],
    ["2026-03-05", "Kamis, 5 Mar"],
    ["2026-08-07", "Jumat, 7 Agu"],
    ["2026-12-15", "Selasa, 15 Des"],
  ])("formatDayLong(%s) = %s", (ymd, text) => {
    expect(formatDayLong(ymd)).toBe(text);
  });

  test("formatDayLong adds the year on request", () => {
    expect(formatDayLong("2025-12-29", true)).toBe("Senin, 29 Des 2025");
  });

  test.each([
    ["2026-12-16", "2026-12-14"], // Rabu
    ["2026-12-14", "2026-12-14"], // Senin
    ["2026-12-20", "2026-12-14"], // Minggu masuk minggu yang sama
    ["2026-12-21", "2026-12-21"],
    ["2027-01-01", "2026-12-28"], // melewati pergantian tahun
  ])("weekOf(%s) starts on Monday %s and has seven days", (today, monday) => {
    const week = weekOf(today);
    expect(week).toHaveLength(7);
    expect(week[0]).toBe(monday);
    expect(week[6]).toBe(addDays(monday, 6));
    expect(week).toContain(today);
  });

  test("formatMeetingTime is the clock time plus duration, in Jakarta", () => {
    expect(formatMeetingTime("2026-12-14T07:00:00Z", 2880)).toBe("14:00 · 48 mnt");
    expect(formatMeetingTime("2026-12-14T07:00:00Z", null)).toBe("14:00");
    expect(formatMeetingTime("2026-12-14T17:30:00Z", 600)).toBe("00:30 · 10 mnt");
  });
});

describe("groupByDay", () => {
  const at = (iso: string, id = 1) => ({ id, started_at: iso });
  const TODAY = "2026-12-16";

  test("groups consecutive meetings by Jakarta day and labels today, yesterday and other days", () => {
    const groups = groupByDay(
      [at("2026-12-16T03:00:00Z", 1), at("2026-12-15T07:00:00Z", 2), at("2026-12-14T07:00:00Z", 3), at("2026-12-14T02:00:00Z", 4), at("2026-12-11T09:00:00Z", 5)],
      TODAY,
    );
    expect(groups.map((g) => [g.ymd, g.label, g.meta, g.items.map((i) => i.id)])).toEqual([
      ["2026-12-16", "Hari ini", "Rabu, 16 Des", [1]],
      ["2026-12-15", "Kemarin", "Selasa, 15 Des", [2]],
      ["2026-12-14", "Senin, 14 Des", "", [3, 4]],
      ["2026-12-11", "Jumat, 11 Des", "", [5]],
    ]);
  });

  test("a late-night UTC meeting belongs to the next local day", () => {
    expect(groupByDay([at("2026-12-15T17:30:00Z")], TODAY)[0]).toMatchObject({ ymd: "2026-12-16", label: "Hari ini" });
  });

  test("a day from another year carries the year", () => {
    expect(groupByDay([at("2025-12-29T03:00:00Z")], TODAY)[0].label).toBe("Senin, 29 Des 2025");
  });

  test("an empty list gives no groups, and the order of the input is kept even if days repeat later", () => {
    expect(groupByDay([], TODAY)).toEqual([]);
    const groups = groupByDay([at("2026-12-14T07:00:00Z", 1), at("2026-12-11T07:00:00Z", 2), at("2026-12-14T02:00:00Z", 3)], TODAY);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([[1, 3], [2]]);
  });
});

describe("formatIdle", () => {
  test.each([
    [5, "baru saja"],
    [59.9, "baru saja"],
    [720, "12 menit lalu"],
    [3540, "59 menit lalu"],
    [7200, "2 jam lalu"],
    [86_399, "23 jam lalu"],
    [86_400 * 3, "3 hari lalu"],
    [-5, "baru saja"], // tak pernah "-5 detik lalu"
  ])("%s detik -> %s", (seconds, expected) => {
    expect(formatIdle(seconds)).toBe(expected);
  });
});
