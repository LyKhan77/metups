# Metups — Spesifikasi Teknis (untuk eksekusi)

Tanggal: 2026-12-15 · Status: menunggu persetujuan · Bahasa: Indonesia

Pendamping [`PRD.md`](../../../PRD.md) (apa dan mengapa). Dokumen ini menjawab **bagaimana**. Sistem desain: [`DESIGN.md`](../../../DESIGN.md). Mockup acuan UI: [`docs/design/mockups/`](../../design/mockups/index.html).

Legenda: **[Putusan]** dari pemilik produk. **[Usulan]** keputusan saya, boleh dikoreksi. **[Verifikasi]** fakta teknis yang harus dicek di dokumentasi resmi atau lewat spike sebelum dipakai; nomor versi tidak ditetapkan di sini.

---

## 1. Tata letak repositori

```
metups/
├─ docker-compose.yml          # db, api, worker, web, proxy
├─ .env.example                # tanpa rahasia nyata
├─ backend/                    # satu paket Python: `metups`
│  ├─ pyproject.toml
│  ├─ alembic/                 # migrasi
│  ├─ src/metups/
│  │  ├─ config.py             # pydantic-settings
│  │  ├─ db/                   # engine, model SQLAlchemy
│  │  ├─ api/                  # FastAPI: routers/, deps.py, schemas/
│  │  ├─ services/             # meetings, voice, summary, assistant/, settings
│  │  ├─ pipeline/             # stages: convert, transcribe, diarize, identify, summarize, embed
│  │  ├─ providers/            # ASRProvider, DiarizationProvider, LLMClient, Embedder (antarmuka + implementasi)
│  │  ├─ worker.py             # loop job + scheduler retensi
│  │  └─ security/             # hashing, sesi, CSRF, rate limit
│  └─ tests/
├─ frontend/                   # Next.js App Router + TypeScript
│  └─ src/{app, components, lib, styles/tokens.css}
├─ docs/                       # PRD, spec, rencana, mockup
└─ PRD.md · PRODUCT.md · DESIGN.md
```

## 2. Stack **[Putusan]** dan pilihan pendukung **[Usulan]**

- Backend: Python + FastAPI. Worker: proses Python terpisah dari paket yang sama.
- Frontend: Next.js (App Router) + TypeScript. **[Usulan]** CSS Modules + `tokens.css` (variabel CSS dari `DESIGN.md`), tanpa pustaka komponen UI tambahan.
- Basis data: Postgres + pgvector. **[Usulan]** SQLAlchemy 2 + Alembic.
- Antrean job: **[Usulan]** tabel `jobs` di Postgres (`SELECT … FOR UPDATE SKIP LOCKED`), tanpa Redis.
- ASR: **[Usulan]** faster-whisper. Diarization: **[Usulan]** pyannote. Embedding teks: **[Usulan]** `bge-m3`, CPU. **[Verifikasi]** API, lisensi, dan akses model Hugging Face saat setup.
- Konversi audio: `ffmpeg`/`ffprobe` di image worker.
- Font: Inter Tight dan Instrument Serif **dihosting sendiri** (tidak dari CDN) karena produk berjalan di jaringan tertutup.

## 3. Layanan Docker Compose

| Layanan | Isi | Catatan |
|---|---|---|
| `db` | Postgres + pgvector | Volume data |
| `api` | FastAPI | Tanpa GPU |
| `worker` | Pipeline + scheduler retensi | Akses GPU (NVIDIA container runtime); bisa dipindah ke mesin lain asal terhubung ke `db` dan volume audio |
| `web` | Next.js | |
| `proxy` | Caddy | **HTTPS wajib**: `getUserMedia`/`MediaRecorder` hanya jalan di konteks aman. Akses LAN lewat `http://192.168.x.x` akan memblokir rekam di browser. **[Usulan]** `tls internal` (CA lokal) atau sertifikat sendiri. **[Verifikasi]** |

Penyimpanan audio: volume `/data/audio/{meeting_id}/`. Konfigurasi lewat env:

