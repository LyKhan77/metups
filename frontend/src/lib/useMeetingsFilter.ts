"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FILTER, parseFilter, toSearchParams, type MeetingsFilter } from "./meetingsQuery";

const urlOf = (f: MeetingsFilter) => {
  const qs = toSearchParams(f).toString();
  return window.location.pathname + (qs ? `?${qs}` : "");
};

/**
 * Keadaan saringan halaman Rapat, bersumber dari URL. Dibaca setelah dipasang (bukan saat render) agar HTML dari server dan
 * klien sama; `null` sampai terbaca. Perubahan memakai History API langsung (Next menyelaraskannya) dan tombol kembali dipulihkan.
 */
export function useMeetingsFilter() {
  const [filter, setFilter] = useState<MeetingsFilter | null>(null);
  const latest = useRef<MeetingsFilter | null>(null);

  const apply = useCallback((next: MeetingsFilter) => {
    latest.current = next;
    setFilter(next);
  }, []);

  useEffect(() => {
    const read = () => apply(parseFilter(window.location.search));
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [apply]);

  /** Mengubah saringan. Halaman kembali ke 1 kecuali `page` ikut diubah. `replace` untuk perubahan yang tak perlu entri riwayat (mengetik). */
  const update = useCallback(
    (patch: Partial<MeetingsFilter>, mode: "push" | "replace" = "push") => {
      const next = { ...(latest.current ?? DEFAULT_FILTER), ...patch, page: patch.page ?? 1 };
      const url = urlOf(next);
      if (url === window.location.pathname + window.location.search) return;
      window.history[mode === "push" ? "pushState" : "replaceState"](null, "", url);
      apply(next);
    },
    [apply],
  );

  return { filter, update };
}
