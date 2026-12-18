# Memasang Metups

Panduan ini untuk satu server (atau PC) di jaringan kantor. Semua layanan berjalan lewat Docker Compose: `db` (Postgres + pgvector), `api` (FastAPI), `worker` (pemrosesan rapat), `web` (Next.js), dan `proxy` (Caddy, HTTPS).

> **Keadaan saat ini (v0.11):** transkripsi nyata (Whisper lewat faster-whisper) dan, bila `HF_TOKEN` diisi dan image dibangun dengan extra `pyannote`, pemisahan pembicara serta pengenal suara nyata (pyannote). Tanpa itu seluruh rekaman dianggap satu "Pembicara 1" yang bisa diberi nama manual; rekap, Comi, dan pencarian kata kunci tetap berjalan. Mode `demo` menghasilkan transkrip sintetis tanpa model. Image Docker dengan extra bawaan (`asr`, Whisper di CPU) sudah dibangun dan lulus uji asap serta Playwright penuh (2026-12-17, mode demo); image dengan extra `pyannote` dan GPU belum pernah dibangun, dan Whisper serta pyannote nyata baru terbukti berjalan secara native di GPU. Antarmuka tersedia dalam Indonesia dan English (per pengguna) dan bahasa rekaman dideteksi otomatis di antara keduanya.

## Prasyarat

- Docker dengan Compose v2 (`docker compose version`).
- Port 80 dan 443 bebas (atur `HTTP_PORT` dan `HTTPS_PORT` di `.env` bila tidak), dan port 3000 di loopback (`WEB_PORT`).
- Opsional: GPU NVIDIA dan [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/) (lihat bagian GPU).

## Pertama kali

1. Salin pengaturan dan isi rahasia:

   ```bash
   cp .env.example .env
   py -c "import secrets; print(secrets.token_urlsafe(48))"   # tempel hasilnya sebagai SECRET_KEY di .env
   ```

   `SECRET_KEY` wajib. Ia mengenkripsi kunci API LLM yang disimpan admin. **Mengganti `SECRET_KEY` membuat kunci LLM tersimpan tak terbaca**; admin harus memasukkannya lagi di Pengaturan, Model AI. Jangan commit `.env`.

2. Pilih model transkripsi, bangun, dan unduh (disarankan; urutannya **pilih, bangun, unduh, baru jalankan** supaya aplikasi langsung siap pakai):

   ```bash
   node scripts/setup-asr.mjs
   ```

   Ini antarmuka terminal (TUI): langkah pertamanya **memilih bahasa** (Indonesia atau English), lalu tabel model yang dipilih dengan panah atas/bawah dan Enter. Perlu **Node.js 22 atau lebih baru dan Python 3.10 atau lebih baru** di host (bukan di Docker); pertama kali ia memasang dependensinya sendiri (`npm ci` di `tools/setup-asr`). Tanpa Node, pakai versi teks yang hanya butuh Python: `python scripts/setup-asr.py`. Alat ini (a) mendeteksi CPU, RAM, dan GPU di host, memperhitungkan batas mesin virtual Docker dan menguji apakah Docker bisa menyerahkan GPU, (b) menampilkan model dengan akurasinya dan merekomendasikan yang paling akurat yang muat, lalu kamu memilih, (c) menulis `ASR_MODEL`, `ASR_DEVICE`, dan `ASR_COMPUTE_TYPE` ke `.env`, (d) membangun image Docker (dengan `docker-compose.gpu.yml` bila memilih GPU), dan (e) mengunduh model ke volume Docker (0,1 sampai 3 GB), lalu menyebut perintah untuk menyalakan aplikasi. `--lang id|en` melewati pilihan bahasa; `--yes` menerima rekomendasi dan menjawab ya untuk semuanya (tanpa TUI, cocok untuk skrip); `--model small` memilih langsung; `--no-build`, `--no-download`, `--no-write` melewati langkahnya.

   Langkah ini tidak wajib. Bila dilewati, bawaannya `large-v3-turbo` (±1,6 GB) diunduh saat rapat pertama diproses (rapat itu jadi lambat), dan halaman Pengaturan menampilkan pemberitahuan sampai admin memilih model.

3. Nyalakan:

   ```bash
   docker compose up -d --build
   # Hanya untuk mencoba antarmuka tanpa model: PROVIDERS_MODE=demo docker compose up -d --build
   ```

   Migrasi basis data dijalankan otomatis oleh `api`. Pemeriksaan: `docker compose ps` (semua `running`/`healthy`).