`DATABASE_URL`, `SECRET_KEY`, `DATA_DIR`, `TZ`, `ASR_MODEL` (default `large-v3-turbo`), `ASR_DEVICE`, `ASR_COMPUTE_TYPE` (`int8`/`int8_float16`), `HF_TOKEN`, `EMBED_MODEL`, dan nilai awal `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. Setelah admin menyimpan pengaturan di UI, nilai di database menang; API key disimpan terenkripsi (kunci diturunkan dari `SECRET_KEY`).

## 4. Model data

| Tabel | Kolom utama |
|---|---|
| `users` | id, email (unik), name, password_hash, role (`admin`/`member`), active, created_at |
| `auth_sessions` | id, user_id, expires_at, csrf_token |
| `voice_profiles` | user_id (unik), embedding (float[]; dimensi mengikuti model, kosinus dihitung di Python), sample_count, consent_at, created_at |
| `meetings` | id, title, started_at, duration_s, created_by, status, audio_path, audio_deleted_at, language |
| `meeting_participants` | meeting_id, user_id |
| `jobs` | id, meeting_id, kind, stage, state (`queued`/`running`/`done`/`failed`), attempts, error, progress, locked_at |
| `speaker_clusters` | id, meeting_id, label (`Pembicara N`), user_id (nullable), match_score |
| `segments` | id, meeting_id, cluster_id, start_s, end_s, text, embedding (vector) |
| `summaries` | meeting_id, version, json, edited_by, created_at |
| `action_items` | id, meeting_id, text, owner_user_id (nullable), owner_label, due_date, done, source_segment_ids |
| `chat_sessions` | id, user_id, title, created_at |
| `chat_messages` | id, session_id, role, content, tool_trace (jsonb), citations (jsonb), created_at |
| `app_settings` | key, value (jsonb, rahasia terenkripsi) |

Indeks: `meetings(started_at)`, `meeting_participants(user_id, meeting_id)`, ivfflat/hnsw pada `segments.embedding` **[Verifikasi]**.

## 5. Pipeline pemrosesan

Setiap tahap idempoten dan menyimpan keluarannya; job bisa dilanjutkan dari tahap terakhir yang selesai.

| # | Tahap | Keluaran | Catatan |
|---|---|---|---|
| 1 | `convert` | `audio.wav` 16 kHz mono | `ffprobe` validasi durasi dan codec |
| 2 | `transcribe` | segmen teks + timestamp kata | Bahasa: uji `id` vs auto-detect (spike S2) |
| 3 | `diarize` | giliran bicara per klaster | |
| 4 | `align` | tiap segmen teks diberi klaster (tumpang tindih terbesar) | |
| 5 | `identify` | klaster → `user_id` atau "Pembicara N" | lihat bagian 6 |
| 6 | `summarize` | `summaries.json` + `action_items` | lihat bagian 7 |
| 7 | `embed` | `segments.embedding` | untuk `search_transcript` |

Status job tersedia lewat API; kegagalan menyimpan pesan dan jumlah percobaan (maksimum 3 untuk tahap non-LLM, 2 untuk LLM).

## 6. Voice enrollment dan pencocokan

- **Enrollment:** tiga kalimat (±30 detik suara bersih) → embedding per kalimat → disimpan sebagai satu vektor rata-rata ter-normalisasi, beserta `consent_at`. Hapus voice print = hapus baris.
- **Pencocokan:** untuk tiap klaster, rata-rata embedding dari segmen kluster itu dibanding voice print **hanya peserta rapat tersebut** (mempersempit kandidat). Cocok bila cosine ≥ ambang **dan** selisih dengan kandidat kedua ≥ margin. **[Usulan]** ambang awal 0,55 dan margin 0,05, **dikalibrasi pada rekaman nyata** (spike S5); angka ini belum terbukti.
- Koreksi manual mengubah `speaker_clusters.user_id` untuk satu rapat; tidak otomatis memperbarui voice print.

## 7. Rekap

- Transkrip dikirim ke LLM sebagai baris `[S<id> mm:ss Nama] teks`.
- Keluaran JSON bertipe (divalidasi Pydantic): `ringkasan`, `topik[{judul, mulai_s, akhir_s}]`, `keputusan[{teks, segment_ids}]`, `action_items[{teks, pic, tenggat, segment_ids}]`, `pertanyaan_terbuka[{teks, segment_ids}]`.
- Validasi: setiap `segment_ids` harus ada di rapat itu; poin tanpa sumber valid dibuang dan dicatat. JSON tidak valid → ulang maksimum 2 kali dengan pesan galat.
- Transkrip ≤ ~60K token: satu panggilan. Lebih panjang: map-reduce (rekap per bagian, lalu gabung). **[Usulan]** suhu 0,2.
- Pencocokan PIC: nama di `pic` dicocokkan ke anggota (nama depan/penuh); jika ambigu, `owner_user_id` kosong dan UI menampilkan "PIC belum jelas".

## 8. Comi (AI Assistant)

**Alat** (semua menerima `user_id` dari sesi server, bukan dari model; ACL difilter di SQL):

| Alat | Parameter | Hasil |
|---|---|---|
| `list_meetings` | `date_from`, `date_to` (ISO, zona waktu server), `participant_id?` | daftar rapat + ringkasan singkat |
| `get_meeting` | `meeting_id` | rekap lengkap + daftar segmen kutipan |
| `search_transcript` | `query`, `date_from?`, `date_to?` | segmen paling relevan (vektor + kata kunci) dengan `segment_id`, rapat, waktu |
| `list_action_items` | `owner_id?`, `status?`, `date_from?`, `date_to?` | action item |

**Alur:** sistem menyuntikkan tanggal dan zona waktu hari ini; model mengubah "Senin tanggal 14-12-2026" menjadi rentang ISO dan memanggil alat; loop maksimum 6 langkah; jawaban akhir memuat kutipan `segment_id`. Jawaban tanpa kutipan valid untuk klaim isi rapat ditolak dan diulang sekali.

**Aturan sistem (ringkas):** hanya topik rapat; jika alat mengembalikan kosong, jawab bahwa data tidak ada; jangan menyimpulkan di luar data; bahasa Indonesia.

**Fallback [Putusan]** bila model tidak mendukung tool-calling (spike S1): aplikasi mengurai tanggal/peserta dari pertanyaan (pustaka parsing tanggal Indonesia), memanggil `list_meetings`/`get_meeting` sendiri, memasukkan rekap ke konteks, lalu model hanya menyusun jawaban.

**Protokol streaming (SSE) dan pemetaan status Comi**

| Event | Isi | Status Comi |
|---|---|---|
| `thinking` | — | Berpikir |
| `tool` | nama alat | Berpikir (tag alat) |
| `delta` | potongan teks | Menjawab |
| `citations` | daftar kutipan | Menjawab |
| `notfound` | — | Tak ketemu |
| `done` | id pesan | Siaga |
| `error` | kode dan pesan | Siaga + pesan jujur, bukan layar error mentah |

Status **Mendengar** dipicu di klien saat pengguna mengetik.

## 9. Permukaan API

Semua di bawah `/api`, cookie sesi HttpOnly + SameSite=Lax, header CSRF pada metode mengubah data.

| Area | Endpoint |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /me` |
| Anggota (admin) | `GET/POST /admin/users`, `PATCH /admin/users/{id}` |
| Rapat | `POST /meetings`, `GET /meetings?from&to&q`, `GET /meetings/{id}`, `PATCH /meetings/{id}/summary`, `GET /meetings/{id}/export.md`, `GET /meetings/{id}/status` |
| Audio | `POST /meetings/{id}/audio` (upload), `PUT /meetings/{id}/chunks/{n}` + `POST /meetings/{id}/finish` (rekam), `GET /meetings/{id}/audio` (Range) |
| Pembicara | `PATCH /meetings/{id}/clusters/{cid}` (beri nama) |
| Suara | `POST /voice/consent`, `POST /voice/samples`, `GET /voice`, `DELETE /voice` |
| Comi | `POST /chat/sessions`, `GET /chat/sessions`, `POST /chat/sessions/{id}/messages` (SSE) |
| Admin | `GET/PUT /admin/settings`, `POST /admin/llm/test`, `GET /admin/health` |

