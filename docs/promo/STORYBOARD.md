# Video promo Metups: storyboard (menunggu persetujuan)

Dibuat 2026-12-18 dengan alur skill `app-promo-video`. Belum ada kode video; yang bisa diubah murah sekarang adalah teks, urutan, dan musik.

## 1. Ringkasan

| | Master | Potongan vertikal |
|---|---|---|
| Rasio | 16:9, 1920×1080, 60 fps | 9:16, 1080×1920, 60 fps |
| Untuk | X (bingkai pertama = thumbnail) | Instagram Reels dan TikTok |
| Panjang | ±52 detik | ±28,5 detik |
| Suara | narasi English (ElevenLabs), musik, SFX; semua klaim juga tertulis di layar karena X dan Instagram sering diputar tanpa suara | sama |
| Bahasa layar | English | English |

Gaya: ruang dengar gelap Metups (kanvas `#101012`, gading `#efe9dc`, aura merah muda sampai jingga, warna pembicara), Instrument Serif hanya untuk kalimat hook dan judul, Inter Tight untuk yang lain. Motif: **cincin** (tanda Metups). Setiap pergantian bab adalah cincin yang menyedot isi layar ke dalam dirinya (seperti Comi memampat menjadi orb), lalu membuka bab berikutnya dari titiknya.

## 2. Daftar klaim (semua yang tertulis atau diucapkan di video)

| Klaim di video | Bukti | Catatan |
|---|---|---|
| Whisper berjalan di perangkatmu sendiri (CPU atau GPU NVIDIA) | README paragraf 1 dan butir 1; `backend/src/metups/providers/whisper.py` | |
| Bahasa terdeteksi otomatis, Indonesia atau English | `whisper.py:22` `pick_language` | hanya dua bahasa; satu bahasa per rapat |
| Ringkasan: tiap keputusan dan tugas menunjuk kalimat sumbernya; tanpa sumber dibuang | `backend/src/metups/services/summary.py:86` `validate_summary`, README butir 2 | "No source, no claim" |
| Suara dikenali hanya dengan persetujuan; voice print tersimpan di server sendiri, bisa dihapus | `api/routers/voice.py:25-31` (`consent`), README butir 3 | butuh image dengan pyannote dan token Hugging Face |
| Comi menjawab dari rapat yang kamu hadiri, dengan kutipan, dan bilang bila datanya tidak ada | `services/assistant/agent.py`, README butir 4 | |
| Audio tidak keluar dari servermu | README paragraf 1 | yang bisa keluar hanya teks transkrip ke LLM yang kamu pilih; narasi tidak boleh bilang "tidak ada data keluar" |
| Pakai LLM sendiri (endpoint kompatibel OpenAI) | README butir 5 | tanpa logo merek penyedia, hanya teks "your own model" |
| Lisensi MIT | `LICENSE` | |
| Dua bahasa antarmuka (Indonesia, English) | README butir 6 | opsional, dipakai di layar akhir |

Tidak dipakai: angka akurasi (WER), "real-time", "cloud-free" (LLM bisa di cloud), dan nama atau logo kompetitor.

## 3. Storyboard master 16:9 (±52 dtk)

SFX diminta lewat ElevenLabs Sound Effects; musik lewat ElevenLabs Music dengan *composition plan* yang bagian-bagiannya mengikuti tabel ini; narasi lewat ElevenLabs TTS.