4. Buat admin pertama:

   ```bash
   docker compose exec api python -m metups.cli create-admin --email john.doe@example.com --name "John Doe"
   ```

   Sandi diminta lewat prompt (minimal 8 karakter). Tanpa prompt: `docker compose exec -T -e ADMIN_PASSWORD=... api python -m metups.cli create-admin ...`.

5. Buka `https://localhost` (atau alamat server). Browser akan memperingatkan sertifikat sampai CA internal dipercaya (bagian berikut). Masuk, lalu di **Pengaturan** isi Model AI (pilih penyedia: OpenRouter, OpenCode Zen atau Go, OpenAI, Gemini, Groq, Together, Mistral, DeepSeek, Cerebras, Fireworks, xAI, Ollama, LM Studio, atau alamat sendiri; "Muat daftar model" menampilkan model yang tersedia; model harus mendukung tool calling untuk Comi; kunci tersimpan hanya dipakai untuk server yang sama dan tiap alamat di luar jaringan lokal meminta konfirmasi) (alamat, model, kunci), atur Penyimpanan (retensi audio), dan undang anggota.

6. Uji asap (mode demo, dari akar repo): `bash scripts/smoke.sh` harus mencetak `SMOKE OK`. Skrip ini membuat satu akun admin sekali pakai dan satu rapat "Uji asap"; jalankan hanya di tumpukan baru atau pengembangan.

## Akses dari perangkat lain dan HTTPS

Browser hanya mengizinkan mikrofon pada konteks aman. Dari perangkat lain, Metups **harus** dibuka lewat HTTPS; `http://192.168.x.x` membuat tombol Rekam tak berfungsi.

1. Di `.env`, isi alamat yang dibuka dari perangkat lain: `SITE_ADDRESS=192.168.1.10` (IP atau nama host server), lalu `docker compose up -d`.
2. Buka port 443 (dan 80) di firewall server untuk jaringan privat. Firewall Windows biasanya memblokirnya secara bawaan.
3. Percayai CA internal Caddy di tiap perangkat. Ambil sertifikat akarnya:

   ```bash
   docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
   ```

   Pasang `caddy-root.crt` sebagai CA tepercaya (nama menu berbeda antarversi OS):

   - **Windows:** klik dua kali berkas, *Install Certificate*, *Local Machine*, simpan di *Trusted Root Certification Authorities*.
   - **macOS:** buka di Keychain Access, atur *Always Trust*.
   - **Android:** Setelan, Keamanan, *Install a certificate*, *CA certificate*.
   - **iOS:** buka berkas, pasang profil, lalu Setelan, Umum, Tentang, *Certificate Trust Settings*, aktifkan.
   - **Firefox:** punya penyimpanan sendiri; aktifkan `security.enterprise_roots.enabled` atau impor CA di pengaturan Firefox.

   Bagikan hanya `root.crt`, **jangan** `root.key`.

Rekam dari perangkat kedua di LAN belum pernah diuji (butuh perangkat kedua; lihat `docs/spikes/RESULTS.md`).

## Penyedia: demo atau nyata

| `PROVIDERS_MODE` | Arti |
|---|---|
| `demo` | Transkrip dan pembicara sintetis (tanda "(demo)"), LLM demo, embedding pencarian berbasis kata. Tanpa GPU. Untuk mencoba antarmuka. |
| `real` (bawaan) | Whisper nyata. Dengan `HF_TOKEN` dan extra `pyannote`: pemisah pembicara dan pengenal suara pyannote; selain itu satu pembicara dan pendaftaran suara memberi pesan "belum tersedia". Rekap dan Comi memakai LLM yang diatur admin; pencarian memakai kata kunci (embedding bge-m3 belum terpasang). |

Cara menyetel: `PROVIDERS_MODE=demo docker compose up -d`, atau tulis di `.env`. **Hati-hati:** menjalankan `docker compose up` tanpa menyebutkannya (dan tanpa di `.env`) membuat `api` dan `worker` kembali ke `real`.

## LLM (rekap dan Comi)

Diatur admin di **Pengaturan, Model AI** (alamat OpenAI-compatible, model, kunci), bukan lewat `.env`. Alamat di luar jaringan lokal meminta konfirmasi karena transkrip rapat akan dikirim ke sana. "Tes koneksi" memakai pengaturan yang sudah tersimpan. Kunci tersimpan terenkripsi dan tidak pernah dikirim balik ke browser.

