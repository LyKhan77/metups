# Metups — Product Requirements Document

Versi 1.0 · 2026-12-15 · Status: menunggu persetujuan pemilik

Dokumen utama produk. Rincian teknis: [`docs/superpowers/specs/2026-12-15-metups-technical-spec.md`](docs/superpowers/specs/2026-12-15-metups-technical-spec.md). Sistem desain: [`DESIGN.md`](DESIGN.md). Konteks produk untuk agen desain: [`PRODUCT.md`](PRODUCT.md). Mockup: [`docs/design/mockups/index.html`](docs/design/mockups/index.html).

Legenda: **[Putusan]** diputuskan pemilik produk. **[Usulan]** keputusan yang saya ambil, boleh dikoreksi.

---

## 1. Ringkasan

Metups adalah aplikasi **self-hosted** untuk merekam rapat dan mengubahnya menjadi **rekap terstruktur yang akurat, lengkap dengan identitas pembicara**. **Comi**, AI Assistant berwujud makhluk lubang hitam kosmik, menjawab pertanyaan tentang isi rapat. Contoh: "Tolong ingatkan saya apa yang dilakukan pada meeting hari Senin tanggal 14-12-2026" → Comi merangkum semua rapat pada hari itu, dengan kutipan ke ucapan aslinya.

## 2. Masalah dan tujuan

Rapat menghasilkan keputusan dan tugas yang cepat terlupa. Notulen manual lambat dan tidak bisa dipercaya sepenuhnya. Layanan notulen berbasis cloud mengirim audio rapat ke pihak ketiga.

**Tujuan v1**
1. Rapat masuk lewat upload atau rekam di browser, lalu diproses otomatis.
2. Transkrip menyebut **nama pembicara** untuk anggota yang sudah mendaftarkan suara.
3. Rekap berformat tetap; **setiap poin tertaut ke potongan transkrip sumbernya**.
4. Comi menjawab dari data rapat, jujur bila datanya tidak ada.
5. Audio dan voice print tidak keluar dari server sendiri.

**Anti-tujuan** (produk gagal walau teknisnya jalan)
- Comi mengarang isi rapat atau tanggal yang tidak ada datanya.
- Pembicara salah label tanpa jalan koreksi.
- Pengguna melihat rapat yang bukan haknya, termasuk lewat Comi.
- Voice print atau audio terkirim keluar jaringan tanpa sepengetahuan admin.
- Fungsi inti mensyaratkan GPU cloud atau layanan berbayar.

## 3. Pengguna

- **[Putusan]** Tim kecil 2-20 orang, satu organisasi. Peran `admin` dan `member`. Login lokal email + password.
- **[Putusan]** Bahasa rapat: Indonesia bercampur istilah Inggris. Antarmuka berbahasa Indonesia.
- **[Usulan]** Zona waktu default `Asia/Jakarta`; tanggal masukan `DD-MM-YYYY`.

## 4. Ruang lingkup

| Fase | Isi |
|---|---|
| **v1** [Putusan] | Upload file, rekam di browser, transkripsi + pemisahan + pengenalan pembicara, rekap berformat tetap, pustaka rapat, voice enrollment, Comi (chat teks streaming), admin |
| v1.5 | Tangkap audio tab/sistem untuk rapat online; live caption |
| v2 | Bot Zoom/Meet/Teams, TTS dan input suara, template rekap per jenis rapat, SSO |

Di luar v1: aplikasi mobile native, integrasi kalender, bahasa daerah.

## 5. Kebutuhan fungsional

### 5.1 Penangkapan audio
- Upload mp3, wav, m4a, mp4, webm; dikonversi ke 16 kHz mono.
- Rekam di browser dikirim per potongan (tahan putus koneksi). Transkripsi berjalan **setelah** rekaman selesai [Putusan].
- Pernyataan wajib "semua peserta sudah diberi tahu rapat direkam" sebelum mulai.
- Batas default 3 jam per rapat, bisa diatur admin [Usulan].

### 5.2 Transkripsi dan pembicara
- ASR lokal [Putusan] (faster-whisper); pemisahan pembicara lokal (pyannote) [Usulan].
- Voice enrollment dengan persetujuan eksplisit; pencocokan otomatis; pembicara tidak dikenal tampil "Pembicara N" dan bisa diberi nama manual [Putusan].
- Hasil: segmen berstempel waktu dengan id tetap, dipakai sebagai target kutipan.

### 5.3 Rekap
- **[Putusan]** Template tetap: ringkasan, topik, keputusan, action item (PIC, tenggat), pertanyaan terbuka.
- Tiap poin wajib punya kutipan segmen; poin tanpa sumber dibuang [Usulan].
- Anggota boleh mengedit rekap; perubahan tercatat. Ekspor: salin dan Markdown [Usulan].

### 5.4 Akses data
- **[Putusan]** Rapat hanya terlihat oleh peserta dan admin. Aturan ini dijalankan di lapisan data/tool, bukan di prompt.

### 5.5 Comi (AI Assistant)
- **[Putusan]** Chat teks streaming; hanya sebagai asisten rapat, menolak sopan topik lain.
- **[Putusan]** Tool-calling di atas data terstruktur: `list_meetings`, `get_meeting`, `search_transcript`, `list_action_items`. Fallback bila model tidak mendukung tool-calling: aplikasi mengurai tanggal/peserta lalu memasukkan rekap ke konteks.
- Selalu menyebut rapat dan waktu sumber; jika tidak ada rapat pada tanggal itu, katakan terus terang.
- **[Putusan]** Persona: makhluk lubang hitam kosmik yang memampat jadi orb saat berpikir dan menjawab (lima status, lihat bagian 7).