| Waktu | Bab | Di layar (pemicu, perubahan, bukti) | VFX | Teks di layar | Narasi (English) | SFX | Musik |
|---|---|---|---|---|---|---|---|
| 0,0–2,6 | Hook | Tiga pertanyaan berkedip cepat di kanvas gelap, tiap kali diiringi satu notifikasi | gangguan RGB (chromatic aberration), kilat huruf, getar kamera kecil | "Who said that?" · "What did we decide?" · "Did anyone write it down?" | "Who said that? What did we decide? Did anyone write it down?" | dengung ruang rapat, suara bertumpuk, tiga *ping* | ketegangan, satu denyut rendah |
| 2,6–5,0 | Reveal | Ketiga baris tersedot ke satu titik, titik menggambar cincin satu putaran dan duduk di takiknya (animasi logo B); nama muncul | ledakan cahaya aura dari titik, partikel debu tertarik ke dalam, vignette | **metups** · "Self-hosted meeting memory." | "Meet Metups." | *impact* rendah di 2,6 dtk, desir cincin | hantaman pertama (produk muncul tepat di sini), pulsa mulai |
| 5,0–11,0 | 01 Record | Halaman "Record meeting": kursor menekan tombol Rekam beraura, timer berjalan, gelombang suara tumbuh; chip "Upload a file" menyusul | denyut aura merah muda ke jingga di tombol, parallax panel (kemiringan 3D halus) | **Record or upload.** · "Right from your browser." | "Record in your browser, or drop in a file." | klik, bunyi mulai merekam, gelombang | grup pulsa masuk |
| 11,0–18,0 | 02 Transcribe | Gelombang suara berubah menjadi baris teks yang mengalir kata per kata; chip bahasa berganti "Indonesian" lalu "English (auto-detected)"; lencana "large-v3-turbo · your GPU" | gelombang→huruf (morph), kilau di kata baru, ketikan | **Transcribed on your hardware.** · "Whisper detects English or Indonesian by itself." | "Whisper runs on your own hardware, and detects English or Indonesian by itself." | detak ketikan halus, desir ganti bahasa | garis bas masuk |
| 18,0–25,0 | 03 Speakers | Garis waktu terbelah menjadi tiga warna pembicara; avatar berinisial muncul dengan nama; panel kecil "Voice prints stay on your server. Consent first." | pita warna mengalir, lencana nama mengunci dengan sentakan | **Names on every line.** · "Voices matched with consent, stored only on your server." | "It learns your team's voices, with their consent, and puts a name on every line." | desir pemisahan, klik tiap nama | lapisan arpeggio terang |
| 25,0–34,0 | 04 Cited recap | Kartu ringkasan: Decisions, Action items, Open questions; tiap butir punya chip `[S12]`; kursor menekan satu chip, pemutar melompat, kalimat sumber menyala merah muda | halo di kalimat sumber, garis cahaya dari chip ke transkrip, zoom masuk ke kutipan | **Every claim cites its source.** · "No source, no claim." | "Every decision and task points to the exact sentence it came from. No source, no claim." | klik chip, gesekan audio, *pop* sorotan | puncak musik, melodi penuh |
| 34,0–42,0 | 05 Ask Comi | Pertanyaan diketik; Comi memampat menjadi orb, berpikir, jawaban mengalir dengan kutipan; pertanyaan kedua tanpa data: mata Comi menyipit, "I couldn't find that in your meetings." | orb berputar dengan partikel spiral (VFX Comi), gelombang gravitasi, aura meredup di jawaban "tidak ketemu" | **Ask Comi.** · "Answers from the meetings you attended, or an honest "not found."" | "Ask Comi what was decided. It answers from meetings you attended, with sources, and tells you when it doesn't know." | denyut orb, desir spiral, nada turun lembut saat tidak ketemu | musik meredup ke pad kosmik, lalu naik lagi |
| 42,0–48,0 | 06 Yours | Gelombang audio masuk ke cincin yang tertutup rapat; tiga chip muncul satu per satu; satu panel menampilkan pemilih penyedia model (tanpa logo) | cincin berkilau, kunci mengunci (klik logam) | **Yours to run.** · "Audio stays on your server." · "Bring your own model." · "MIT licensed." | "Self-hosted. Your audio stays on your server. Bring your own model. MIT licensed." | klik kunci, denting lembut | resolusi, akor hangat |
| 48,0–52,0 | CTA | Tanda B beranimasi penuh di tengah, nama, tagline; bingkai terakhir statis dan terbaca (jadi sampul) | cincin menyala sekali, bintang berdebu | **metups** · "Self-hosted meeting memory." · `[URL atau handle: dari Lee]` · "Music: ElevenLabs" | (hening sejenak, lalu satu kata) "Metups." | denting akhir | ekor musik, berhenti di 52,0 |

## 4. Potongan vertikal 9:16 (±28,5 dtk)

Judul dan teks di zona aman (x 60–960, y 220–1500). Hook, reveal, dan bab dipersingkat; bab diberi nomor ulang.