`COMI_MODE=fallback` di `.env` untuk model tanpa tool-calling (aplikasi sendiri mengurai tanggal dan mencari data; model hanya menyusun jawaban).

## ASR: model, perangkat, dan bahasa

Diatur lewat `.env` (diteruskan Compose ke `api` dan `worker`):

| Variabel | Bawaan | Arti |
|---|---|---|
| `ASR_MODEL` | `large-v3-turbo` | Model Whisper (`small` atau `medium` lebih ringan di CPU). Diunduh dari Hugging Face pada pemakaian pertama (±1,6 GB untuk turbo) ke volume `appdata` (`/data/hf`), jadi tak diunduh ulang. |
| `ASR_DEVICE` | `auto` | `cpu`, `cuda`, atau `auto`. Bila GPU diminta tetapi pustaka CUDA tak ada, worker beralih sekali ke CPU (int8) dan mencatat peringatan. |
| `ASR_COMPUTE_TYPE` | `int8` | `float16` disarankan di GPU. |
| `ASR_LANGUAGE` | kosong | `id` atau `en`; kosong (bawaan) = deteksi otomatis di antara keduanya: tiga jendela ucapan diperiksa dan hanya Indonesia atau Inggris yang boleh menang (Whisper sering menamai bahasa Indonesia "ms" atau "jw"). Satu bahasa per rapat; rapat yang berganti bahasa di tengah belum ditangani. Bahasa per rapat bisa diatur lewat Proses ulang. |

Pemrosesan pertama di CPU memakan waktu (unduhan model dan transkripsi lebih lambat dari waktu nyata untuk model besar). Image bawaan membawa faster-whisper (CPU); `--build-arg EXTRAS=` membangun image tanpa ASR.

### Model transkripsi: pilih menurut perangkat dan ganti kapan saja

Pilihan pertama dibuat **saat pemasangan, di host**, dengan `node scripts/setup-asr.mjs` (langkah 2 di atas). Dari host alat itu melihat perangkat sebenarnya, termasuk GPU, dan untuk target Docker ia menghitung apa yang terlihat kontainer: CPU dan RAM mesin virtual Docker (di Docker Desktop biasanya lebih kecil dari RAM mesin) dan GPU hanya bila Docker terbukti bisa menyerahkannya (`docker run --gpus all ... nvidia-smi`).

"Muat" berarti dua hal sekaligus: memori cukup dengan ruang sisa (GPU 85 persen, RAM 70 persen; pyannote yang tinggal di perangkat yang sama disisihkan lebih dulu bila `HF_TOKEN` terisi), dan di CPU perkiraan waktu proses tidak lebih lambat dari durasi rapat. Akurasinya WER bahasa Indonesia dari makalah Whisper; angka large-v3 dan turbo diberi tanda ≈ karena belum terbit. Rumus, angka, dan batasnya ada di `docs/spikes/ASR_MODELS.md` (kecepatan CPU hanya dikalibrasi pada satu pengukuran dan sengaja pesimis).

**Mengganti model nanti** (model lama tetap ada di cache, ±0,1 sampai 3 GB masing-masing, sampai volume `appdata` dibersihkan):

1. **Lewat layar, tanpa restart:** Pengaturan, Transkripsi menampilkan perangkat yang **dilaporkan worker** (apa yang benar-benar dilihat kontainer), model dengan kecocokannya, tanda **Direkomendasikan**, dan tombol **Unduh** dengan kemajuannya. Pilih model, tekan "Pakai model ini"; berlaku untuk rapat berikutnya.
2. **Lewat skrip:** jalankan lagi `node scripts/setup-asr.mjs`, lalu `docker compose up -d` agar worker dibuat ulang dengan `.env` yang baru. **`.env` yang diubah menimpa pilihan lama di layar** (worker mendeteksi bahwa `ASR_*` berubah dan membuang pilihan layar); pilihan baru di layar lalu berlaku sampai `.env` diubah lagi.
3. **Hanya unduh atau lihat rekomendasi:** `docker compose exec worker python -m metups.cli download-asr --model small` dan `docker compose exec worker python -m metups.cli recommend-asr [--apply]`.

Halaman Pengaturan memberi pemberitahuan selama model belum dipilih sama sekali.

### GPU

