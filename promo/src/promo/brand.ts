/** Semua teks produk yang tampil di video. Setiap klaim ada buktinya di docs/promo/STORYBOARD.md (daftar klaim). */
export const BRAND = {
  name: "metups",
  tagline: "Self-hosted meeting memory.",
  problems: ["Who said that?", "What did we decide?", "Did anyone write it down?"],
  chips: ["Open source · MIT", "Runs on your hardware", "Bring your own model"],
  feedback: { label: "Send feedback", line: "Tell me what you think.", handle: "@kahn_ly", url: "x.com/kahn_ly", avatar: "kahn_ly.jpg" },
  repo: { url: "github.com/LyKhan77/metups" },
  credit: "Music & voice: ElevenLabs",
} as const;
