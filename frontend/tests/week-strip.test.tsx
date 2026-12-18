import { render, screen, within } from "@testing-library/react";
import WeekStrip from "@/components/WeekStrip";
import { countByDay } from "@/lib/days";

const strip = () => within(screen.getByRole("region", { name: "Minggu ini" }));

describe("WeekStrip", () => {
  test("shows Monday to Sunday of the week that holds today, each a link to that day's meetings", () => {
    render(<WeekStrip today="2026-12-16" counts={{}} />);
    const links = strip().getAllByRole("link");
    expect(links).toHaveLength(7);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      ["14", "15", "16", "17", "18", "19", "20"].map((d) => `/meetings?from=2026-12-${d}&to=2026-12-${d}`),
    );
    expect(links.map((a) => a.firstElementChild?.textContent)).toEqual(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]);
  });

  test("today is marked as the current date and the rest are not", () => {
    render(<WeekStrip today="2026-12-16" counts={{}} />);
    const current = strip().getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "date");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/meetings?from=2026-12-16&to=2026-12-16");
  });

  test("the meeting count is shown per day, nothing visible for an empty day, and the accessible name says it all", () => {
    render(<WeekStrip today="2026-12-16" counts={{ "2026-12-14": 2, "2026-12-15": 1 }} />);
    const mon = strip().getByRole("link", { name: "Senin, 14 Des, 2 rapat" });
    expect(mon).toHaveTextContent("2");
    expect(strip().getByRole("link", { name: "Selasa, 15 Des, 1 rapat" })).toBeInTheDocument();
    expect(strip().getByRole("link", { name: "Rabu, 16 Des, hari ini, tidak ada rapat" })).toBeInTheDocument();
    expect(strip().getByRole("link", { name: "Kamis, 17 Des, tidak ada rapat" })).toBeInTheDocument();
    expect(within(strip().getByRole("link", { name: /^Kamis/ })).queryByText(/\d rapat/)).not.toBeInTheDocument();
  });

  test.each([
    ["2026-12-20", "Senin, 14 Des"], // Minggu masih minggu yang sama
    ["2026-12-21", "Senin, 21 Des"],
    ["2027-01-01", "Senin, 28 Des"], // melintasi tahun
  ])("on %s the week starts on %s", (today, first) => {
    render(<WeekStrip today={today} counts={{}} />);
    expect(strip().getAllByRole("link")[0]).toHaveAccessibleName(new RegExp(`^${first}`));
  });
});

// axe (label-content-name-mismatch, WCAG 2.5.3): tautan yang punya aria-label harus memuat teks yang terlihat ("Sen 14"); nama dari isi
// tak punya masalah itu, jadi nama lengkap dibawa teks sr-only dan teks hiasan disembunyikan dari pembaca layar.
test("day links are named from their content, not from an aria-label that would drop the visible text", () => {
  render(<WeekStrip today="2026-12-16" counts={{ "2026-12-14": 2 }} />);
  for (const link of strip().getAllByRole("link")) {
    expect(link).not.toHaveAttribute("aria-label");
    expect(link.querySelector(".sr-only")).not.toBeNull();
  }
  expect(strip().getByRole("link", { name: "Senin, 14 Des, 2 rapat" })).toBeInTheDocument();
});

describe("countByDay", () => {
  test("counts meetings per Jakarta calendar day", () => {
    expect(
      countByDay([
        { started_at: "2026-12-14T02:00:00Z" },
        { started_at: "2026-12-14T09:00:00Z" },
        { started_at: "2026-12-14T17:30:00Z" }, // sudah Selasa 00:30 WIB
        { started_at: "2026-12-16T03:00:00Z" },
      ]),
    ).toEqual({ "2026-12-14": 2, "2026-12-15": 1, "2026-12-16": 1 });
    expect(countByDay([])).toEqual({});
  });
});