- **Terbukti (dijalankan langsung, bukan di Docker):** RTX 5080, CUDA 12.8 dengan cuBLAS dan cuDNN 9, `ASR_DEVICE=cuda ASR_COMPUTE_TYPE=float16`: model dimuat 1,8 detik, 176 detik audio ditranskripsi dalam 3,3 detik (±53× waktu nyata). Tes: `METUPS_SAMPLE_WAV=<berkas suara> uv run pytest -m gpu tests/test_providers_gpu.py`.
- **Docker dengan GPU:** butuh driver NVIDIA dan [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/) di host (Docker Desktop dengan WSL2 sudah menyediakannya), lalu `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build`. Berkas itu membangun image dengan extra `gpu` (cuBLAS dan cuDNN 9 dari paket pip, ±1,2 GB lebih besar), memesan GPU untuk worker, dan memberinya `nvidia-smi` untuk laporan perangkat. **Terbukti pada laptop pengembang** (RTX 3050 4 GB, Docker Desktop WSL2, 2026-12-17): `docker run --gpus all` menyerahkan GPU ke kontainer, image GPU mendeteksinya sebagai dapat dipakai, dan Whisper `small` float16 mentranskripsi 143 detik rekaman Indonesia di CUDA tanpa jatuh ke CPU. Kecepatannya belum diukur (39 detik itu termasuk memuat model dan inisialisasi CUDA). Belum dicoba: Linux dengan NVIDIA Container Toolkit dan alur penuh lewat `docker-compose.gpu.yml`. Bila GPU terlihat tetapi tak terpakai, Pengaturan, Transkripsi menyebut alasannya.
- **CLI untuk mencoba satu berkas tanpa basis data:** `cd backend && PROVIDERS_MODE=real uv run python -m metups.pipeline.cli rekaman.mp3 --language id` (butuh `uv sync --extra asr`).

### Pemisah pembicara dan pengenal suara (pyannote)

1. Di akun Hugging Face, setujui syarat model <https://hf.co/pyannote/speaker-diarization-community-1> (model suara `pyannote/wespeaker-voxceleb-resnet34-LM` terbuka), lalu buat token jenis *read*.
2. Isi `HF_TOKEN=hf_...` di `.env` (berkas ini tak masuk git; jangan ditempel ke obrolan atau tiket).
3. Bangun image dengan extra-nya (menarik torch, jadi jauh lebih besar; sekitar 13 GB dengan GPU). Dengan GPU: isi `METUPS_EXTRAS=--extra asr --extra gpu --extra pyannote` di `.env`, lalu `docker compose -f docker-compose.yml -f docker-compose.gpu.yml build`. Tanpa GPU: `docker compose build --build-arg EXTRAS="--extra asr --extra pyannote" api`. Native: `uv sync --extra asr --extra pyannote`. Cache unduhan uv dipertahankan antar build, jadi membangun ulang tak mengunduh roda yang sama lagi.
   Pendaftaran suara berjalan di layanan `api` (bukan worker), yang tak punya GPU; karena itu `api` memakai `ASR_DEVICE=auto` sendiri dan pyannote di sana berjalan di CPU.
4. Model diunduh sekali ke `/data/hf` (±60 MB). Tanpa token atau tanpa paket, sistem diam-diam kembali ke satu pembicara dan mencatat peringatan di log worker.

Bila syarat model belum disetujui atau token salah, pemrosesan gagal di tahap pemisahan dengan pesan yang menyebut halaman model dan `HF_TOKEN` (isi token tidak ikut tercetak). Pemisahan memakai `speaker-diarization-community-1` (keluaran tanpa tumpang tindih untuk disejajarkan dengan transkrip); pengenal suara memakai vektor 256 dimensi. Diukur di RTX 3050 4 GB: pemisahan pembicara memakai puncak ±2 GiB VRAM (dipesan) untuk audio 12 menit; Whisper dan pyannote bersama di GPU sekecil itu belum diukur. Docker dengan extra `pyannote` belum dicoba (menarik torch penuh, image sangat besar); jalur yang teruji adalah native.

## Data dan pencadangan

| Volume | Isi |
|---|---|
| `dbdata` | Basis data: akun, rapat, transkrip, rekap, riwayat Comi, pengaturan (kunci LLM terenkripsi), voice print. |
| `appdata` | `/data/audio/<id>` (audio asli) dan `/data/work` (sementara). |
| `caddydata` | CA internal dan sertifikat Caddy. Menghapusnya berarti semua perangkat harus memercayai CA baru. |