### 5.6 Admin dan pengaturan
- Kelola anggota (undang, nonaktifkan, reset password).
- **[Putusan]** Penyedia LLM dikonfigurasi admin; **[Usulan]** satu adapter OpenAI-compatible di v1 (`base_url`, `api_key`, `model`). Default: server Strata Qwen3.8-Flash-Next di LAN.
- UI menandai bila `base_url` di luar jaringan lokal, dan meminta konfirmasi.
- **[Putusan]** Retensi audio diatur admin.

## 6. Kebutuhan non-fungsional

- **Privasi:** voice print = data biometrik; persetujuan eksplisit, bisa dihapus, tidak diekspor. Pemilik organisasi perlu meninjau kewajiban hukum (UU PDP).
- **Keamanan:** hash password kuat, sesi aman, validasi upload, rate limit login dan chat. API key hanya di `.env`/secret store.
- **Performa (usulan):** di server GPU, rapat 1 jam selesai < 15 menit. Di RTX 3050 4 GB untuk pengujian cukup stabil, tanpa target kecepatan.
- **Ketahanan:** job bisa dilanjutkan setelah restart; unggahan tahan putus.
- **Aksesibilitas (usulan):** WCAG AA, fokus keyboard terlihat, `prefers-reduced-motion` dihormati.

## 7. Pengalaman pengguna

Tujuh layar (mockup di `docs/design/mockups/`), semua mengikuti [`DESIGN.md`](DESIGN.md): "Ruang Dengar di Tepi Cakrawala", kanvas gelap, pil gading, warna hanya dari pembicara dan Comi.

| Layar | Tujuan | Catatan |
|---|---|---|
| Beranda | Sapaan, rapat terbaru, tugas untukmu, jalan pintas ke Comi | Daftar berbaris, bukan kartu; baris menampilkan progres pemrosesan |
| Rapat baru | Rekam di browser atau upload; pilih peserta | Status suara tiap peserta; catatan privasi (ke mana data pergi) |
| Detail rapat | Rekap + transkrip berdampingan, pemutar bergaris warna pembicara | Klik kutipan lompat ke transkrip; "Beri nama" untuk pembicara tak dikenal |
| Tanya Comi | Chat dengan kutipan sumber | Jawaban "tidak ada rapat" yang jujur; panel Sumber jawaban |
| Persona Comi | Referensi lima status, ukuran, aturan | Dokumentasi, bukan layar produk |
| Suara saya | Persetujuan dan pendaftaran voice print | Hapus kapan saja |
| Pengaturan | Model AI (tag "Jaringan lokal"), retensi, anggota | Hanya admin |

**Comi** (nama: [Putusan]; rupa: usulan di mockup). Lima status dipetakan ke peristiwa produk:

| Status | Pemicu | Gerak |
|---|---|---|
| Siaga | Tidak ada aktivitas | Melayang, berkedip, cakram mengalir |
| Mendengar | Pengguna mengetik | Miring ke komposer, riak ditarik ke dalam |
| Berpikir | Pertanyaan terkirim, tool dipanggil | Memampat jadi inti, cakram terbuka dan berputar cepat |
| Menjawab | Token jawaban mengalir | Inti berdenyut, jet cahaya, gelombang gravitasi; kembali ke wujud makhluk di akhir |
| Tak ketemu | Data tidak ada | Mata menyipit, cakram melorot; bukan layar error |

## 8. Metrik keberhasilan (usulan, dikalibrasi pada rekaman nyata)

- WER ≤ 15% pada set uji rapat Indonesia + Inggris milik tim.
- Pengenalan pembicara ≥ 90% benar untuk anggota terdaftar.
- 100% poin rekap memiliki kutipan sumber valid.
- Pertanyaan berbasis tanggal dijawab benar pada set uji; nol halusinasi untuk tanggal kosong.

## 9. Risiko dan hal yang harus dibuktikan lebih dulu

| Risiko | Penanganan |
|---|---|
| Endpoint Qwen belum terbukti mendukung tool-calling | Spike awal; fallback aplikasi-mengurai-tanggal |
| Akurasi code-switching Indonesia + Inggris belum diukur | Spike WER pada rekaman nyata; pilih `language=id` vs auto |
| Model pyannote umumnya gated di Hugging Face (token + lisensi) | Verifikasi saat setup; dokumentasikan langkah |
| GPU 4 GB membatasi model | `large-v3-turbo` int8 untuk uji; `large-v3` di server GPU |
| Ucapan tumpang tindih menurunkan akurasi pembicara | Terima batas; beri jalan koreksi manual |
| Endpoint LLM punya 5 slot paralel | Antrean job rekap; batasi chat bersamaan |

## 10. Prasyarat dari pemilik

1. Beberapa rekaman rapat nyata (dan koreksi transkrip singkat bila ada) untuk mengukur WER dan pengenalan pembicara.
2. Akun Hugging Face dan persetujuan lisensi model pyannote.
3. Keputusan memakai server produksi (server GPU uji) atau tidak; spesifikasi GPU-nya belum diperiksa.
4. Tinjauan hukum untuk persetujuan perekaman suara.

## 11. Log keputusan

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Pemrosesan AI | ASR lokal, LLM via API (LAN) | Audio dan voice print tetap di server |
| Arsitektur | Aplikasi modular + worker | Skala 2-20, mudah dipasang |
| Retrieval Comi | Tool-calling + data terstruktur | Filter tanggal/peserta harus pasti |
| Stack | FastAPI + Next.js + Postgres/pgvector | Python paling cocok untuk ASR |
| Identitas suara | Enrollment + koreksi manual | Akurat dan bisa diperbaiki |
| Persona | Comi, makhluk lubang hitam → orb | Pilihan pemilik |
| Sistem desain | DESIGN.md (Suno) disesuaikan | Pilihan pemilik |