| Waktu | Bab | Isi | Narasi |
|---|---|---|---|
| 0,0–3,0 | Hook | tiga pertanyaan, lebih cepat, satu per baris besar | "Who said that? What did we decide? Did anyone write it down?" |
| 3,0–5,5 | Reveal | tersedot ke cincin, logo B, nama | "Meet Metups." |
| 5,5–10,5 | 01 Record + transcribe | tombol Rekam lalu gelombang menjadi teks, chip bahasa | "Record it. Whisper transcribes it on your own hardware, in English or Indonesian." |
| 10,5–17,0 | 02 Cited recap | kartu ringkasan, ketuk chip `[S12]`, kalimat sumber menyala | "Every decision and task points to the sentence it came from. No source, no claim." |
| 17,0–23,5 | 03 Ask Comi | pertanyaan, orb, jawaban berkutip, satu "not found" jujur | "Ask Comi. It answers with sources, or says it doesn't know." |
| 23,5–28,5 | Outro | "Audio stays on your server. MIT licensed." lalu tanda B dan nama, bingkai statis | "Self-hosted. Yours. Metups." |

Bab Speakers tidak masuk potongan vertikal (ia paling bergantung pada pyannote); keduanya tetap satu cerita.

## 5. Audio (ElevenLabs, atas permintaan pemilik)

- **Musik** (`/v1/music`, instrumental, tanpa vokal): elektronik sinematik gelap-hangat, ±96 BPM, bas dalam, sintetis analog berdenyut, nuansa kosmik yang sejalan dengan Comi si lubang hitam; bagian-bagian: ketegangan (0–2,6), hantaman produk (2,6), groove pulsa (5–25), puncak terang (25–34), pad kosmik (34–42), resolusi (42–52). Dua penyusunan: ±52 dtk dan ±28,5 dtk, supaya masing-masing punya struktur sendiri.
- **SFX** (`/v1/sound-generation`, 0,5–3 dtk): dengung ruang rapat, tiga *ping*, *impact* rendah, desir cincin, klik UI, bunyi mulai rekam, ketikan halus, desir pemisahan, *pop* sorotan, gesekan audio, denyut orb, nada turun lembut, klik kunci, denting akhir.
- **Narasi**: model ElevenLabs terbaru yang tersedia untuk akunmu. Calon suara (semua premade): **Brian** (dalam, hangat, bernada meyakinkan, usulan saya), **Sarah** (dewasa, tenang, percaya diri), **River** (santai, netral). Saya buat uji dengar satu kalimat hook untuk ketiganya sebelum memilih.
- **Campuran**: narasi di atas, musik turun (ducking) saat bicara, SFX menempel pada kejadian di layar. Hasil audio di `promo/audio/` tidak ikut git.
- **Lisensi**: musik dan suara dihasilkan lewat akun ElevenLabs-mu; hak komersialnya mengikuti paket akunmu. Pastikan paketmu mengizinkan pemakaian komersial sebelum memposting. Kredit "Music: ElevenLabs" tertulis di bingkai akhir.

## 6. Bahan produk yang harus nyata

Layar di video adalah UI tiruan di Remotion yang memakai token desain, label, dan data asli (teks transkrip, ringkasan, kutipan, dan jawaban Comi **dari keluaran pipeline sungguhan**), supaya yang ditunjukkan benar-benar yang dilakukan aplikasi.

1. **Tumpukan Docker nyata** (sedang dibangun dan dinyalakan) memproses skenario sintetis `rapat-tiga-orang` (suara TTS tiga pembicara, aman ditayangkan) dengan `large-v3-turbo` di GPU dan model LLM-mu. Hasilnya disimpan sebagai paket demo (`pg_dump` dan audio) di `temp/promo-data/`, di luar git.
2. **Pemisahan pembicara membutuhkan image dengan pyannote** (`--extra pyannote`, torch, lebih besar, token Hugging Face dari `.env` masuk ke kontainer di mesinmu sendiri). Tanpanya seluruh rekaman dianggap satu pembicara dan bab "Speakers" tidak boleh ditampilkan. Ini juga menutup butir "bukti runtime image pyannote" yang masih terbuka. Usul saya: bangun varian itu (lama, ±15 sampai 30 menit pertama kali).
3. Nama pembicara di layar memakai nama rekaan yang wajar (mis. Rani, Dimas, Sari), bukan orang sungguhan. Rapat 51 sampai 54 (suara orang nyata) tidak dipakai.