Cadangkan `dbdata` dan `appdata` (mis. `docker compose exec -T db pg_dump -U metups metups > metups.sql` dan salinan volume `appdata`). Simpan `SECRET_KEY` terpisah dan aman: tanpanya kunci LLM tersimpan tak bisa dibaca.

**Retensi audio:** diatur admin di Pengaturan, Penyimpanan (bawaan 90 hari). Audio lebih tua dari batas dihapus permanen oleh worker (tiap jam dan sesudah tiap job); transkrip, rekap, dan voice print tidak ikut. "Hapus segera setelah transkrip jadi" menghapus audio rapat selesai dalam beberapa menit. Menghapus audio **tidak bisa dibatalkan**.

## Memperbarui

```bash
git pull
docker compose up -d --build   # tanpa PROVIDERS_MODE: nilai di .env (bawaan real) tetap berlaku
```

Jangan mengawali perintah ini dengan `PROVIDERS_MODE=demo` pada instalasi yang nyata: variabel di shell mengalahkan `.env`, sehingga `api` dan `worker` berpindah ke mode demo dan rapat sungguhan mendapat transkrip sintetis.

Migrasi basis data berjalan saat `api` menyala. Cadangkan sebelum memperbarui versi minor.

## Keamanan

Metups dibuat untuk satu tim di **jaringan privat**. Jangan membukanya langsung ke internet; bila perlu akses dari luar, pasang VPN (mis. WireGuard atau Tailscale) dan tetap akses lewat proxy HTTPS.

**Sebelum dipakai**

- Isi `SECRET_KEY` di `.env` dengan nilai acak panjang (`openssl rand -hex 32`), jangan dikomit, dan simpan salinannya terpisah: ia mengenkripsi kunci LLM yang tersimpan, jadi mengganti atau menghilangkannya membuat kunci itu tak terbaca.
- Pakai sandi admin yang panjang (minimal 8 karakter, makin panjang makin baik). Sandi anggota hanya bisa diganti admin (menu Admin, tab Anggota; mengganti sandi mengeluarkan anggota dari semua perangkatnya).
- Buka hanya port 80 dan 443 di firewall, hanya untuk jaringan privat. `web` (3000) dan `db` (5433) terikat ke `127.0.0.1` dan tak terjangkau dari perangkat lain; jangan mengubahnya.
- Kata sandi Postgres bawaan (`metups`/`metups` di `docker-compose.yml`) hanya aman karena `db` terikat ke loopback. Pada pemasangan baru, ganti di `POSTGRES_PASSWORD` dan `DATABASE_URL` sekaligus; pada volume yang sudah ada ganti dengan `ALTER USER metups PASSWORD '...'` lalu ubah `DATABASE_URL`.

**Yang sudah dijaga**

- Cookie sesi bertanda `Secure`, `HttpOnly`, dan `SameSite=Lax`; semua permintaan yang mengubah data butuh token CSRF; sandi di-hash dengan argon2id; login dibatasi 5 kegagalan per email (dan IP) tiap 5 menit, tanpa membocorkan apakah email terdaftar.
- Anggota hanya melihat rapat tempat ia menjadi peserta (rapat orang lain tampil sebagai tidak ditemukan); percakapan Comi hanya milik pembuatnya; Comi hanya membaca rapat yang boleh dilihat penggunanya.
- Proxy mengirim header keamanan (HSTS 6 bulan, CSP tanpa bingkai dan tanpa asal luar, `nosniff`, mikrofon hanya untuk asal sendiri) dan membatasi ukuran badan permintaan (1 MiB untuk JSON termasuk login; unggahan audio 512 MiB, potongan 33 MiB, contoh suara 104 MiB). Batas unggahan audio mengikuti `MAX_UPLOAD_MB` di `.env` (bawaan 500); proxy dan aplikasi memakai angka yang sama. Variabel `.env` lain yang dibaca aplikasi (`SESSION_DAYS`, `MAX_MEETING_HOURS`, `COMI_MODE`, `EMBED_MODEL`, `LLM_*`) juga diteruskan Compose.
- Kontainer `api`, `worker`, `web`, dan `proxy` berjalan tanpa capability Linux dan tanpa kenaikan hak (`no-new-privileges`).
- Unggahan hanya diterima bila ffprobe mengenalinya sebagai audio, nama berkas dari klien tak dipakai, dan ffmpeg dibatasi pada berkas lokal.