## 10. Frontend

| Rute | Mockup | Komponen kunci |
|---|---|---|
| `/` | `01-beranda.html` | `MeetingRow`, `TaskList`, `AskPanel` |
| `/meetings/new` | `02-rekam.html` | `Recorder`, `UploadDrop`, `ParticipantPicker`, `PrivacyNote` |
| `/meetings/[id]` | `03-rapat.html` | `SummaryView`, `Citation`, `TranscriptPane`, `AudioPlayer` (lajur warna pembicara), `NameSpeaker` |
| `/assistant` | `04-assistant.html` | `ChatThread`, `Composer`, `SourcesRail` |
| `/voice` | `06-suara.html` | `ConsentBlock`, `EnrollSteps` |
| `/admin` | `07-admin.html` | `LlmSettings`, `RetentionSettings`, `MemberTable` |

- **Comi:** komponen React `<Comi state size />` dipindahkan dari `docs/design/mockups/persona.{js,css}` (SVG + CSS). Status dari SSE (bagian 8) dan dari fokus/ketikan komposer. Menyediakan `aria-label` dinamis dan menghormati `prefers-reduced-motion`.
- `tokens.css` adalah satu-satunya sumber nilai warna, jarak, radius, tipografi; nilainya mengikuti frontmatter `DESIGN.md`.
- Ikon: set SVG berstroke seragam (1,75) seperti di `shell.js`; tidak memakai emoji atau font ikon.
- Rekam di browser: `MediaRecorder` dengan potongan ±10 detik, antrean unggah yang mengulang bila gagal, peringatan sebelum menutup tab.
- Tampilan sempit: sidebar mengerucut jadi ikon di bawah 1100px (lihat `mockups.css`).