## 7. Rencana kerja

1. Persetujuan storyboard ini (kamu).
2. Paket demo dari Docker (butuh keputusan pyannote di atas).
3. Proyek Remotion di `promo/` dari template skill; satu adegan per bab; `timeline.ts` untuk dua rasio.
4. Pembuatan audio (skrip `promo/scripts/gen-audio.mjs`, kunci dari `.env`, tidak pernah dicetak).
5. QA visual lewat lembar kontak (`stills.cjs`) di kedua rasio, tiap bab pada ±30 persen dan ±70 persen; sinkron ke *onset* musik.
6. Render: `promo/out/metups-16x9.mp4` dan `metups-9x16.mp4` (H.264, CRF 18), verifikasi `ffprobe` dan lembar kontak hasil akhir.
7. Yang tetap manual: hak musik, URL CTA, keterangan tiap platform.

## 8. Yang saya butuhkan dari kamu

- Setuju dengan alur, teks, dan urutan bab (atau perubahan apa).
- Bangun image dengan pyannote untuk bab Speakers (disarankan), atau lewati bab itu.
- Suara narator: Brian, Sarah, atau River (atau dengar uji dulu).
- URL atau handle untuk bingkai penutup (repositori belum punya remote).

## 6. Pembaruan 2026-12-18: bab "Not a mockup" (S21)

Umpan balik pemilik: tambahkan demo yang memakai rekaman dan transkrip asli dari test case. Bab ini memakai **rekaman layar nyata** aplikasi (dari tumpukan smoke) yang memproses `temp/rekaman/synthetic/rapat-tiga-orang.wav`; rekaman itu sintetis (suara ElevenLabs), jadi video menyebutnya "test recording", bukan rapat nyata.

| | Master 16:9 | Potongan 9:16 |
|---|---|---|
| Posisi | bab 01, tepat setelah reveal (5,4 sampai 20,5 detik), 15,1 detik; menggantikan Record dan Transcribe tiruan (revisi 1.7.1: semula bab 06 di detik 40, terlalu jauh dan terasa berbeda dari 9:16) | bab 01, menggantikan adegan rekam-dan-transkrip tiruan (5,5 sampai 17,3 detik), 11,8 detik |
| Alur di layar | buat rapat, pilih berkas, Start processing; pipeline berjalan (dipercepat); hasil: ringkasan, keputusan, transkrip, pembicara dikenali; klik kutipan "00:37 · Rani": pemutar melompat dan sesi sumber diputar | sama, tata letak ponsel |
| Judul | "Not a mockup." / "A test recording, through the real pipeline." lalu "Click a source. Hear the exact words." | sama |
| Narasi | "Drop in a file. Whisper runs on your own hardware and detects the language by itself. No mockup: a test recording, through the real pipeline." | "Whisper transcribes on your own hardware. And no mockup: this is a test recording, through the real pipeline." |
| Audio | potongan rekaman asli 4,4 detik (37,0 sampai 41,4 detik) tepat saat kutipan diklik; musik disambung pada hitungan (5 hitungan disisipkan di groove) | sama (9 hitungan disisipkan) |

Klaim baru dan buktinya (semua dari `promo/demo/live-desktop.json` dan `live-mobile.json`, hasil rekaman):

| Klaim di video | Bukti |
|---|---|
| "REAL TIME" mm:ss sejak Start processing sampai hasil (master 01:46, ponsel 01:32) | penanda tahap di `marks.json` hasil `record-live.mjs`; jam di layar dihitung dari pemetaan waktu nyata ke waktu klip |
| "150 s of audio" | `ffprobe` rekaman test case: 149,6 detik |
| "RTX 3050 laptop, 4 GB" | `nvidia-smi` mesin perekam |
| nama pembicara dan "Recognised · 96%" | keluaran aplikasi apa adanya (skor 0,95 sampai 0,96) |

Tidak diklaim: akurasi transkrip (ada kesalahan nyata pada test case, misalnya "Amolik, saya kensal"), kecepatan (rekap LLM memakan sebagian besar waktu), dan "real-time".