**Batas yang diterima (ketahui sebelum memasang)**

- Admin bisa membaca semua rapat; belum ada log audit, peran penonton, atau verifikasi dua langkah. Sesi berlaku 7 hari tanpa batas waktu menganggur.
- Pembatas login hidup di memori satu proses `api` dan menghitung per email: di balik proxy semua IP tampak sama, jadi seseorang bisa mengunci akun orang lain selama 5 menit dengan menebak sandinya.
- Teks transkrip dikirim ke LLM yang kamu pilih. Alamat di luar jaringan lokal butuh konfirmasi eksplisit di Pengaturan; audio dan voice print tak pernah dikirim.
- Sertifikat HTTPS berasal dari CA internal Caddy: pasang akar CA itu di perangkat yang dipakai (lihat bagian HTTPS di atas). Image dasar (`python:3.12-slim`, `caddy:2`, `pgvector/pgvector:pg16`) tidak dipatok ke versi; bangun ulang berkala (`docker compose build --pull`) untuk mengambil perbaikan keamanan.

## Uji untuk pengembang

- **Uji asap** (seluruh jalur lewat proxy HTTPS): `bash scripts/smoke.sh` harus mencetak `SMOKE OK`.
- **Uji asap pada tumpukan terpisah** (tidak menyentuh data tumpukan sehari-hari: proyek, volume, dan port lain; proxy di 8280 dan 8443, web di 3300, db di 5543):

  ```bash
  export COMPOSE_PROJECT_NAME=metups-smoke COMPOSE_FILE="docker-compose.yml;docker-compose.smoke.yml" PROVIDERS_MODE=demo HF_TOKEN= SECRET_KEY=<acak, bukan kunci asli>
  docker compose up -d --build
  HTTP_PORT=8280 BASE_URL=https://localhost:8443 bash scripts/smoke.sh        # harus mencetak SMOKE OK
  (cd frontend && E2E_BASE_URL=https://localhost:8443 npx playwright test)   # opsional
  docker compose down -v                                                      # hapus tumpukan uji
  ```

  (Di Linux dan macOS pemisah `COMPOSE_FILE` adalah titik dua.)
- **E2E, aksesibilitas, dan gerak berkurang** (Playwright + axe) terhadap tumpukan mode demo yang sedang berjalan:

  ```bash
  cd frontend && npx playwright install chromium   # sekali
  npx playwright test
  ```

  Tanpa `E2E_ADMIN_EMAIL` dan `E2E_ADMIN_PASSWORD`, setup membuat admin sekali pakai lewat `docker compose exec` (jalankan dari mesin yang punya Docker dan folder repo). `E2E_BASE_URL` mengganti alamat (bawaan `http://localhost:3000`). Uji meninggalkan beberapa akun dan rapat berawalan "E2E"; jalankan hanya di tumpukan pengembangan.
- Uji unit web: `cd frontend && npx vitest run`; backend: `cd backend && uv run pytest`.

## Pemecahan masalah

| Gejala | Penyebab dan jalan keluar |
|---|---|
| `ports are not available: ... 127.0.0.1:3000 ... Only one usage of each socket address` | Port belum dilepas kontainer lama (Windows). Jalankan lagi `docker compose up -d web`. |
| Peringatan sertifikat di browser | CA internal belum dipercaya di perangkat itu (bagian HTTPS). |
| Tombol Rekam tak berfungsi dari perangkat lain | Membuka lewat `http://`; pakai `https://` dengan `SITE_ADDRESS` sesuai alamat yang dibuka. |
| Rapat berstatus "Gagal" di tahap transkripsi | Lihat pesan galat di halaman rapat: paket `faster-whisper` tak terpasang di image (build tanpa `EXTRAS`), model tak bisa diunduh (jaringan ke Hugging Face), atau berkas bukan audio. |
| Rekap gagal "LLM belum dikonfigurasi" | Admin belum mengisi Model AI. Setelah diisi, tekan "Buat ulang rekap" di rapat. |
| Comi menjawab "tidak bisa dihubungi" | Server LLM mati atau alamatnya salah; periksa di Pengaturan dengan "Tes koneksi". |
| `api` gagal start dengan `ModuleNotFoundError` | Image lama; `docker compose up -d --build`. |
| Admin terkunci keluar | `docker compose exec api python -m metups.cli create-admin ...` membuat admin baru. |
