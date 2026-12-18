import { setCurrentLocale } from "@/i18n/core";
import { groupByDay } from "@/lib/days";
import { formatDayLong, formatDuration, formatIdle, formatMeetingMeta, formatShortDate, weekdayShort } from "@/lib/dates";
import { formatBytes, formatProgressBytes } from "@/lib/format";
import { micMessage } from "@/lib/mic";
import { stageLabel } from "@/lib/stages";

beforeEach(() => setCurrentLocale("en"));
afterEach(() => setCurrentLocale("id"));

test("meeting dates and durations are written in English (still in Jakarta time)", () => {
  expect(formatMeetingMeta("2026-12-14T02:30:00Z", 4320)).toBe("Mon, 14 Dec · 09:30 · 1 h 12 min");
  expect(formatMeetingMeta("2026-05-20T05:00:00Z", null)).toBe("Wed, 20 May · 12:00");
  expect(formatDayLong("2026-12-16")).toBe("Wednesday, 16 Dec");
  expect(formatDayLong("2025-12-29", true)).toBe("Monday, 29 Dec 2025");
  expect(formatShortDate("2026-12-18")).toBe("18 Dec");
  expect(formatDuration(30)).toBe("< 1 min");
  expect(formatDuration(2880)).toBe("48 min");
  expect(formatDuration(3600)).toBe("1 h");
  expect(weekdayShort(0)).toBe("Mon");
  expect(weekdayShort(6)).toBe("Sun");
});

test("relative days read Today and Yesterday", () => {
  const at = (iso: string) => ({ started_at: iso });
  const groups = groupByDay([at("2026-12-16T03:00:00Z"), at("2026-12-15T03:00:00Z"), at("2026-12-14T03:00:00Z")], "2026-12-16");
  expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday", "Monday, 14 Dec"]);
});

test("idle times use the English singular and plural", () => {
  expect(formatIdle(10)).toBe("just now");
  expect(formatIdle(60)).toBe("1 minute ago");
  expect(formatIdle(12 * 60)).toBe("12 minutes ago");
  expect(formatIdle(3600)).toBe("1 hour ago");
  expect(formatIdle(2 * 3600)).toBe("2 hours ago");
  expect(formatIdle(86_400)).toBe("1 day ago");
  expect(formatIdle(3 * 86_400)).toBe("3 days ago");
});

test("sizes use a decimal point in English", () => {
  expect(formatBytes(1536)).toBe("1.5 KB");
  expect(formatProgressBytes(1024 * 1024, 4 * 1024 * 1024)).toBe("1.0 of 4.0 MB");
});

test("stage labels and microphone messages are English", () => {
  expect(stageLabel("transcribe")).toBe("Transcribing speech");
  expect(stageLabel(null)).toBe("Processing");
  expect(micMessage({ name: "NotAllowedError" })).toMatch(/^Microphone permission was denied/);
});
