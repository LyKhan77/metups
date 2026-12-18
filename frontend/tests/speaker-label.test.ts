import { setCurrentLocale } from "@/i18n/core";
import { clusterName, localizeSpeaker } from "@/lib/clusters";
import type { ClusterDto } from "@/lib/types";

afterEach(() => setCurrentLocale("id"));

const cluster = (over: Partial<ClusterDto>): ClusterDto => ({ id: 1, label: "Pembicara 2", user_id: null, user_name: null, match_score: null, ...over }) as ClusterDto;

test("the default speaker label is data stored in Indonesian; it is shown in the language of the screen", () => {
  expect(localizeSpeaker("Pembicara 2")).toBe("Pembicara 2");
  expect(localizeSpeaker("Pembicara ?")).toBe("Pembicara ?");
  setCurrentLocale("en");
  expect(localizeSpeaker("Pembicara 2")).toBe("Speaker 2");
  expect(localizeSpeaker("Pembicara ?")).toBe("Speaker ?");
});

test("names people typed or enrolled are never changed", () => {
  setCurrentLocale("en");
  expect(localizeSpeaker("Budi")).toBe("Budi");
  expect(localizeSpeaker("Pembicara Tamu")).toBe("Pembicara Tamu"); // bukan label bawaan: nomor tak ada
  expect(clusterName(cluster({ user_name: "Rani Wulandari" }))).toBe("Rani Wulandari");
  expect(clusterName(cluster({ label: "Tamu dari Fendi" }))).toBe("Tamu dari Fendi");
  expect(clusterName(cluster({ label: "Pembicara 3" }))).toBe("Speaker 3");
});