## 11. Keamanan

- Password: hash kuat (argon2id) **[Verifikasi]**. Rate limit pada login dan chat.
- Upload: batas ukuran, validasi `ffprobe`, penyimpanan di luar webroot.
- Otorisasi: satu fungsi `visible_meeting_ids(user)` dipakai API **dan** alat Comi; diuji dengan pengguna non-peserta.
- API key LLM: terenkripsi di database; tidak pernah dikembalikan ke klien (hanya "••••").
- Penghapusan voice print menghapus embedding secara fisik.
- Retensi: tugas harian di worker menghapus audio yang melewati batas; mencatat `audio_deleted_at`.

## 12. Strategi pengujian

- Semua penyedia di belakang antarmuka (`ASRProvider`, `DiarizationProvider`, `LLMClient`, `Embedder`) agar tes berjalan tanpa GPU dan tanpa jaringan.
- Unit: parsing tanggal, pencocokan PIC, validasi kutipan, ACL.
- Integrasi: pipeline dengan penyedia palsu pada audio kecil; rekap dengan LLM palsu yang mengembalikan JSON valid dan tidak valid.
- Evaluasi (bukan CI): skrip mengukur WER dan akurasi pembicara pada set uji milik tim.
- Uji perilaku Comi: tanggal kosong → "tidak ada" tanpa halusinasi; pengguna non-peserta tidak pernah melihat kutipan.
- E2E (Playwright): login → upload → status → rekap → klik kutipan → tanya Comi, dengan worker palsu.

## 13. Spike pertama (sebelum fitur lain)

| # | Pertanyaan | Keluaran |
|---|---|---|
| S1 | Apakah endpoint Qwen mendukung tool-calling dan keluaran JSON terstruktur? | Putusan: tool-calling atau fallback |
| S2 | WER code-switching: `language=id` vs auto-detect, pada rekaman nyata | Pengaturan ASR default |
| S3 | Apakah pyannote bisa diakses dan berjalan di GPU 4 GB? | Konfirmasi atau alternatif |
| S4 | Rekam browser lewat HTTPS Caddy di LAN | Konfigurasi proxy yang terbukti |
| S5 | Ambang kecocokan suara | Ambang dan margin terkalibrasi |

## 14. Tonggak (bahan untuk rencana)

M0 kerangka repo + Compose + CI lokal · M1 auth, anggota, pengaturan · M2 rapat + penyimpanan + upload/rekam · M3 pipeline ASR + diarization (hasil spike S2/S3) · M4 voice enrollment + identifikasi · M5 rekap + kutipan · M6 layar frontend (Beranda, Detail rapat, Rapat baru) · M7 Comi (alat, SSE, komponen persona) · M8 retensi, ekspor, e2e, dokumentasi.

## 15. Hal yang diserahkan ke pembangun

Pustaka antrean/penjadwal tambahan bila perlu, ukuran potongan rekam, ambang kecocokan akhir, rincian skema JSON, prompt rekap dan Comi, serta penyempurnaan ilustrasi Comi dari mockup.
