# Changelog

Semua perubahan penting Metups dicatat di sini. Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/) dan penomoran mengikuti [Semantic Versioning](https://semver.org/lang/id/) (`MAJOR.MINOR.PATCH`).

## Aturan versi (wajib untuk agen)

1. **Patch (`x.y.Z`)** naik **setiap satu tugas di rencana kerja (`TODO.md`, lokal dan tidak dikomit) selesai** dan setiap perbaikan bug sesudahnya. Contoh: 0.0.1, 0.0.2, 0.0.3.
2. **Minor (`x.Y.0`)** naik **setiap satu slice selesai** (demo slice lolos); patch kembali ke 0. Contoh: setelah S0 selesai versi menjadi 0.1.0.
3. **Major** tetap `0` selama pengembangan. Versi **1.0.0** hanya dirilis setelah S11 selesai dan pemilik menyetujui.
4. Setiap perubahan dicatat dulu di bagian `[Unreleased]`; saat tugas selesai, **pindahkan** entrinya ke bagian versi baru bertanggal (`## [x.y.z] - YYYY-MM-DD`) dan kosongkan `[Unreleased]`.
5. Kategori entri: **Added**, **Changed**, **Fixed**, **Removed**, **Security**. Tulis satu baris per perubahan, dalam bahasa Indonesia, sebut id tugas (mis. `S0.1`).
6. Samakan versi teratas dengan `backend/pyproject.toml` dan `frontend/package.json`; `scripts/check_version.py` (dibuat di S0.6) memeriksanya.
7. Jangan menaruh rahasia (API key, token, kata sandi) di berkas ini.

## [Unreleased]

## [1.8.1] - 2026-12-18

### Fixed
- S22.5: variabel di `.env` yang dibaca aplikasi tetapi tak tercantum di `x-backend-env` Compose diam-diam tak berpengaruh di Docker: `MAX_UPLOAD_MB`, `MAX_MEETING_HOURS`, `SESSION_DAYS`, `COMI_MODE`, `EMBED_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. Kini semuanya diteruskan ke `api` dan `worker` dengan nilai bawaan yang sama seperti di kode. Tes baru di `backend/tests/test_compose_env.py` menggagalkan setiap pengaturan di `.env.example` yang dibaca aplikasi tetapi tak diteruskan (merah dulu: delapan nama di atas).
- Batas unggahan audio di proxy (`docker/Caddyfile`, S22.2) kini mengikuti `MAX_UPLOAD_MB`, bukan angka tetap 512 MiB; `proxy` ikut menerima variabel itu. Diverifikasi: dengan `MAX_UPLOAD_MB=2`, 1 MiB lolos dan 3 MiB ditolak 413; di tumpukan smoke dengan `MAX_UPLOAD_MB=64` dan `SESSION_DAYS=3`, nilai sampai ke kontainer api, `SMOKE OK`, dan audio 70 MB ditolak 413.

### Changed
- Ruling: `LLM_API_KEY` dari `.env` kini ikut ke lingkungan kontainer `api` dan `worker` (sebelumnya tak sampai). Biayanya bila salah: kunci terbaca lewat `docker inspect` oleh siapa pun yang punya akses Docker di server; pola yang sama dengan `HF_TOKEN`. Pilihan admin di UI tetap diutamakan, dan kunci yang disimpan lewat UI terenkripsi di basis data.
- Ruling: batas proxy untuk audio memakai `MAX_UPLOAD_MB` MiB persis (tanpa tambahan untuk pembungkus multipart), sehingga berkas yang hanya beberapa ratus byte di bawah batas aplikasi bisa ditolak proxy dengan 413 dan bukan pesan aplikasi. Biayanya bila salah: pesan galat yang kurang ramah di tepi batas.

## [1.8.0] - 2026-12-18

### Security
- S22.4: bagian "Keamanan singkat" di `docs/DEPLOY.md` menjadi "Keamanan": daftar sebelum dipakai (`SECRET_KEY` acak dan disimpan terpisah, sandi admin panjang, hanya port 80 dan 443 di firewall, mengganti kata sandi Postgres bawaan pada pemasangan baru dan pada volume yang sudah ada), apa yang sudah dijaga, dan batas yang diterima (admin membaca semua rapat, tanpa log audit atau verifikasi dua langkah, pembatas login per email di satu proses, teks transkrip ke LLM pilihan, CA internal Caddy, image dasar tak dipatok). `SECURITY.md` menambah ringkasan yang dikeraskan dan yang tidak, dan apa yang di luar cakupan laporan.
- Slice S22 (audit keamanan untuk dipakai sebagai self-hosted) selesai: pembatas login tanpa kebocoran memori (1.7.9), header keamanan dan batas ukuran badan di proxy (1.7.10), kontainer tanpa capability (1.7.11), panduan (1.8.0). Telaah kode tidak menemukan celah otorisasi, injeksi, atau XSS; temuan nyata ada di lapisan pemasangan.

### Changed
- Ruling: audit dikerjakan sebagai telaah kode manual (mode panduan) dengan verifikasi pada tumpukan nyata, bukan audit penuh multi-agen dengan berkas laporan. Biayanya bila salah: cakupan tak tercatat per unit; yang tidak ditelaah mendalam: tahap diarisasi dan embedding pyannote terhadap berkas jahat (hanya lewat ffprobe dan daftar format), perilaku pustaka pihak ketiga di luar `pip-audit` dan `npm audit` (0 temuan), dan uji penetrasi dinamis.
- Diperiksa dan tidak diubah: kebijakan sandi minimal 8 karakter, batas login per email (bukan per IP), sesi 7 hari tanpa batas menganggur, `/api/health` publik tanpa isi sensitif, `/users` memperlihatkan nama anggota aktif kepada semua anggota (sengaja, untuk pemilih peserta).
- Temuan terbuka dicatat di rencana lokal (S22.5): variabel `.env` (`MAX_UPLOAD_MB`, `SESSION_DAYS`, dan lainnya) tak diteruskan Compose ke api, sehingga tak berpengaruh di Docker.

## [1.7.11] - 2026-12-18

### Security
- S22.3: kontainer `api`, `worker`, `web`, dan `proxy` di `docker-compose.yml` kini berjalan dengan `no-new-privileges` dan `cap_drop: ALL` (anchor `x-hardening`); `proxy` menambah kembali hanya `NET_BIND_SERVICE` untuk port 80 dan 443. Proses di dalam kontainer yang disusupi tak bisa naik hak lewat biner setuid dan tak punya capability Linux (tanpa `CAP_SYS_ADMIN`, `CAP_NET_RAW`, dan lainnya). `db` tak diubah.
- Diverifikasi di tumpukan smoke (proyek terpisah): kelima kontainer naik sehat, `SMOKE OK` (proxy HTTPS, masuk, buat rapat, unggah, pemrosesan demo, rekap, audio Range, Comi lewat SSE, kesehatan admin). Opsi terpasang sesuai `docker inspect`.

### Changed
- Ruling: `db` dikecualikan dari `cap_drop` karena entrypoint Postgres membutuhkan `CHOWN`, `SETUID`, `SETGID`, dan lainnya saat menyiapkan volume. Biayanya bila salah: kontainer database tetap memiliki capability bawaan Docker.
- Ruling: kontainer `api` dan `worker` tetap berjalan sebagai root (hanya tanpa capability), tidak pindah ke pengguna biasa. Memindahkan pemilik ke pengguna biasa membuat volume `appdata` yang sudah ada (berkas milik root) tak bisa ditulis setelah pembaruan, jadi butuh langkah migrasi manual bagi pemilik. Biayanya bila salah: lolos dari kontainer lewat celah kernel masih memberi root di host pada mesin tanpa user namespace.
- Belum diverifikasi: worker mode `real` pada GPU (`docker-compose.gpu.yml`) dengan opsi baru, karena menjalankannya mengganggu GPU yang dipakai tumpukan harian; `cap_drop` tidak memengaruhi akses perangkat GPU, tetapi belum dijalankan.

## [1.7.10] - 2026-12-18

### Security
- S22.2: `docker/Caddyfile` kini mengirim header keamanan di setiap jawaban: `Strict-Transport-Security` (6 bulan), `X-Content-Type-Options: nosniff` (audio dan unduhan tak bisa ditebak ulang sebagai HTML), `Referrer-Policy: same-origin`, `Permissions-Policy` (mikrofon hanya untuk asal sendiri; kamera, lokasi, pembayaran, USB mati), dan `Content-Security-Policy` (`default-src 'self'`, tanpa objek dan tanpa bingkai: `object-src 'none'`, `frame-ancestors 'none'`, `connect-src`, `form-action`, `base-uri` hanya asal sendiri; `img-src` dan `media-src` menambah `blob:` untuk pemutar dan unduhan). Header `Server` dibuang.
- S22.2: batas ukuran badan permintaan di proxy. FastAPI menyangga unggahan multipart di disk sebelum aplikasi memeriksa ukurannya, dan login publik membaca JSON utuh ke memori, sehingga siapa pun (login publik: tanpa akun) bisa memenuhi disk atau memori api. Kini: rute JSON termasuk login 1 MiB, unggahan audio 512 MiB (batas aplikasi 500 MB), potongan rekaman 33 MiB (batas aplikasi 32 MiB), contoh suara 104 MiB (5 x 20 MiB). Badan chunked tanpa `Content-Length` juga ditolak 413.
- Telaah kode yang mendasari S22 (tanpa temuan lain di jalur kode): hanya `/health` dan `/auth/login` yang publik dari 45 rute; setiap rute berparameter id lewat `visible_meeting_ids` atau `_owned` (rapat orang lain: 404); CSRF diperiksa untuk setiap metode pengubah; kunci LLM terenkripsi (HKDF + Fernet) dan tak pernah dikembalikan; unggahan lewat daftar format ffprobe, tanpa nama dari klien, `-protocol_whitelist file`; tanpa SQL mentah, tanpa `shell=True`, tanpa `innerHTML` di frontend.

### Added
- `backend/tests/test_caddyfile.py`: penjaga bahwa header dan batas ukuran tetap ada di `docker/Caddyfile` (repositori ini tanpa CI, jadi tes lokal satu-satunya pagar). Merah pada Caddyfile lama (8 gagal), hijau pada yang baru.

### Changed
- Ruling: HSTS `max-age=15552000` (6 bulan) tanpa `includeSubDomains` dan tanpa `preload`. Biayanya bila salah: peramban yang pernah membuka Metups lewat nama host akan menolak http biasa untuk host itu selama 6 bulan, dan sertifikat CA internal yang rusak tak bisa dilewati dengan satu klik (alamat IP tak terpengaruh: HSTS diabaikan untuk IP).
- Ruling: CSP memakai `script-src 'self' 'unsafe-inline'` dan `style-src 'self' 'unsafe-inline'` karena Next.js menyisipkan skrip hidrasi sebaris dan gaya sebaris tanpa nonce. Biayanya bila salah: CSP tidak menahan skrip sebaris yang disisipkan penyerang; tetapi tidak ada sink XSS di frontend (tanpa `dangerouslySetInnerHTML`), dan CSP tetap menutup pemuatan dari asal lain, pembingkaian, objek, dan pengiriman data keluar lewat `connect-src`. Bila nonce diperlukan, butuh middleware Next dan render dinamis.
- Ruling: batas ukuran unggahan di proxy ditulis tetap (512 MiB dan seterusnya) menyesuaikan batas aplikasi bawaan. Biayanya bila salah: bila `MAX_UPLOAD_MB` kelak dinaikkan, Caddyfile harus dinaikkan juga (kini variabel itu pun tak diteruskan Compose ke api, lihat catatan S22.5 di rencana lokal).
- Diverifikasi dengan Caddy sungguhan: `caddy validate`; `curl` ke tumpukan smoke (header lengkap, `Server` hilang, 413 untuk 3 MB ke login baik dengan Content-Length maupun chunked, 413 untuk 34 MiB potongan, 105 MiB contoh suara, 514 MiB audio; 200 di bawah batas); Chromium sungguhan dengan skrip Playwright memuat masuk, beranda, daftar dan detail rapat, rapat baru, suara, Comi, admin: nol pelanggaran CSP dan nol galat konsol; `<audio>` memuat `/api/meetings/{id}/audio`; ekspor lewat `blob:` jalan; iframe ke `/login` diblokir (`frame-ancestors 'none'`).

## [1.7.9] - 2026-12-18

### Security
- S22.1: pembatas login (`LoginRateLimiter`) menyimpan satu kunci untuk setiap email yang pernah diperiksa, termasuk yang tak pernah gagal dan yang kegagalannya sudah kedaluwarsa, sehingga penyerang tanpa login bisa membuat memori api tumbuh tanpa batas dengan email acak. Kini memeriksa kunci tak dikenal tak mencatat apa pun, dan sapuan kunci kedaluwarsa jalan sekali per jendela waktu (bukan tiap permintaan, agar banjir kegagalan tak menjadi beban CPU). Tes baru `test_limiter_memory_does_not_grow_with_attacker_keys`.

### Changed
- Ruling: kunci pembatas tetap di memori proses (tanpa tabel atau Redis) dan tidak ada batas keras jumlah kunci; memori terbatas oleh laju permintaan kali jendela 300 detik. Biayanya bila salah: banjir sangat besar dalam lima menit masih bisa memakai puluhan MB sebelum disapu.

## [1.7.8] - 2026-12-18

### Removed
- S21.13: atas keputusan pemilik setelah banjir email GitHub, semua otomatisasi repositori dihapus: `.github/workflows/ci.yml` (CI), `.github/dependabot.yml` (PR pembaruan otomatis), dan `.github/PULL_REQUEST_TEMPLATE.md`. Di GitHub: GitHub Actions dimatikan dan perbaikan keamanan otomatis Dependabot (yang membuka PR sendiri) dimatikan; peringatan keamanan Dependabot tetap aktif. Penjaga satu-satunya sekarang adalah tes lokal sebelum merge.

### Changed
- Tidak boleh ada kontributor sembarangan: pembuatan pull request dibatasi untuk kolaborator (`pull_request_creation_policy=collaborators_only`); pemelihara satu-satunya kolaborator. Isu tetap terbuka untuk laporan dan pertanyaan. `CONTRIBUTING.md`, `README.md`, `AGENTS.md`, dan `docs/RELEASING.md` disesuaikan (kontribusi kode hanya atas undangan; tanpa CI; tanpa Dependabot).
- Ruling: isu dibiarkan terbuka (hanya PR yang dibatasi) karena pemilik menyebut kontributor, bukan pelapor. Biayanya bila salah: orang asing masih bisa membuka isu dan berkomentar.
- Batas yang tidak bisa diubah: fork tidak dapat dimatikan pada repositori publik milik pengguna, jadi orang asing tetap bisa membuat fork salinannya sendiri, tetapi tidak bisa mengusulkan perubahan lewat PR ke repositori ini.

## [1.7.7] - 2026-12-18

### Fixed
- S21.12: dua tes di `frontend/tests/meetings-bulk.test.tsx` (ekspor zip) gagal di Node 22, versi yang dipakai CI, karena badan `Response` berupa Blob jsdom yang tidak diterima undici di Node 22 (lulus di Node 26 lokal). Kini badannya byte biasa. Seluruh suite frontend lulus di Node 22: 782 dari 782. Ketahuan dari run CI pertama di GitHub (backend dan cek versi sudah hijau di Linux).
- Dependabot membuka 10 PR (bump mayor TypeScript 7, Node 25, Python 3.15, `av` 18 yang sengaja dibatasi `<17`, dan lainnya) begitu konfigurasinya terbit, semuanya merah. Konfigurasi kini hanya membuka pembaruan minor dan patch, mengabaikan `av` dan bump `python` dan `node` pada image Docker, dengan batas 2 sampai 3 PR terbuka per ekosistem. Kesepuluh PR lama ditutup dengan komentar.

### Changed
- Ruling: lompatan versi mayor dan bump image dasar dikerjakan sengaja oleh pemelihara, bukan PR otomatis. Biayanya bila salah: pembaruan keamanan pada versi mayor tidak datang otomatis (peringatan keamanan Dependabot tetap aktif).
- Pelajaran: CI memakai Node 22 sedangkan mesin pengembang memakai Node 26; `npx -p node@22 node ./node_modules/vitest/vitest.mjs run` menjalankan suite dengan Node 22 tanpa Docker.

## [1.7.6] - 2026-12-18

### Added
- S21.9: repositori GitHub siap produksi. `.github/workflows/ci.yml` (backend `pytest` dengan Postgres pgvector dan ffmpeg, frontend `tsc` dan `vitest`, pemeriksaan versi), formulir isu (bug dan permintaan fitur) dengan menutup isu kosong dan tautan pelaporan keamanan privat, templat PR, `dependabot.yml` (uv, npm, GitHub Actions, Docker; bulanan, dikelompokkan), `CODEOWNERS`, `CODE_OF_CONDUCT.md` (versi ringkas Contributor Covenant 2.1), `docs/RELEASING.md` (teks About, topik, daftar pengaturan, cara menerbitkan snapshot, menandai, dan membuat Release), gambar social preview `docs/media/social-preview.png` (1280×640, 67 KB) beserta sumbernya, badge versi di README, tautan kode etik di CONTRIBUTING.
- `AGENTS.md`: tree memuat `.github/` dan `CODE_OF_CONDUCT.md`; aturan penerbitan kini mewajibkan tag `vX.Y.Z` beranotasi pada snapshot dan Release, tanpa `git push --tags` (tag lokal menunjuk riwayat privat).

### Changed
- Ruling: CI memasang extra `asr` (faster-whisper) karena dua tes `test_asr_settings` butuh `huggingface_hub`; sebelum itu 2 tes gagal di Linux. Setelah perbaikan seluruh backend lulus di Linux (Docker, Python 3.12): 1001 lulus, 3 dilewati, sama dengan lokal.
- Ruling: job `setup-asr` tidak dimasukkan ke CI. Empat tes TUI kehabisan waktu di kontainer Linux yang dibatasi memori (lulus di Windows); sebabnya belum diketahui (S21.10). Biayanya bila salah: tes TUI tidak dijalankan otomatis.
- Halo gradien radial di gambar social preview dibuang (aura hanya untuk Rekam dan Comi menurut `DESIGN.md`).
- Tag kini terlihat di GitHub: snapshot diberi tag `v1.7.6` beranotasi (nama lokal `public/v1.7.6`); tag lokal `v0.0.0` sampai `v1.7.6` tetap tidak didorong.

### Belum terbukti
- Workflow CI belum pernah berjalan di GitHub; job frontend dan pemeriksaan versi belum dijalankan di Linux (hanya di Windows). Badge CI sengaja belum dipasang di README.
- About, topik, Release (dengan MP4), unggah social preview, dan pengaturan keamanan repo butuh autentikasi GitHub (`gh` tidak terpasang); lihat `docs/RELEASING.md`.

## [1.7.5] - 2026-12-18

### Changed
- S21.8: `AGENTS.md` mencatat identitas snapshot publik: penulis dan pencatat komit adalah `LyKhan77 <228195309+LyKhan77@users.noreply.github.com>`, bukan email pribadi di konfigurasi git lokal, dan tanpa trailer atribusi. Atas permintaan pemilik, `main` di GitHub ditimpa dengan snapshot baru dari pohon ini (komit lama `6c593d0` memuat trailer `Co-Authored-By`, email pribadi, `TODO.md`, dan dua rencana kerja).
- Ruling: penimpaan memakai `--force-with-lease` terhadap `6c593d0` supaya gagal bila ada yang mengubah `main` di sela-sela. Biayanya bila salah: komit lama masih bisa tampil lewat tautan SHA langsung di GitHub sampai dibersihkan server GitHub; menghapusnya pasti hanya lewat dukungan GitHub atau repositori dibuat ulang.

## [1.7.4] - 2026-12-18

### Changed
- S21.7: struktur proyek di `AGENTS.md` kini berbentuk tree beranotasi. Alur kerja di `AGENTS.md` disesuaikan: komit `docs:` terpisah untuk mencatat hash tidak diperlukan lagi karena `TODO.md` tidak dikomit; kenaikan versi dan entri CHANGELOG ikut komit perubahannya.
- Permintaan pemilik: `TODO.md` dan rencana kerja (`docs/superpowers/plans/`) masuk `.gitignore` dan dilepas dari pelacakan git (`git rm --cached`); berkas lokalnya tetap ada. Rujukan ke `TODO.md` di dokumen yang terbit (`README.md`, `CONTRIBUTING.md`, `docs/spikes/RESULTS.md`, komentar di `Sidebar.tsx`, aturan versi di CHANGELOG) disesuaikan agar tidak menunjuk berkas yang tak ada di repo.
- Snapshot yang sudah terbit di GitHub (`6c593d0`) belum berubah: ia masih memuat `TODO.md` dan kedua rencana sampai snapshot baru didorong atas persetujuan pemilik.

## [1.7.3] - 2026-12-18

### Added
- S21.6: `AGENTS.md` di akar repo, panduan untuk agen pengodean AI dan kontributor: ikhtisar proyek, stack, fitur, struktur, perintah, konvensi, alur kerja, rujukan ke `CHANGELOG.md` dan `TODO.md` untuk keadaan terkini, dan aturan penting dari pemilik (tanpa atribusi AI di mana pun, rencana tidak dikomit, selalu gunakan skill yang relevan, tanyakan rencana yang perlu divalidasi, ringkasan setelah tugas, perbarui dokumen inti, komit tiap perubahan fungsi, cabang baru untuk fitur di luar konteks).
- Aturan tambahan dari saya (diusulkan, bisa diubah): jangan pernah mendorong riwayat atau tag lokal ke `origin` (terbit hanya lewat snapshot), perlakuan rahasia, keselamatan proses dan data (hanya hentikan proses sendiri, jangan sentuh tumpukan Docker pemilik, tak hapus volume tanpa persetujuan lingkup), kejujuran hasil (audio uji itu sintetis), dan suite penuh sebelum merge ke `main`.

### Changed
- `docs/superpowers/plans/` masuk `.gitignore` (aturan "jangan komit rencana"); dua rencana yang sudah terlanjur dilacak dan terbit tidak dihapus dan menunggu keputusan pemilik. `CONTRIBUTING.md` menunjuk `AGENTS.md`.
- Komit mulai sekarang tanpa trailer `Co-Authored-By`; komit lama (termasuk snapshot yang sudah terbit di GitHub) masih memuatnya dan tidak saya ubah tanpa izin.

## [1.7.2] - 2026-12-18

### Changed
- S21.5: pembersihan pohon berkas sebelum terbit di GitHub. Pemindaian menemukan sisa alamat internal yang lolos dari pembersihan 1.0.8: tiga alamat IP LAN privat (di tes, contoh, dokumen, dan mockup), alias dan nama server uji, serta nama host DGX. Kini diganti alamat contoh generik (`192.168.1.x`) dan kata "server GPU uji"; baris catatan server GPU di `TODO.md` ditulis ulang tanpa detail jaringan. Tak ada token, kunci, atau sandi sungguhan di pohon (hanya placeholder dan string uji). Backend 157 dan frontend 104 tes terkait lulus.
- Koreksi: sebelumnya saya menyebut berkas sekarang sudah bersih dari alamat internal; itu hanya benar untuk alamat publik. Riwayat git lama tetap memuat alamat itu, jadi terbit sebagai satu commit snapshot.

## [1.7.1] - 2026-12-18

### Changed
- S21.4: master 16:9 disusun ulang mengikuti umpan balik pemilik ("16x9 berbeda dengan 9x16, tidak ada demo rekaman transkripnya"). Bab nyata "Not a mockup" kini bab 01 tepat setelah reveal (semula bab 06 di detik 40, setelah lima bab tiruan berdata English lain), menggantikan adegan Record dan Transcribe tiruan. Master menjadi 56,7 detik (semula 68,6), bab: Not a mockup, Names on every line, Every claim cites its source, Ask Comi, Yours to run, ajakan umpan balik. Susunan itu kini sama dengan 9:16.
- Narasi master bab nyata dibuat ulang (`vo-master-live`) agar klaim "unggah berkas" dan "Whisper di perangkatmu, bahasa terdeteksi sendiri" tetap terucap setelah Record dan Transcribe tiruan dibuang; dimulai 0,1 detik dari awal bab supaya selesai sebelum sesi sumber diputar.
- Bed musik master disambung ulang (5 hitungan disisipkan di groove menggantikan 24 hitungan; kurva loudness mulus, jarak kick tetap), GIF README `promo.gif` dan `live-demo.gif` dibuat ulang dari master baru. Loudness master −16,0 LUFS, puncak −1,0 dBFS.
- Ruling: adegan Record dan Transcribe tiruan tidak dihapus dari kode (tidak dipakai potongan mana pun sekarang). Biayanya bila salah: kode mati di `promo/src/promo/scenes`.

### Belum terbukti
- Sambungan musik baru belum didengar manusia; saya tidak bisa memutar audio.

## [1.7.0] - 2026-12-18

### Added
- S21.2: bab "Not a mockup" di video promo: rekaman layar nyata aplikasi memproses rekaman test case `rapat-tiga-orang.wav` (150 detik, Indonesia, tiga pembicara) lewat pipeline sungguhan di Docker (Whisper `large-v3-turbo` di RTX 3050 4 GB, pyannote, rekap oleh OpenCode Go). Master 16:9 kini 68,6 detik (bab 06 setelah Ask Comi, 15 detik) dan potongan 9:16 35,8 detik (bab pertama menggantikan adegan rekam-dan-transkrip tiruan, 11,8 detik). Jam "REAL TIME" di layar mengikuti waktu nyata dari penanda tahap (run master: 01:46 dari tombol "Start processing" sampai hasil; transkripsi ±9 detik, pemisahan pembicara ±7 detik, rekap LLM ±85 detik). Saat kutipan "00:37 · Rani" diklik, potongan rekaman asli (4,4 detik) diputar sinkron dengan pemutar di layar.
- Skrip: `promo/scripts/live-api.mjs` (daftarkan ulang suara dengan klip pendaftaran test case; proses percobaan), `record-live.mjs` (tangkapan layar JPEG resolusi penuh lewat `Page.captureScreenshot` dengan cap waktu, profil desktop 1280×720 skala 1,5 dan ponsel 432×768 skala 2,5), `build-live.mjs` (merakit klip dan pemetaan waktu nyata ke waktu klip). GIF README `docs/media/live-demo.gif` dan satu paragraf "A real run, not a mockup" di README.
- Narasi baru (`vo-master-live`, `vo-cut-live`) dan dua bed musik baru yang disambung pada hitungan (`music-16x9-live`, `music-9x16-live`; tempo terukur 95,75 BPM).

### Changed
- Ruling: bab ini memakai rekaman layar nyata sebagai pengecualian dari ruling 1.6.0 (UI tiruan); bab lain tetap tiruan dari token dan label asli. Biayanya bila salah: gaya campuran dalam satu video.
- Ruling: "test case" di repo hanyalah rekaman sintetis (suara ElevenLabs); rekaman rapat manusia belum pernah diberikan pemilik. Video menyebutnya "test recording", bukan rapat nyata. Biayanya bila salah: bila pemilik memberi rekaman manusia, bab ini perlu direkam ulang.
- Ruling: suara Rani, Dimas, dan Sari di tumpukan smoke didaftarkan ulang dengan klip pendaftaran test case (dengan persetujuan yang sama, tumpukan uji milik sendiri). Biayanya bila salah: rapat demo English lama tak lagi cocok namanya bila diproses ulang.
- Ruling: musik tidak dibuat ulang; bed lama dipotong pada hitungan ke-55 (master) atau ke-9 (vertikal) lalu 24 atau 9 hitungan sebelumnya diulang, supaya hasilnya deterministik dan tanpa kredit tambahan. Kurva loudness di sambungan mulus dan jarak antar-kick tetap ±0,6 detik, tetapi belum didengar manusia. Biayanya bila salah: sambungan terdengar kasar dan bed perlu dibuat ulang lewat ElevenLabs.
- Ruling: kecepatan hanya diubah di bagian setup (×4 sampai ×5,5), menunggu pipeline (×23 sampai ×29), dan hasil sampai klik (×1,7 sampai ×2); setelah klik 1×. Tak ada bingkai buatan.
- Ruling: di rekaman ponsel pemilih bahasa disembunyikan lewat CSS karena terpotong di rel sempit (cacat aplikasi, S21.3 terbuka); tak ada fitur yang disembunyikan.
- Adegan `RecordTranscribe` (`rt`) tidak lagi dipakai potongan vertikal tetapi tetap ada di kode.

### Belum terbukti
- Hasil sambungan musik belum didengar manusia; tampilan bab di ponsel sungguhan dan pemutaran di X, Instagram, dan TikTok belum diuji.
- Transkrip test case memuat kesalahan nyata (misalnya "Amolik, saya kensal" untuk "Boleh saya usul?" dan "Setuju." yang dikaitkan ke Rani); video tidak mengklaim angka akurasi.

## [1.6.1] - 2026-12-18

### Fixed
- S21.1: halaman rapat kini menampilkan lencana "Diproses", tahap, dan persen setelah unggah. Sebelumnya rapat dimuat berstatus `queued`, job lalu berjalan, tetapi tampilan hanya menunggu status `processing` dari server yang tidak pernah dimuat ulang, sehingga pengguna melihat "Menunggu giliran" sampai pemrosesan selesai (kecuali halaman dimuat ulang). Kini rapat dimuat ulang sekali saat job mulai berjalan. Ketahuan dari rekaman layar nyata untuk video promo. 1 tes baru (merah dulu), frontend 782 lulus.

## [1.6.0] - 2026-12-17

### Added
- Video promo di `promo/` (Remotion): master 16:9 (53,6 detik, X) dan potongan 9:16 (30,2 detik, Instagram Reels dan TikTok), 60 fps, dengan narasi English, musik latar, dan efek suara dari ElevenLabs (MCP dan API). Bab: Record, Transcribe, Speakers, Cited recap, Ask Comi, Yours, lalu penutup yang mengajak memberi masukan lewat akun X pemilik (foto profil di dalam cincin logo) dan alamat GitHub. VFX: butiran film, gangguan RGB, getar kamera, debu yang tersedot ke satu titik, kilau anamorfik, batang layar lebar, dan peralihan bab berupa iris cincin. Storyboard dan daftar klaim: `docs/promo/STORYBOARD.md`.
- Isi layar di video **berasal dari keluaran pipeline sungguhan**, bukan dikarang: rapat demo English tiga pembicara (suara ElevenLabs, aman ditayangkan) diproses di Docker (Whisper `large-v3-turbo` di GPU, pyannote mengenali Rani, Dimas, dan Sari dengan skor 0,95, 0,92, dan 0,85, ringkasan berkutip oleh OpenCode Go), dan dua pertanyaan Comi ditanyakan lewat API (satu dijawab berkutip, satu dijawab "I found no discussion of ..."). `promo/scripts/build-demo-data.py` menyusun `demo/demo.json` dari keluaran itu. Chip kutipan di video sama dengan aplikasi (warna pembicara, waktu, nama).
- README produksi (Inggris): logo beranimasi SVG (tema gelap dan terang, `docs/media/metups-logo-*.svg`, jalan di GitHub tanpa JavaScript), GIF hero dari video, GIF tutorial pemakaian yang direkam dari aplikasi asli (`promo/scripts/record-tutorial.mjs`), GIF tutorial pemasangan, diagram alur pipeline (mermaid), tabel fitur, dan bagian privasi. Ditambah `CONTRIBUTING.md` dan `SECURITY.md`.

### Changed
- Ruling: video memakai UI tiruan yang dibangun dari token dan label asli (bukan rekaman layar), supaya geraknya bisa diatur per bingkai dan dua rasio berasal dari satu set adegan; teksnya tetap keluaran nyata. Biayanya bila salah: tampilan bisa menyimpang tipis dari aplikasi bila UI berubah (daftar label ada di adegan).
- Ruling: musik dibuat dua variasi per rasio dan dipilih yang hantaman pertamanya jatuh paling dekat dengan reveal produk (3,4 detik, lalu digeser 0,39 detik); variasi lain dibuang. Puncak audio ditahan di bawah 0 dBFS dengan limiter (`promo/scripts/limit-audio.sh`; render mentah +0,5 dBFS); hasil akhir -15,6 LUFS (master) dan -14,5 LUFS (vertikal), puncak -1,0 dBFS.
- Audio yang dihasilkan (`promo/public/audio`) dan audio rapat demo (`promo/demo/audio`) tidak ikut git; skrip pembuatnya ikut.

### Belum terbukti
- Video belum diunggah ke X, Instagram, atau TikTok; GitHub memutar MP4 di README hanya bila diunggah lewat editor web (seret dan lepas), jadi README memakai GIF. Hak komersial musik dan suara mengikuti paket ElevenLabs pemilik (Starter). Belum diuji di layar ponsel sungguhan: teks UI di potongan 9:16 kecil (20 piksel logis pada bingkai 1080 lebar).

## [1.5.1] - 2026-12-17

### Fixed
- Pendaftaran suara gagal (HTTP 500, "Found no NVIDIA driver on your system") pada tumpukan GPU: layanan `api` ikut membaca `ASR_DEVICE=cuda` dari `.env` (ditulis skrip pemasangan untuk worker), padahal `api` tak punya GPU dan pengenal suara (pyannote) berjalan di proses `api`. Kini `api` memakai `ASR_DEVICE: auto` sendiri; worker tetap mengikuti `.env`. Tes `test_compose_env.py`.

### Added
- `METUPS_EXTRAS` di `.env` (dibaca `docker-compose.gpu.yml`) menentukan extra yang dibangun ke image, bawaan `--extra asr --extra gpu`; tambah `--extra pyannote` untuk pemisah pembicara dan pengenal suara. Ini membuat image yang membawa pyannote bisa dibangun ulang dengan `docker compose up -d --build` tanpa mengulang argumen.

### Changed
- `backend/Dockerfile` memakai cache build untuk unduhan uv (`--mount=type=cache`): menaikkan versi mengubah `pyproject.toml` dan `uv.lock`, yang membatalkan lapisan dependensi, dan tanpa cache semua roda (CUDA, torch; belasan menit dan beberapa GB) diunduh ulang. Kini build ulang memakai roda yang sudah ada di cache.
- Ruling: pyannote di image GPU memakai roda torch bawaan PyPI, yang saat ini CUDA 13; driver di laptop pengembang bisa saja lebih tua, jadi pyannote berjalan di CPU bila CUDA 13 tak tersedia (tetap berfungsi). Whisper (CTranslate2) memakai pustaka CUDA 12 dari extra `gpu`. Biayanya bila salah: diarisasi lebih lambat di mesin tanpa driver CUDA 13.

## [1.5.0] - 2026-12-17

### Added
- Logo Metups (pilihan pemilik 2026-12-18: usulan B, cincin dan titik): cincin gading dengan takik kecil tempat satu titik aura-pink duduk. Komponen `LogoMark` (cincin mengikuti warna teks sekitarnya, titik selalu `--aura-pink`, id mask unik per tanda, dekoratif kecuali diberi `label`), berkas `docs/design/logo/metups-mark.svg` (latar gelap) dan `metups-mark-light.svg` (latar terang), dan bagian "Logo" di `DESIGN.md` (warna, ruang kosong, ukuran terkecil 16px, alasan bentuknya diam dan tertutup: supaya tak terbaca sebagai ikon loading).
- Animasi tanda untuk intro dan video promo: `docs/design/logo/animasi.html` (empat gerak, tombol putar ulang dan layar penuh untuk merekam; yang dipilih B: titik menggambar cincin dalam satu putaran lalu duduk di takiknya dengan satu denyut, ±2 detik) dan lembar perbandingan `docs/design/logo/index.html`.

### Changed
- Sidebar dan halaman masuk memakai `LogoMark` menggantikan titik merah muda 9px; favicon (`frontend/src/app/icon.svg`) kini tanda yang sama di atas kanvas gelap. Di sidebar yang menyempit, tanda itu tetap tampil sebagai ikon.
- Ruling: tanda dibuat dari lingkaran dengan mask (bukan busur bergap) supaya takiknya melengkung mengikuti titik; id mask dibuat unik lewat `useId` karena beberapa tanda bisa ada di satu halaman. Biayanya bila salah: mask di SVG sangat jarang bermasalah di peramban lama.
- Ruling: versi pertama B (cincin dengan busur berwarna yang terbuka) dibuang karena terbaca sebagai ikon loading; yang dipakai cincin tertutup dengan satu titik.

### Belum terbukti
- Tanda di ukuran favicon 16px pada layar beresolusi rendah dan di Firefox atau Safari (dilihat di Chromium saja), dan nama "Metups" belum diperiksa ketersediaannya sebagai merek. Image web Docker belum dibangun ulang dengan logo baru. Animasi intro belum dijadikan video.

## [1.4.1] - 2026-12-17

### Fixed
- Model transkripsi yang sudah pernah diunduh tidak lagi diunduh ulang oleh pemasangan di Docker. Penyebabnya: cache Hugging Face di host (mis. dari uji native) dan volume Docker `appdata` adalah dua tempat berbeda, jadi `large-v3-turbo` yang sudah ada di host diunduh lagi (±1,6 GB) ke volume. Kini `plan_for` memasang cache host read-only ke kontainer unduhan (`-v <cache host>:/seed:ro`) bila model itu utuh di sana (berkas `model.bin` ada), dan `download-asr --seed /seed` menyalinnya ke volume. TUI menandai model itu ("sudah ada") dan bertanya "Salin ... dari cache host" alih-alih "Unduh". Target native memakai cache host itu sendiri, jadi tak perlu apa-apa.
- `download-asr` dan tombol Unduh di web memeriksa cache lokal lebih dulu (`local_files_only`) dan tidak menyentuh jaringan bila modelnya sudah lengkap; jaringan hanya dipakai untuk berkas yang kurang. Perintahnya mencetak "sudah ada di cache; tidak diunduh ulang" bila sudah ada.

### Changed
- Ruling: yang disalin ke volume adalah folder model dari cache host (bukan menautkan cache host ke worker), supaya worker tetap hanya bergantung pada volumenya sendiri dan tetap jalan di server tanpa cache host. Biayanya bila salah: model yang disalin memakan ruang dua kali (host dan volume) sampai volume dibersihkan.
- `AsrModel.repo`: repositori Hugging Face tiap model di katalog, dijaga tes terhadap `faster_whisper.utils._MODELS`.

## [1.4.0] - 2026-12-17

### Added
- **`node scripts/setup-asr.mjs`**: antarmuka terminal (TUI, TypeScript dengan Ink) untuk memilih model transkripsi, atas permintaan pemilik 2026-12-18. Langkah pertamanya **memilih bahasa** (Indonesia atau English; `--lang id|en` melewatinya), lalu perangkat yang terdeteksi, tabel model (WER, memori, perangkat, muat atau tidak) yang dipilih dengan panah dan Enter, pertanyaan y/n untuk membangun image dan mengunduh model, dan kemajuan langkah-langkahnya. `--yes` menjalankan alur yang sama tanpa TUI (teks biasa) untuk skrip; tanpa terminal dan tanpa `--yes` ia menolak bertanya (kode keluar 2). Kata-kata alasan sama dengan layar Pengaturan, Transkripsi. Kodenya di `tools/setup-asr` (paket sendiri dengan `package-lock.json`; `scripts/setup-asr.mjs` memasangnya sekali dengan `npm ci`).
- `python -m metups.setup_asr --json`: analisis perangkat sebagai satu dokumen JSON berisi kode dan angka (bukan kalimat), termasuk rencana per model (isi `.env` dan perintah build, unduh, dan jalankan). Berkas contoh di `tools/setup-asr/test/fixtures` dijaga tes Python `test_ui_fixtures_match_the_json_output`; perubahan skema atau angka di Python membuatnya gagal sampai contoh diperbarui.

### Changed
- Ruling: hanya ada **satu perekomendasi**, yaitu `recommend()` di Python. TUI hanya tampilan di atasnya (membaca `--json`; penulisan `.env` tetap lewat Python yang byte-exact dan atomik). Alasannya: tab Pengaturan, Transkripsi dan `recommend-asr` memakai Python yang sama, dan salinan kedua di TypeScript akan menyimpang (tab bilang "Direkomendasikan X" sedangkan pemasangan bilang Y). Biayanya bila salah: host harus punya **Node.js 22+ dan Python 3.10+** (Ink 8 mensyaratkan Node 22; Python sudah dipakai README untuk membuat `SECRET_KEY`).
- Ruling: `python scripts/setup-asr.py` dipertahankan sebagai versi teks yang hanya butuh Python, untuk server tanpa Node. Biayanya bila salah: dua pintu masuk untuk satu alur (logikanya tetap satu, di `metups.setup_asr`).
- Ruling: TUI menanyakan build dan unduh lebih dulu, lalu menjalankan semuanya berurutan (tulis `.env`, bangun, unduh). Versi teks Python membangun sebelum menanyakan unduhan. Biayanya bila salah: tak ada; hanya urutan pertanyaan.
- Perintah `docker compose` dan `uv` untuk build, unduh, dan jalankan kini disusun satu kali, di `plan_for` (Python); TUI tak mengenal susunan berkas compose.

### Belum terbukti
- TUI diuji dengan tes otomatis (49 tes: bahasa, argumen, pencarian Python, alur teks, layar Ink dengan tekanan tombol) dan dijalankan di pseudo-terminal Windows (`winpty`): pilihan bahasa, panah, `q`, dan `--no-write` sampai akhir. **Belum** dijalankan dari awal sampai akhir dengan build dan unduh sungguhan dari TUI, di Windows Terminal atau PowerShell asli, atau di Linux dan macOS.

## [1.3.1] - 2026-12-17

### Fixed
- `scripts/setup-asr.py` menulis `.env` dalam mode teks, sehingga di Windows berkas berakhir baris LF berubah menjadi CRLF seluruhnya (dan CRLF bisa menjadi `\r\r\n`), padahal `.env` berisi rahasia dan harus berubah hanya pada tiga baris `ASR_*`. Kini berkas dibaca dan ditulis sebagai bita apa adanya, dan penulisannya atomik (berkas sementara di folder yang sama lalu `os.replace`), jadi kegagalan di tengah tidak merusak `.env` asli. Tes di `test_setup_asr.py`.

## [1.3.0] - 2026-12-17

### Added
- Rekomendasi model transkripsi menurut perangkat (S17, permintaan pemilik 2026-12-17). Katalog tujuh model Whisper dengan WER bahasa Indonesia dari makalah Whisper (large-v3 dan turbo ≈ perkiraan dari pernyataan resmi OpenAI, diberi tanda), rumus memori yang cocok dengan angka terbit faster-whisper, dan `recommend()`: model paling akurat yang **muat** (memori dengan ruang sisa, GPU 85 persen dan RAM 70 persen setelah menyisihkan pyannote bila `HF_TOKEN` terisi; di CPU juga perkiraan waktu proses tidak lebih lambat dari durasi rapat). Kecepatan CPU hanya dikalibrasi pada satu pengukuran dan sengaja pesimis.
- **`python scripts/setup-asr.py`** (hanya pustaka standar, dijalankan di host sebelum membangun Docker): mendeteksi CPU, RAM, dan GPU, memperhitungkan batas mesin virtual Docker dan menguji apakah Docker bisa menyerahkan GPU (`docker run --gpus all ... nvidia-smi`), menampilkan tabel, membiarkan pengguna memilih (Enter = rekomendasi), menulis `ASR_MODEL`, `ASR_DEVICE`, `ASR_COMPUTE_TYPE` ke `.env` tanpa menyentuh baris lain, membangun image (dengan `docker-compose.gpu.yml` bila GPU), dan mengunduh model ke volume Docker. Alurnya: pilih, bangun, unduh, jalankan. `--yes`, `--model`, `--target native|docker`, `--no-build`, `--no-download`, `--no-write`.
- Perintah `python -m metups.cli download-asr [--model M]` dan `recommend-asr [--apply]`.
- Worker melaporkan perangkat yang sungguh terlihat kontainer (tiap 5 menit); Pengaturan, Transkripsi menampilkan perangkat itu, model dengan kecocokan dan alasannya, tanda Direkomendasikan, tombol Unduh dengan kemajuan, dan pemberitahuan di Pengaturan selama model belum dipilih. Pilihan di layar tersimpan di basis data dan berlaku untuk rapat berikutnya tanpa restart.
- Extra `gpu` (`nvidia-cublas-cu12`, `nvidia-cudnn-cu12`) dan `docker-compose.gpu.yml` yang diperbaiki; `LD_LIBRARY_PATH` di Dockerfile.

### Changed
- Ruling: `.env` yang diubah menimpa pilihan lama di layar. Worker mencatat `ASR_*` yang terakhir terlihat; bila berbeda (skrip pemasangan dijalankan lagi lalu `docker compose up -d`), pilihan layar dibuang. Tanpa ini pilihan lama di layar diam-diam mengalahkan `.env` baru. Biayanya bila salah: pengubahan `.env` yang tak disengaja ikut membuang pilihan layar.
- Ruling: pemasangan model dibuat opsional, bukan wajib. Bila dilewati, model bawaan diunduh saat rapat pertama diproses dan Pengaturan menampilkan pemberitahuan sampai admin memilih. Biayanya bila salah: rapat pertama lambat.
- Koreksi: dokumen sebelumnya menyebut Docker di laptop pengembang tak bisa memakai GPU. Itu salah (diuji tanpa `--gpus all`). Dengan `--gpus all` kontainer melihat RTX 3050 dan Whisper `small` float16 berjalan di CUDA dari dalam image GPU (143 detik rekaman, 27 segmen, bahasa id). `docs/DEPLOY.md`, `docs/spikes/ASR_MODELS.md`, dan `docker-compose.gpu.yml` diperbaiki.
- `HF_HUB_DISABLE_XET=1` bawaan di `docker-compose.yml`; `npm ci` di Dockerfile web mengulang saat jaringan putus.

### Belum terbukti
- Kecepatan GPU (39 detik itu termasuk memuat model dan inisialisasi CUDA), WER `large-v3` dan turbo pada bahasa Indonesia, Linux dengan NVIDIA Container Toolkit, GPU AMD (tak didukung), dan skrip pemasangan pada Linux dan macOS (hanya Windows dan tes unit dengan perintah palsu).

## [1.2.2] - 2026-12-17

### Changed
- Admin bawaan menjadi "John Doe" (mengikuti kebiasaan internasional, permintaan pemilik 2026-12-17): `python -m metups.cli create-admin --email ...` tanpa `--name` kini membuat admin bernama John Doe (email tetap wajib, supaya tak ada akun admin dengan alamat yang bisa ditebak). Contoh di README dan `docs/DEPLOY.md` memakai `john.doe@example.com` dan "John Doe". Tes di `test_auth.py`.

### Added
- `docs/spikes/ASR_MODELS.md`: bahan S17 (rekomendasi model ASR menurut perangkat): WER Whisper dari makalah (FLEURS Indonesia dan Inggris, LibriSpeech, AMI), batas yang jujur (angka Indonesia untuk large-v3 dan turbo tidak terbit, hanya perkiraan dari pernyataan resmi), rumus memori yang cocok dengan dua pengukuran terbit, dan apa yang terlihat oleh kontainer Docker. S17 di TODO.md menunggu jawaban pemilik.

## [1.2.1] - 2026-12-17

### Fixed
- **Mode demo menyesatkan di Pengaturan, Model AI.** Dengan `PROVIDERS_MODE=demo`, transkrip, rekap, dan jawaban Comi memakai penyedia sintetis dan mengabaikan model yang diatur admin, sementara "Tes koneksi" tetap menguji model itu dan menjawab OK. Pemilik menguji model langganan (OpenCode Go) di tumpukan uji berstatus demo, tes koneksi OK, tetapi rekap rapat "Uji Monetisasi" hanya berisi teks "(demo)". Kini `GET /api/admin/settings` menyertakan `providers_mode` dan layar Model AI menampilkan catatan "Mode demo" yang menyebut bahwa model di bawahnya belum dipakai sampai `PROVIDERS_MODE=real`. Tes backend dan frontend.
- `docker-compose.yml` menetapkan `HF_HUB_DISABLE_XET=1` secara bawaan: unduhan model Whisper lewat transport Xet macet tanpa galat di dalam kontainer (CPU 0 persen, 2,8 MB dalam 10 menit lebih), sedangkan unduhan HTTP biasa selesai (model `small`, 464 MB, beberapa menit). Bukti hanya satu kejadian; kembalikan dengan `HF_HUB_DISABLE_XET=0` bila tak dibutuhkan.

### Verified
- Pada tumpukan uji Docker yang dijalankan dengan `PROVIDERS_MODE=real ASR_MODEL=small ASR_DEVICE=cpu`, rapat "Uji Monetisasi" (rekaman 117 detik, bahasa Indonesia) diproses ulang: Whisper `small` di CPU menghasilkan 21 segmen dengan bahasa terdeteksi `id`, lalu rekap dibuat oleh model `deepseek-v4.1-flash` lewat OpenCode Go (`POST https://opencode.ai/inference/go/v1/chat/completions` menjawab 200, jadi header sesi OpenCode berfungsi) dengan ringkasan yang sesuai isi transkrip. Ini bukti pertama jalur real di image Docker dan pertama untuk penyedia berlangganan sungguhan. Isi rekap belum diperiksa kesetiaannya terhadap rekaman.
- Backend 894 lulus, frontend 759 lulus.

## [1.2.0] - 2026-12-17

### Rilis minor: S16 selesai (penyedia AI siap pakai), umpan balik pemilik 2026-12-17

### Added
- **Penyedia siap pakai di Pengaturan, Model AI:** pilihan "Penyedia" dengan 14 preset (OpenRouter, OpenCode Zen, OpenCode Go, OpenAI, Google Gemini, Groq, Together AI, Mistral AI, DeepSeek, Cerebras, Fireworks AI, xAI, serta Ollama dan LM Studio untuk server lokal) yang mengisi Base URL, tautan dokumentasi resmi masing-masing, dan catatan khusus (Docker untuk server lokal, model gratis OpenCode). Alamat yang diketik sendiri tetap "Kustom". Semua lewat klien OpenAI-compatible yang sudah ada; tak ada kode per penyedia.
- **"Muat daftar model":** `POST /api/admin/llm/models` membaca `GET {alamat}/models` untuk alamat dan kunci yang belum disimpan, mengembalikan id model terurut tanpa duplikat (awalan `models/` milik Gemini dibuang, maksimum 1000), dan antarmuka mengisinya ke daftar saran kolom Model ID. Galat tampil sebagai kalimat jelas dan kunci tak pernah ikut pesan.
- Header `x-opencode-session` (id sesi tetap per klien) dan `User-Agent: Metups/<versi>` untuk host `opencode.ai`: server OpenCode menolak model Go tanpa id sesi (`MissingSessionID`, terkonfirmasi langsung ke servernya).
- Hasil "Tes koneksi" kini mengikuti bahasa permintaan.
- Tes: backend `test_llm_providers.py` (header, daftar model, aturan kunci, endpoint, bahasa), frontend `llm-providers.test.ts` dan `llm-provider-ui.test.tsx`.

### Changed
- **Keamanan:** kunci API tersimpan kini hanya dipakai untuk host yang sama dengan tempat ia disimpan. Sebelumnya, mengganti alamat tanpa mengetik kunci baru mempertahankan kunci lama, sehingga berpindah dari satu penyedia ke penyedia lain akan mengirim kunci penyedia lama ke penyedia baru. Kini kunci itu dibuang (`key_for`), antarmuka memberi catatan "kunci tersimpan tidak ikut dipakai", dan pemuat daftar model mengikuti aturan yang sama.
- Ruling: alamat OpenCode memakai awalan `/inference/...` (dokumentasi resmi saat ini); alias lama `/zen/v1` dan `/zen/go/v1` masih hidup dan tetap dikenali sebagai penyedia yang sama. Ruling: preset bersifat data statis di frontend, bukan konfigurasi server, karena alamat penyedia jarang berubah dan tiap pemasangan tetap bisa memakai "Kustom".

### Verified
- Dicek langsung ke server (tanpa kunci): `GET /models` publik di OpenCode Zen dan Go (kedua awalan), OpenRouter (472 model); menjawab 401 atau 403 tanpa kunci di OpenAI, Groq, Together, Mistral, DeepSeek, Cerebras, Fireworks, dan xAI (rutenya ada); Gemini menjawab 404 tanpa kunci pada `/models`. Rute `chat/completions` OpenCode ada (galat model, bukan 404) dan Go menolak tanpa sesi. Lewat antarmuka sungguhan pada tumpukan Docker, memuat daftar OpenCode Zen menghasilkan 132 model dan OpenRouter 472 model.
- Backend 892 lulus (3 dilewati), frontend 757 lulus.

### Belum terbukti
- **Belum ada kunci API sungguhan yang dicoba** ke penyedia berbayar mana pun: rekap (JSON mode) dan Comi (tool calling) di atas model hosting belum dijalankan. Perilaku berbeda antarpenyedia menurut dokumentasi mereka: Groq tak mendukung streaming dan tool use bersama structured outputs; Cerebras menolak `tools` dan `response_format` sekaligus pada sebagian model; DeepSeek butuh instruksi JSON eksplisit dan menolak `tool_choice` tertentu pada mode berpikir; `json_object` tidak dinyatakan untuk Gemini dan Together; xAI tak punya halaman chat completions pada dokumentasi yang dibaca. Rekap sudah toleran (penguraian JSON longgar dan dua percobaan ulang); jalur Comi tanpa tool tersedia lewat `COMI_MODE=fallback`.
- Header sesi OpenCode hanya diuji dengan transport tiruan dan respons galat server; belum dengan kunci Go sungguhan.

## [1.1.1] - 2026-12-17

### Changed
- `docker-compose.smoke.yml`: proxy tumpukan uji kini hanya mendengarkan di `127.0.0.1` (bukan semua antarmuka) dan HTTP memakai port 8280 (8080 dipakai aplikasi lain di mesin pemilik). Resep di `docs/DEPLOY.md` disesuaikan.

## [1.1.0] - 2026-12-17

### Rilis minor: S15 selesai (bahasa otomatis id/en dan antarmuka dua bahasa)

**Isi rilis** (rinciannya di entri 1.0.1 sampai 1.0.8): deteksi bahasa ASR terbatas Indonesia atau Inggris (`detected_language`); antarmuka Indonesia dan English per pengguna (`users.locale`, `PATCH /api/me`, `Accept-Language`); pesan galat server menurut bahasa; rekap mengikuti bahasa rapat, Comi dan ekspor mengikuti bahasa akun; label pembicara bawaan dirender per bahasa; `README.md` dan `LICENSE` (MIT, Lee Khan); alamat internal diganti placeholder.

### Fixed
- Bahasa yang dipilih di bilah samping langsung ditarik kembali ke nilai akun yang lama: efek `AppShell` yang menyelaraskan bahasa dengan akun bergantung pada bahasa saat ini, sehingga setiap pilihan memicunya lagi dan mengembalikan nilai `GET /api/me` yang basi. Ditemukan oleh Playwright pada image Docker (tes unit tak melihatnya karena memakai `LocaleSwitcher` tanpa `AppShell`). Kini bahasa akun hanya diadopsi sekali per muat akun. Tes regresi di `appshell.test.tsx`.

### Added
- `frontend/e2e/language.spec.ts` (4 uji): halaman masuk berganti bahasa dengan `<html lang>` yang bertahan setelah muat ulang dan axe bersih di kedua bahasa, bahasa tersimpan di akun dan lima layar utama bersih axe dalam English, peramban baru yang masuk dengan akun English langsung berbahasa English, halaman rapat tanpa teks "Pembicara".
- `docker-compose.smoke.yml` dan resep di `docs/DEPLOY.md`: tumpukan uji asap pada proyek Compose, volume, dan port terpisah (db 5543, web 3300, proxy 8080 dan 8443) sehingga tak menyentuh data tumpukan sehari-hari.

### Verified
- Image `api` dan `web` dibangun dari Dockerfile (extra bawaan `asr`), `bash scripts/smoke.sh` mencetak `SMOKE OK` lewat proxy HTTPS (login, unggah, pemrosesan, rekap, audio Range, Comi SSE, kesehatan admin), Playwright penuh 42 dari 42 lulus pada tumpukan itu (mode demo), lalu tumpukan dihapus (`down -v`).
- Backend 874 lulus dan 3 dilewati; frontend 728 lulus; `tsc` bersih.

### Belum terbukti (selain daftar di 1.0.0)
- Deteksi bahasa pada `large-v3-turbo` di GPU dan WER empat skenario sintetis sesudah perubahan (perlu worker real dihentikan sementara); hanya model `tiny` di CPU yang diuji dengan faster-whisper asli.
- Image dengan extra `pyannote` dan GPU belum dibangun; uji asap memakai mode demo.
- Rapat yang berganti bahasa di tengah jalan; admin tanpa jejak audit; tak ada peran penonton.
- Tumpukan real milik pemilik masih menjalankan kode lama sampai API dan worker dimuat ulang (migrasi 0003 dan 0004).

## [1.0.8] - 2026-12-17

### Changed
- `LICENSE`: pemegang hak cipta menjadi Lee Khan (keputusan pemilik 2026-12-17).
- Hostname dan alamat internal di berkas yang dilacak git diganti dengan placeholder atas persetujuan pemilik: server LLM publik lama menjadi `llm.example.com`, alias server GPU menjadi server GPU uji, alamat VPN menjadi alamat VPN, alamat LAN menjadi alamat privat generik (tetap rentang privat, jadi tes deteksi jaringan lokal tak berubah), dan nama server LLM LAN menjadi `server LAN` dengan model `lan-model`. Tak ada kata sandi atau token di berkas itu sebelumnya. 176 tes backend dan 74 tes frontend yang menyentuhnya lulus. **Riwayat git tidak ditulis ulang**; lihat TODO.md "Checkpoint 2026-12-17 malam" untuk cara menerbitkan tanpa nama lama.
- Ruling: jejak audit admin dan peran penonton tidak dibangun sebelum rilis (rekomendasi, diikuti pemilik). Alasan: tim penguji kecil dan tepercaya, dan kedua fitur menambah tabel, API, dan UI yang belum diminta. Biaya bila salah: admin membaca rapat tanpa jejak, dan tamu tak bisa diberi akses baca terbatas. Sudah tertulis sebagai batas di README; bangun jejak audit lebih dulu bila diminta.

## [1.0.7] - 2026-12-17

### Added
- `README.md` (English) untuk rilis publik: fitur, mulai cepat Docker, arsitektur, pengembangan, dan batas yang diketahui (termasuk "tidak dikeraskan untuk internet publik", satu bahasa per rapat, admin membaca semua rapat tanpa jejak audit).
- `LICENSE` MIT, pemegang hak cipta sementara "Metups contributors" (pemilik perlu mengganti dengan nama yang tepat).

### Changed
- `frontend/Dockerfile`: `npm ci` mengulang unduhan (`--fetch-retries=6`, jeda 15 sampai 120 detik) karena percobaan build pertama gagal dengan ECONNRESET di jaringan yang tak stabil. `backend/.dockerignore` kini mengecualikan `data` (konteks build tak lagi ikut mengirim audio lokal).
- Ruling: lisensi MIT (bukan Apache-2.0). MIT lebih singkat dan hanya mewajibkan pemberitahuan hak cipta tetap ada; Apache-2.0 menambah pemberian paten eksplisit dan klausa pembalasan paten. Biaya bila salah: kontributor korporat yang butuh jaminan paten harus meminta Apache-2.0; ganti `LICENSE` sebelum ada kontribusi pihak lain.

### Checkpoint
- Build image Docker belum selesai (dihentikan atas permintaan pemilik); lihat TODO.md "Checkpoint 2026-12-17 malam".

## [1.0.6] - 2026-12-17

### Added
- Bahasa isi (S15.5), sesuai keputusan pemilik 2026-12-17: **rekap** ditulis dalam bahasa rapat (`detected_language`; kosong atau tak dikenal = Indonesia). Prompt sistem, pesan percobaan ulang, dan penggabungan bagian rapat panjang tersedia dalam English; kunci JSON rekap (`ringkasan`, `topik`, `keputusan`, `action_items`, `pertanyaan_terbuka`) tak berubah sehingga data tersimpan sama untuk kedua bahasa. Label pembicara bawaan dalam transkrip yang dikirim ke model ditulis "Speaker N" untuk rapat English.
- **Comi** menjawab dalam `users.locale` penanya: prompt sistem English, serta pesan "tidak ditemukan" (`list_meetings`, `search_transcript`, `list_action_items`, `get_meeting`) dalam bahasa itu; tanggal English memakai format ISO agar tak rancu hari-bulan.
- **Ekspor `.md`** (satu rapat dan massal): judul bagian, kata "PIC/tenggat", catatan kaki, laporan `_dilewati.txt` (namanya tetap), tanggal, dan label pembicara bawaan mengikuti bahasa akun yang mengekspor; isi rekap tak diterjemahkan.
- Tes `test_content_language.py` (19) untuk prompt, rekap per bahasa rapat (termasuk `None` dan bahasa tak dikenal), ekspor, laporan lewati, dan Comi. Backend 874 lulus, 3 dilewati.

### Changed
- Ruling: rekap mengikuti bahasa rapat sedangkan judul ekspor dan jawaban Comi mengikuti bahasa akun (usulan disetujui pemilik). Rapat yang berganti bahasa di tengah jalan: rekapnya memakai bahasa hasil deteksi tunggal. Biaya bila salah: rekap English untuk rapat yang sebagian besar berbahasa Indonesia bila deteksi keliru; perbaikannya Proses ulang dengan bahasa dipilih.

## [1.0.5] - 2026-12-17

### Added
- Label pembicara bawaan tampil dalam bahasa antarmuka (S15.5, sebagian): "Pembicara N" tetap tersimpan sebagai teks Indonesia di basis data, tetapi `localizeSpeaker()` menampilkannya sebagai "Speaker N" pada layar berbahasa English (transkrip, daftar pembicara, dialog nama, kutipan Comi). Nama yang diketik dan orang terpasang tak diubah. Tes `speaker-label.test.ts`; frontend 727 lulus.

### Belum (S15.5, menunggu keputusan pemilik)
- Bahasa rekap, jawaban Comi, dan ekspor `.md`. Usulan: rekap mengikuti bahasa rapat (`detected_language`), Comi mengikuti bahasa antarmuka akun, judul ekspor mengikuti bahasa rapat.

## [1.0.4] - 2026-12-17

### Added
- Pesan galat server menurut bahasa permintaan (S15.4). `MetupsError(message, **params)` membawa pesan sumber (teks Indonesia, bertanda `{param}` bila perlu) dan nilainya; `metups/i18n.py` memuat katalog `EN` (±75 pesan termasuk lima pesan galat Comi) dan memilih bahasa dari `Accept-Language` (hanya `id` atau `en`, bobot `q` dihormati, selain itu Indonesia). Klien web kini mengirim `Accept-Language` sesuai bahasa layar pada `apiFetch`, aliran Comi, dan unggahan; peristiwa SSE `error` Comi mengikuti `users.locale`.
- Tes `test_error_locale.py` (21): penguraian header, `str(galat)` tetap Indonesia terisi, terjemahan dengan parameter, galat tanpa dan dengan sesi, dan dua tes AST yang menjaga katalog: setiap pesan literal pada `raise` sub-kelas `MetupsError` harus punya terjemahan English, tak boleh ada pesan f-string, tak boleh ada entri katalog tanpa pemakai, dan placeholder kedua bahasa harus sama. Frontend: `api-locale.test.ts`.

### Changed
- Pesan f-string (`audio`, `voice`, `meetings`, `settings`, `summary`, klien LLM) diubah menjadi pesan bertanda `{param}`; teks Indonesia yang dihasilkan tak berubah, jadi tes lama tak berubah.
- Ruling: `services/assistant/tools.py` dikecualikan dari katalog karena pesannya untuk model (hasil alat), bukan untuk pengguna. Galat pydantic 422 (bentuk daftar) sudah diterjemahkan di klien ("Data yang dikirim tidak valid."). Pesan kegagalan yang tersimpan di tabel `jobs` (kolom `error`) tetap teks Indonesia saat dibuat; biaya bila salah: admin berbahasa English melihat alasan kegagalan job dalam bahasa Indonesia.

### Verified
- Backend 855 lulus, 3 dilewati. Frontend 725 lulus, `tsc` bersih.

## [1.0.3] - 2026-12-17

### Added
- Seluruh teks antarmuka tersedia dalam Indonesia dan English (S15.3): 527 pesan di `src/i18n/messages/{id,en}.ts` untuk komponen, halaman, `lib/*.ts` (`stageLabel`, `micMessage`, `captureNotice`, `formatIdle`, `formatDuration`, nama hari dan bulan, status Comi), judul dan teks halaman masuk, dan kalimat pendaftaran suara. Kalimat yang dibacakan pengguna ada versi Inggrisnya agar pembaca Inggris tak membaca bahasa Indonesia.
- Angka desimal mengikuti bahasa (koma di Indonesia, titik di Inggris) pada ukuran berkas dan ruang disk; bentuk jamak Inggris lewat `_one` dan `_other`.
- Tes: `english.test.tsx` merender bilah samping, halaman masuk, paginasi, jalur minggu, dan halaman admin (tiga tab dan dialog undang) dalam English lalu memindai teks dan atribut (`aria-label`, `placeholder`, `title`, `alt`) dari kata Indonesia; `dates-en.test.ts` untuk tanggal, durasi, selang waktu, ukuran, tahap, dan pesan mikrofon; `i18n.test.ts` kini juga memastikan tak ada pesan Inggris yang sekadar salinan Indonesia kecuali nama yang memang sama (daftar putih eksplisit).

### Changed
- `COMI_LABELS` menjadi `COMI_LABEL_KEYS`, `CAPTURE_NOTICE` menjadi `captureNotice()`, `statusOf()` mengembalikan label terjemahan. `ConfirmDialog` dan `ParticipantPicker` tak lagi punya teks bawaan Indonesia di parameter.
- Ruling: modul non-React (`api.ts`, `lib/*.ts`) memakai `t()` dengan bahasa global yang diisi provider; komponen yang memanggilnya ikut digambar ulang karena induknya memakai `useT()` atau `useLocale()`. Biaya bila salah: sebuah komponen yang terisolasi dari induknya bisa menampilkan bahasa lama sampai digambar ulang.
- Ruling: tanggal tetap dalam zona Asia/Jakarta (WIB) untuk kedua bahasa.

### Belum (dikerjakan di S15.4 dan S15.5)
- Pesan galat dari server masih berbahasa Indonesia; nama pembicara bawaan "Pembicara N" masih teks tersimpan; rekap, Comi, dan ekspor belum mengikuti bahasa.

## [1.0.2] - 2026-12-17

### Added
- Kerangka i18n frontend (S15.2): kamus bertipe `src/i18n/messages/{id,en}.ts` (Indonesia sumber kebenaran kunci), `translate`/`t` murni, `I18nProvider`, `useT()`, `useLocale()`, bentuk jamak lewat `Intl.PluralRules` (`kunci_one`/`kunci_other`), `{placeholder}` disisipkan harfiah. Tanpa bahasa di URL. Tanpa provider semuanya berbahasa Indonesia, jadi tes komponen lama tak berubah. Tes paritas menjaga kedua kamus: kunci sama, tak ada yang kosong, bentuk jamak lengkap, placeholder sama.
- `users.locale` (`id` atau `en`, bawaan `id`, migrasi 0004 yang bisa dibalik, CHECK di basis data); `GET /api/me` dan login mengembalikan `locale`; `PATCH /api/me {locale}` (CSRF wajib, selain `id` atau `en` ditolak 422, hanya akun sendiri).
- `LocaleSwitcher` (Indonesia | English, nama bahasa selalu dalam bahasanya sendiri, `aria-pressed`) di bilah samping dan halaman masuk. Kuki `metups_locale` dibaca layout server sehingga `<html lang>` benar sejak render pertama (axe memeriksanya); judul meta mengikuti bahasa.

### Changed
- Ruling: setelah masuk, akun adalah sumber kebenaran bahasa (pilihan di perangkat lain ikut). Pengecualian: bila peramban sudah punya pilihan bahasa (kuki) yang berbeda dari akun saat masuk, pilihan itu disimpan ke akun; gagal menyimpan memakai bahasa akun. Gagal menyimpan dari pemilih bahasa tak ditampilkan (pilihan tetap berlaku di peramban ini). Biaya bila salah: pengguna yang berganti perangkat sesekali melihat bahasa akunnya, bukan bahasa peramban terakhir.
- Layout akar kini dinamis (membaca kuki), jadi halaman tak lagi dirender statis; aplikasi memang di balik login.
- Teks antarmuka belum diterjemahkan (S15.3): hanya pemilih bahasa yang berbahasa Inggris saat ini.

### Verified
- Backend: tes baru `test_locale.py` (profil, ganti bahasa, tolak kode lain, CSRF, hanya akun sendiri); `test_auth`, `test_models` lulus. Frontend: 711 lulus (31 baru), `tsc` bersih.

## [1.0.1] - 2026-12-17

### Added
- Deteksi bahasa otomatis yang dibatasi ke Indonesia atau Inggris (S15.1). Bila tak ada bahasa yang diminta, `FasterWhisperASR` mengambil bagian berucap (VAD Silero), memeriksa sampai tiga jendela 30 detik yang tersebar, menjumlahkan probabilitas `id` dan `en`, dan mentranskripsi dengan pemenangnya (`pick_language`; seri atau tanpa bukti: `id`). Bahasa lain dibuang karena Whisper sering menamai bahasa Indonesia "ms" atau "jw". `ASR_LANGUAGE` atau bahasa yang diminta tetap melewati deteksi.
- Kolom `meetings.detected_language` (migrasi 0003, bisa dibalik) menyimpan bahasa yang benar-benar dipakai ASR; `meetings.language` tetap bahasa yang DIMINTA (null = otomatis), sehingga arti proses ulang tak berubah. Penyedia ASR mengisi `last_language`; penyedia tanpa atribut itu meninggalkan kolom kosong.

### Changed
- `POST /api/meetings/{id}/reprocess` hanya menerima `language` `id` atau `en` (atau null); kode lain, termasuk `ms` dan `jw`, ditolak 422.
- Ruling: satu bahasa per rapat, ditentukan dari tiga jendela. Rapat yang berganti bahasa penuh di tengah jalan akan mentranskripsi bahasa yang minoritas dengan buruk; `multilingual=True` milik faster-whisper tak bisa dibatasi ke dua bahasa, jadi tak dipakai. Jalan naiknya: deteksi per jendela dengan `clip_timestamps`.

### Verified
- Backend 824 lulus, 3 dilewati. Uji asap faster-whisper nyata (model `tiny`, CPU) lewat jalur `decode_audio`, VAD, dan `detect_language`: empat rekaman sintetis Indonesia terdeteksi `id`, satu klip sintetis Inggris terdeteksi `en`.
- **Belum diukur:** deteksi pada `large-v3-turbo` di GPU, dan WER empat skenario sintetis setelah perubahan (perlu menghentikan worker mode real sementara; izin pemilik).

## [1.0.0] - 2026-12-17

Rilis pertama Metups: perekam rapat self-hosted dengan transkripsi lokal, rekap berkutipan, identitas pembicara lewat suara terdaftar, dan asisten Comi.

### Isi rilis
- **Rapat dan akses (S2, S3):** akun dan peran; peserta menentukan siapa yang boleh melihat rapat (admin melihat semua); unggah audio sampai status pemrosesan.
- **Transkrip dan pembicara (S4, S6):** Whisper `large-v3-turbo` (faster-whisper, GPU) dengan pembicara anonim dari pyannote; suara terdaftar dengan persetujuan, pencocokan suara per rapat (hanya peserta), dan koreksi manual yang tak pernah mengubah voice print.
- **Rekam di browser (S5):** unggah per potongan sehingga rekaman tak hilang saat koneksi putus, HTTPS lewat Caddy, dan (S14) pemulihan rekaman yang terputus.
- **Rekap (S7):** ringkasan, topik, keputusan, tugas, dan pertanyaan terbuka, semuanya berkutipan `segment_ids` yang divalidasi terhadap transkrip; suntingan menjadi versi baru; ekspor Markdown.
- **Comi (S8):** asisten dengan tool-calling dan streaming yang menjawab dari rapat yang boleh dilihat penanya, lengkap dengan kutipan.
- **Admin dan pengerasan (S9, S10):** anggota, model LLM (kunci terenkripsi), retensi audio, kesehatan sistem.
- **Antarmuka (S12, S13, S14):** halaman Rapat (tabel padat dengan pencarian isi transkrip, saringan, urutan, halaman), Beranda aktivitas harian, serta aksi rapat: ubah judul dan peserta, proses ulang dengan pilihan bahasa dan nama pembicara dipertahankan, hapus permanen, ekspor dan hapus massal.

### Yang sudah dibuktikan
- Backend 807 tes lulus (3 dilewati), web 680; Playwright 38 spek (axe di 1440 dan 390 px) lulus pada putaran terakhir kecuali satu tes urutan yang berbalapan, yang sudah dibuat menunggu dan lulus 3 dari 3 saat dijalankan sendiri. Seluruh cabang direview oleh reviewer segar pada model paling mampu; temuan kritis dan penting diperbaiki dengan tes (0.11.1 sampai 0.11.3).
- Dijalankan nyata di laptop (RTX 3050 4 GB): Whisper dan pyannote bersama (VRAM nyaris penuh pada audio 12 menit), LLM LAN `lan-model` (tool-calling, JSON mode, rekap berkutipan, Comi utuh), rapat uji dan rapat terputus yang dipulihkan.
- Audio sintetis ElevenLabs: WER `id` sama dengan otomatis, pembicara terdaftar dikenali dan tamu tak terdaftar tidak dicocokkan. Ini hanya membuktikan jalurnya bekerja.

### Belum terbukti (jangan dibaca sebagai klaim rilis)
- **S1.3 dan S6.5:** WER bahasa dan kalibrasi ambang suara (0,55 / margin 0,05) pada rekaman rapat nyata. Hasil sintetis terlalu optimistis dan ambang tidak disetel ulang darinya.
- **S1.2 dan S5.2:** merekam dari perangkat kedua di LAN lewat HTTPS dengan CA Caddy dipercaya.
- **Docker:** image dengan extra `pyannote` dan GPU belum pernah dibangun; semua bukti di atas berasal dari menjalankan secara native.
- Proses ulang dan "Lanjut merekam" dengan Whisper dan pyannote nyata di perangkat nyata (pemutaran hasil sambungan terbukti di Chromium dengan WebM sintetis).
- Pencocokan suara nyata pada rapat sungguhan (belum ada pendaftaran yang diuji), rapat panjang dengan banyak pembicara, dan beban bersamaan.
- Tes `assistant.test.tsx` yang kadang gagal: penyebab diidentifikasi, perbaikan ditunda (lihat 0.11.1).

### Batas yang diketahui
- Pilihan massal hanya untuk halaman yang tampil; pencarian isi transkrip memakai `ILIKE` tanpa indeks; antrean job tanpa indeks unik parsial; enam minor yang ditunda tercatat di 0.11.1.
- Ruling yang bisa dibalik: "Perlu dicek" hanya menghitung pembicara belum dikenali bila ada suara terdaftar (0.10.2). Pemilik belum menjawab pertanyaan aslinya.

### Pekerjaan sebagian yang tercatat sebelumnya (dipindah dari `[Unreleased]`)
- Rencana: pemilik memilih Beranda konsep B dan halaman Rapat konsep D (2026-12-16) dari kanvas desain. TODO menambah slice S12 (halaman Rapat), S13 (Beranda baru) dan S14 (aksi rapat, menunggu persetujuan pemilik), sebelum S11. Ruling: ekspor dan hapus massal pada tabel D ditunda ke S14; S12 tak menampilkan kotak centang yang belum berfungsi.

- S1.3 dan S6.5 (bahan uji, tanpa kenaikan versi): `backend/spikes/s2_tts/` membuat rekaman uji Indonesia dari ElevenLabs beserta kebenaran dasar per giliran, klip pendaftaran suara, dan perkiraan biaya (tanpa `--yes` tidak menagih). Empat skenario (rapat tiga orang, ekor sunyi 15 detik, sela pendek, tamu tak terdaftar) plus skenario panjang opsional; hanya suara premade. Sudah dijalankan sekali (6.070 karakter) ke `temp/rekaman/synthetic/` (di luar git) dan diukur (WER, pemisahan pembicara, skor suara; lihat `docs/spikes/RESULTS.md`). Hasil sintetis ini bukan akurasi rapat nyata: **S1.3 dan S6.5 tetap terbuka** dan ambang 0,55 / 0,05 tidak disetel ulang. 20 tes tanpa jaringan.
- S5.2 (sebagian, tanpa kenaikan versi): layanan `proxy` Caddy di `docker-compose.yml` dengan `tls internal` dan `default_sni` (hasil spike S4): `/api/*` langsung ke API (unggahan besar dan SSE tak melewati Next), sisanya ke web; port 80 dialihkan ke HTTPS (308). Terbukti lokal: health, redirect, cookie sesi `Secure`, dan unggah 40 detik lewat HTTPS dengan CA Caddy dipercaya. **Belum terbukti:** merekam dari perangkat kedua di LAN (butuh perangkat pemilik).
- S1 (belum selesai, tanpa kenaikan versi): `backend/spikes/s1_llm_tools.py` (tool-calling, putaran alat, JSON mode, JSON schema), `backend/spikes/s4_https/` (Caddy `tls internal` dengan `default_sni`, `record.html`, README langkah memercayai CA), dan `docs/spikes/RESULTS.md` yang jujur mencatat apa yang sudah terbukti dan yang belum.

## [0.11.3] - 2026-12-17

### Fixed
- Streaming LLM gagal pada server OpenAI-compatible yang menutup aliran dengan potongan `{"choices": [], "usage": {...}}` sebelum `[DONE]` (server LAN yang dicoba 2026-12-17 melakukannya): parser mengambil `choices[0]` dan setiap jawaban Comi akan gagal dengan "Aliran jawaban LLM tidak sesuai format". Potongan seperti itu kini dilewati; potongan tanpa kunci `choices` tetap galat format. 2 tes.

### Changed
- Uji kompatibilitas server LLM LAN (alamat privat, port 8987) (model `lan-model`, konteks 131.072 token) dengan kelas aplikasi sendiri pada transkrip sintetis, tanpa basis data: tool-calling, JSON mode, putaran alat, dan JSON schema lulus (spike S1); rekap berkutipan lulus dalam ±26 detik dengan keputusan, tugas, penanggung jawab, tenggat, dan pertanyaan terbuka yang setia pada transkrip; streaming lulus sesudah perbaikan di atas. Model menyalurkan `reasoning_content`, yang sudah ditangani. Pengaturan LLM aplikasi belum diganti. Token tidak ditulis ke berkas mana pun.

## [0.11.2] - 2026-12-17

### Fixed
- Rekaman yang dilanjutkan lewat "Lanjut merekam" tak bisa diputar melewati sesi pertama. Terukur di Chromium: berkas WebM dua sesi yang disambung dilaporkan berdurasi 3,008 detik dari 5, dan menggeser ke detik 4 terpotong di 3,008, sehingga bagian sambungan tak terdengar dan kutipan ke sana tak bisa dilompati (pemrosesan tak terpengaruh, ffmpeg mendekode semuanya). Ini menutup ruling "pemutaran tak dibuktikan" di 0.11.1, yang ternyata benar-benar rusak. `ConvertStage` kini mengodekan ulang rapat seperti itu dari WAV hasil dekode menjadi satu `original.webm` utuh (menyalin langsung dari berkas sambungan membuang sesi kedua karena stempel waktunya mulai dari nol lagi), menunjuk rapat ke berkas itu, dan menghapus `original.rec`. Setelah penyatuan Chromium melaporkan 5,014 detik, bisa digeser ke detik 4, dan terus memutar. Rekaman satu sesi dan unggahan berkas tak disentuh (tes kendali). 2 tes.

## [0.11.1] - 2026-12-17

S11.1: review seluruh cabang `dev` oleh satu reviewer segar pada model paling mampu (membaca kode, menjalankan pytest 770 dan vitest 675 hijau). Temuan kritis dan penting diperbaiki dalam satu putaran, tiap perbaikan dengan tes yang gagal dulu. Suite sesudahnya: backend 784, web 680 lulus.

### Fixed
- **Kritis.** Peserta selain pembuat bisa mengakhiri atau menimpa rekaman yang masih berjalan: panel pemulihan membaca `chunks > 0` sebagai "terputus" dan rute potongan, selesai, dan unggah hanya memeriksa visibilitas. Kini potongan, selesai, dan unggah memerlukan pembuat atau admin (403); antarmuka tak menawarkan apa pun kepada yang lain; dan tak ada aksi selama potongan masih masuk dalam 30 detik. Penjaganya memakai `idle_s` yang dihitung server (bukan jam peramban, yang bisa selisih).
- Retensi audio meninggalkan `work/<id>/audio.wav` (seluruh rapat, terdekode) pada rapat yang gagal sementara antarmuka mengatakan audio sudah dihapus; kini folder kerja ikut dihapus.
- Riwayat Comi masih menampilkan kutipan (teks ucapan, judul rapat) dari rapat yang sudah dihapus atau yang aksesnya dicabut; kini kutipan disaring dengan `visible_meeting_ids` saat dibaca. Dialog hapus kini jujur: kutipan hilang dari riwayat, teks jawaban lama tidak.
- "Buat ulang rekap" pada rapat yang gagal sebelum transkrip jadi mengubahnya menjadi "selesai" dengan rekap kosong dan menghapus galat aslinya; kini 409 yang menunjuk Proses ulang, tombolnya disembunyikan, dan catatan kegagalan menjelaskannya.
- Satu galat embedder pada satu klaster menggagalkan seluruh job (rapat tanpa rekap); kini klaster itu dicatat dan dibiarkan tanpa nama, dan jendela di bawah 0,5 detik tak lagi di-embed.
- `docs/DEPLOY.md` memerintahkan `PROVIDERS_MODE=demo docker compose up` pada langkah pasang dan perbarui; variabel shell mengalahkan `.env`, jadi pembaruan pada instalasi nyata berpindah ke mode demo. Diperbaiki beserta header yang usang di `docker-compose.gpu.yml`.

### Changed
- Ruling: `/finish` tidak diberi penjaga kesegaran di server (Stop milik pembuat sendiri harus selalu bekerja); penjaganya di antarmuka. Biaya bila salah: pembuat dengan dua tab terbuka masih bisa menimpa rekamannya sendiri.
- Ruling: butir kutipan tanpa `meeting_id` dibuang dari riwayat Comi karena tak bisa diverifikasi. Biaya bila salah: jawaban lama yang tak memuat id kehilangan chip kutipannya.
- Ruling: potongan rekaman dari rapat `uploading` yang ditinggalkan tidak dibersihkan retensi (hanya rapat `done` dan `failed`). Biaya bila salah: disk terpakai oleh rekaman yang tak pernah dibuang; pengguna bisa memakai Buang.
- Ruling: tak dibuktikan dan dibiarkan apa adanya: pemutaran audio rapat yang direkam lewat "Lanjut merekam" di peramban (berkas WebM beberapa sesi: ffmpeg mendekode semuanya, tetapi pemutar bisa berhenti di sesi pertama; butuh uji di peramban nyata), ambang tumpang tindih 0,5 untuk pewarisan nama, perilaku wespeaker pada jendela di bawah satu detik, batas waktu 120 detik LLM untuk rekap rapat panjang, dan URL LLM admin sebagai SSRF (hanya admin; dinilai dapat diterima).
- Nilai mirip kunci di `docs/design/mockups/07-admin.html:49` diperiksa: placeholder `sk-strata-xxxxxx-xxxxx-xxxxx`, bukan rahasia, dan tidak sama dengan kunci mana pun di `temp/`.

### Deferred minors (tidak masuk putaran perbaikan)
- `enqueue` memeriksa lalu menyisipkan tanpa kunci dan tanpa indeks unik parsial `jobs(meeting_id) WHERE state IN ('queued','running')`; klik ganda "Buat ulang rekap" bisa mengantre dua job (`regenerating` baru diset setelah POST), dan dua proses ulang bersamaan saling menghapus `keep.json`.
- `locked_at` hanya diisi di `claim_next`; transkripsi CPU lebih dari 30 menit akan diantre ulang oleh worker kedua (aman dengan satu worker).
- Batas ukuran unggah baru dicek setelah Starlette menyimpan seluruh badan multipart ke disk sementara; Caddy belum punya `request_body max_size`.
- a11y: `ConfirmDialog` memakai `id="confirm-title"` tetap (id ganda saat dialog lain terbuka); setelah memilih item `MeetingMenu` fokus kembali ke `<body>` saat dialog ditutup.
- Pewarisan nama menyalin label bawaan "Pembicara N" sehingga bisa bentrok dengan penomoran baru.
- `GET /recording` menyalin semua potongan ke satu `probe.tmp` (hingga 500 MB) di thread permintaan, dan dua panggilan bersamaan saling menimpa berkasnya.
- Tes `assistant.test.tsx` "a session that cannot be created is reported and nothing is sent" yang kadang gagal: penyebab yang paling mungkin `Composer` menerapkan `prefill` di `useEffect`, jadi nilai yang dipulihkan datang satu render setelah komit yang menampilkan peringatan; perbaikannya `await waitFor(() => expect(composer()).toHaveValue("Halo"))` di tiga tempat (baris 338, 364, 398).

### Belum dibuktikan sesudah perbaikan
- E2E (Playwright) belum dijalankan ulang sesudah putaran ini: spek diperbarui untuk jendela 30 detik dan skenario baru, tetapi penghentian proses worker dan web real-mode untuk menyalakan stack demo ditolak izin sistem. Hasil sebelum putaran: 37 lulus.

## [0.11.0] - 2026-12-16

Slice S14 (aksi rapat dan pemulihan rekaman) selesai: S14.1 sampai S14.9 (0.10.3 sampai 0.11.0).

### Added
- S14.9: spek e2e `meeting-actions.spec.ts` (6 skenario: ubah judul dan peserta, proses ulang dengan segmen baru, hapus dengan mengetik judul, pemulihan rekaman terputus lewat Proses yang sudah ada, Lanjut merekam dan Buang, serta ekspor dan hapus massal) dan tiga cek axe baru (menu aksi beserta ketiga dialognya, panel pemulihan, bilah pilihan dan dialog hapus massal di 1440 dan 390 px). Playwright penuh 37 lulus, vitest 675, pytest 770. Tinjau visual dua ukuran: menu, dialog ubah, dialog hapus, panel pemulihan, tabel terpilih, dialog hapus massal.

### Fixed
- Kolom pilih (S14.8) menggeser seluruh aturan `td:nth-child(n)` pada tampilan kartu layar sempit sehingga sel judul memakai aturan tanggal dan menyusut ke lebar nol di 390 px (ditemukan oleh cek axe e2e; tes unit tak melihatnya karena jsdom tak menghitung tata letak). Sel kini ditempatkan menurut kelasnya dan tes penjaga CSS melarang `nth-child` di blok layar sempit.
- Rekaman tersimpan di bawah 1 detik tak lagi ditulis "00:00 pertama sudah tersimpan" di panel pemulihan.

### Changed
- Ruling: pada layar sempit kepala tabel (termasuk "pilih semua") tersembunyi karena tampilan kartu; pemilihan tetap lewat kotak centang tiap kartu. Biaya bila salah: pengguna ponsel memilih satu per satu.
- Batas yang diketahui S14: pilihan massal hanya untuk halaman yang tampil; `stored_seconds` hanya menghitung sesi pertama setelah rekaman pernah disambung; "Lanjut merekam" belum diuji dengan MediaRecorder sungguhan pada perangkat nyata (hanya tiruan di vitest dan jalur sambungan WebM di backend); proses ulang dengan Whisper dan pyannote nyata belum dijalankan.

## [0.10.10] - 2026-12-16

### Added
- S14.8: kolom kotak centang dengan "Pilih semua rapat di halaman ini" (setengah terpilih bila sebagian) pada tabel Rapat, dan bilah "N dipilih" dengan **Ekspor .md** (unduh `rapat-metups.zip`; melaporkan jumlah yang diekspor dan dilewati), **Hapus…** dan **Batal pilih**. Hapus massal menyebut lima judul pertama dan sisanya ("dan 3 lainnya"), dikonfirmasi dengan mengetik jumlahnya, lalu melaporkan yang dihapus dan yang dilewati beserta alasan dan memuat ulang daftar. Pilihan dibuang saat daftar dimuat ulang. `apiBlob` dan `downloadBlob` baru di `lib`. 9 tes baru; tes struktur tabel disesuaikan dengan kolom pertama.

## [0.10.9] - 2026-12-16

### Added
- S14.7: panel pemulihan rekaman terputus di halaman detail rapat `uploading`: "Rekaman ini terputus 12 menit lalu", berapa menit pertama yang sudah tersimpan, dan tiga pilihan: **Lanjut merekam** (take baru, penomoran potongan berlanjut dari `next_chunk`), **Proses yang sudah ada** (`/finish`), **Buang** (hanya pembuat atau admin). Potongan yang hilang dinamai dan hanya "Buang" yang tersisa. `Recorder` menerima `startAt`; `formatAgo` baru di `lib/dates`. 18 tes.

### Fixed
- Membuka perekam pada rapat `uploading` yang sudah punya potongan tersimpan memulai penomoran dari 0 dan menimpa potongan lama (server menimpa nomor yang sama): rekaman yang terputus bisa hilang diam-diam begitu pengguna menekan Mulai merekam. Halaman kini lebih dulu menanyakan `GET /recording`; bila keadaan tersimpan tak terbaca, perekam tidak ditawarkan.

## [0.10.8] - 2026-12-16

### Added
- S14.6: menu "Aksi rapat" di halaman detail rapat (hanya untuk pembuat atau admin) dengan tiga dialog: **Ubah judul dan peserta** (pembuat tetap terkunci; "pembuat" bukan "kamu" bila admin yang menyunting; bila daftar anggota gagal dimuat hanya judul yang dikirim), **Proses ulang rapat ini?** (bahasa Otomatis/Indonesia/English, opsi mempertahankan nama pembicara, alasan bila tak tersedia: audio dihapus retensi atau rapat belum selesai) dan **Hapus rapat** (mengetik judul persis; menyebut jumlah tugas yang ikut terhapus; rapat `uploading` cukup "Buang rapat"). Penolakan server tampil di dalam dialognya. `ConfirmDialog` mendapat `confirmDisabled`; `ParticipantPicker` mendapat `lockedNote`; `MeetingHeader` mendapat slot `actions`. 18 tes; selisih dari artboard di `IMPLEMENTATION_NOTES.md`.

## [0.10.7] - 2026-12-16

### Added
- S14.5: `POST /api/meetings/bulk/export` `{ids}` mengembalikan zip berisi satu `.md` per rapat yang terlihat dan sudah punya rekap (nama berkas dibedakan dengan id bila judul dan tanggal sama); yang dilewati dicatat di `_dilewati.txt` (rapat yang tak terlihat hanya sebagai id "tidak ditemukan", judulnya tak bocor). Header `X-Exported-Count` dan `X-Skipped-Count`; 404 bila tak ada yang bisa diekspor. `POST /api/meetings/bulk/delete` `{ids, confirm_count}` memakai jalur hapus yang sama; konfirmasinya jumlah rapat berbeda yang diketik (tidak cocok = 422 dan tak ada yang dihapus). Yang bukan milikmu, tak terlihat, atau sedang diproses dilewati dan dilaporkan (`deleted`, `skipped` beserta alasan). Maksimal 200 id. 14 tes.

### Changed
- Ekspor satu rapat dan ekspor massal memakai `_render_export` yang sama. Pesan 403 "hanya pembuat atau admin" kini menyebut mengubah, memproses ulang, dan menghapus.

## [0.10.6] - 2026-12-16

### Added
- S14.4: `GET /api/meetings/{id}/recording` untuk rapat `uploading`: `chunks`, `bytes`, `next_chunk`, `missing`, `last_received_at`, `stored_seconds` (409 bila rapat tak lagi menerima audio). Melanjutkan rekaman yang terputus = sesi MediaRecorder baru yang penomoran potongannya berlanjut dari `next_chunk`; terbukti dengan dua sesi WebM yang disambung. 8 tes.

### Fixed
- `ConvertStage` mengisi `duration_s` rapat dari WAV hasil konversi. Pada berkas WebM hasil sambungan beberapa sesi, `ffprobe` hanya melaporkan sesi pertama (3,0 dari 5,0 detik pada percobaan) padahal ffmpeg men-decode semuanya; sekarang durasi rapat sesuai isi yang diproses.

### Changed
- Ruling: `stored_seconds` memakai ffprobe pada gabungan potongan berurutan dari nomor 0 sampai celah pertama (berkas sementara `probe.tmp` dihapus segera). Setelah rekaman pernah disambung, angkanya hanya mencakup sesi pertama; ditandai `shortcut:` di kode. Biaya bila salah: panel pemulihan melaporkan waktu tersimpan lebih pendek dari kenyataan pada gangguan kedua.

## [0.10.5] - 2026-12-16

### Added
- S14.3: `POST /api/meetings/{id}/reprocess` `{language, keep_speakers}` (pembuat atau admin) mengantre job proses penuh dari audio asli. Bahasa dipilih (`null` = otomatis; kode 2-3 huruf kecil). Hanya rapat `done`/`failed`; 410 bila audio sudah dihapus retensi, 404 bila berkasnya hilang, 409 bila ada job aktif. Hasil lama tetap terlihat sampai `AlignStage` menggantinya; saat itu rekap dan tugas lama ikut dihapus karena kutipannya menunjuk segmen yang diganti. `keep_speakers` menyimpan pembicara yang punya nama kustom atau orang terpasang ke `work/<id>/keep.json`, dan `AlignStage` mewariskannya ke pembicara baru yang paling tumpang tindih waktunya (satu nama satu pembicara, minimal separuh waktu bicara baru; orang yang sudah bukan peserta kehilangan identitasnya, labelnya tetap). 26 tes.

### Changed
- Ruling: `AlignStage` sekarang selalu menghapus rekap dan tugas lama bersama segmen lama (sebelumnya hanya segmen dan klaster). Pada proses pertama tak ada yang dihapus; pada proses ulang itu yang dimaksud artboard ("rekap lama diganti"). Biaya bila salah: suntingan rekap dan tugas yang sudah dicentang hilang pada proses ulang, sesuai peringatan di dialog.
- Ruling: pewarisan nama memakai tumpang tindih waktu dengan ambang separuh waktu bicara pembicara baru. Belum dikalibrasi pada rapat nyata; bila terlalu ketat nama tak terwarisi (aman), bila terlalu longgar nama bisa tertukar antara dua orang yang bergantian cepat.

## [0.10.4] - 2026-12-16

### Added
- S14.2: `DELETE /api/meetings/{id}` (pembuat atau admin) menghapus rapat permanen: baris anak lewat `ON DELETE CASCADE` (segmen, klaster, rekap, tugas, peserta, job) dan folder `audio/<id>` serta `work/<id>` setelah commit. Ditolak 409 selama ada job `queued`/`running`; judul wajib diketik persis (spasi di tepi dimaafkan) kecuali rapat `uploading` (rekaman terputus yang dibuang). 11 tes.

### Changed
- Ruling: hanya pembuat atau admin yang boleh mengubah, memproses ulang, dan menghapus rapat; peserta lain hanya melihat (peserta boleh tetap menyunting rekap dan mengoreksi pembicara seperti sebelumnya). Biaya bila salah: peserta yang dikira boleh menghapus mendapat 403.
- Ruling: berkas dihapus setelah commit basis data dan kegagalan menghapus berkas hanya dicatat di log. Biaya bila salah: sisa berkas yatim di disk (tak terlihat pengguna), bukan data hilang.

## [0.10.3] - 2026-12-16

### Added
- S14.1: `PATCH /api/meetings/{id}` mengubah judul dan/atau peserta. Hanya pembuat rapat atau admin (peserta lain 403, rapat yang tak terlihat 404). Pembuat selalu tetap peserta; peserta yang dilepas kehilangan akses dan penetapan pembicaranya di rapat itu (label klaster tetap); hanya peserta baru yang harus aktif. Patch kosong ditolak (422). 13 tes.

## [0.10.2] - 2026-12-16

### Changed
- Ruling (bisa dibalik, pemilik belum menjawab pertanyaannya): saringan "Perlu dicek" dan hitungan "N belum dikenali" pada daftar rapat hanya menghitung klaster tanpa nama bila sistem punya setidaknya satu suara terdaftar. Tanpa suara terdaftar tak ada yang bisa dikenali, jadi tanda itu menandai 39 dari 51 rapat dev dan hanya menjadi derau. Rapat `failed` tetap selalu masuk. Pembatalan: hapus `can_recognise` di `query_meetings`. Tes: `test_without_any_enrolled_voice_an_unnamed_speaker_is_not_a_reason_to_check`.

## [0.10.1] - 2026-12-16

### Fixed
- Tahap `identify` gagal dengan "requested chunk with end time (t=113.060s) greater than waveform file duration (83.760s)". Whisper memproses jendela 30 detik, jadi kalimat karangan di ujung audio yang sunyi ("Terima kasih telah menonton.", 83,08-113,06 s pada berkas 83,76 s) bisa berakhir melewati berkas; pengenal suara pyannote menolak jendela itu dan job gagal tiga kali. `FasterWhisperASR` kini memotong akhir segmen ke durasi yang dilaporkan faster-whisper dan membuang segmen yang mulai melewatinya, dengan tes (commit 906087e). Ditemukan karena rapat pertama dengan suara terdaftar menjalankan pencocokan suara asli.
- Batas yang diketahui: baris `segments` lama yang sudah melewati ujung audio (rapat 52 di basis data dev, segmen 207) tidak diperbaiki; menjalankan ulang `identify` pada klaster tanpa pemilik di rapat itu akan gagal sama. Kalimat karangan di ujung audio tetap muncul di transkrip (kini terpotong), penyaringannya belum ada.

## [0.10.0] - 2026-12-16

Slice S13 (Beranda baru, konsep B) selesai.

### Fixed
- Axe menemukan pelanggaran serius `label-content-name-mismatch` (WCAG 2.5.3) pada tautan hari di `WeekStrip`: `aria-label` tidak memuat teks yang terlihat ("Sen 14"). Nama kini berasal dari isi (teks `sr-only` lengkap, teks hiasan `aria-hidden`), dengan tes penjaga (commit 2d9d259).

### Changed
- S13.3 ditutup: e2e penuh 28 lulus di tumpukan demo terpisah (API demo di port 8200 dengan basis data `metups_e2e`, worker demo, Next di 3000), vitest 628 lulus, tinjau visual dua ukuran selesai (0.8.8).

## [0.9.0] - 2026-12-16

Slice S12 (halaman Rapat, konsep D) selesai.

### Added
- S12.4: sidebar "Rapat" ke `/meetings` (aktif di daftar dan detail rapat, bukan di `/meetings/new`); spek e2e `meetings-list.spec.ts` (menu ke daftar, pencarian judul dan isi transkrip, saringan status dan kosong, urut, kembali ke saringan yang sama, anggota lain tak melihat apa pun) dan cek aksesibilitas Rapat desktop serta ponsel tanpa gulir ke samping. Semuanya lulus.

## [0.8.8] - 2026-12-16

### Fixed
- Tinjau visual Beranda dan Rapat (Chromium, 1440×900 dan 390×844) menemukan empat cacat tata letak, semuanya diperbaiki dengan tes penjaga pada teks CSS: tanggal di kartu Rapat sempit tak bisa membungkus dan menabrak avatar; tombol halaman menyembul 3 px sehingga ada gulir ke samping; judul kartu Beranda terhimpit satu kata per baris oleh chip status (kepala kartu kini membungkus); kontrol segmen "Perlu dicek · N" patah tiga baris (`nowrap`, bantalan lebih kecil di ponsel). Filter Beranda tak lagi direntangkan selebar kolom.

### Changed
- `docs/design/IMPLEMENTATION_NOTES.md` mencatat selisih Beranda B dan Rapat D dari artboard dan satu pertanyaan untuk pemilik: "Perlu dicek" menghitung semua klaster tanpa nama sehingga hampir semua rapat (39 dari 51 di basis data dev) tertandai selama belum ada suara terdaftar.

### Known limits
- e2e dan axe untuk kedua halaman belum dijalankan (memori mesin tak cukup untuk tumpukan uji terpisah); spek sudah ditulis. Filter Beranda di 390 px sedikit lebih lebar dari kolom kartu.

## [0.8.7] - 2026-12-16

### Changed
- S13.3 (sebagian): Beranda dirancang ulang menurut konsep B. Tanggal dan sapaan; saringan Semua, Milikku, Perlu dicek (dengan jumlahnya dari `review=true`); umpan rapat per hari (`GET /api/meetings?limit=30`, plus `mine` atau `review`); tautan "Lihat semua rapat →" ke `/meetings`; kolom pendamping berisi `WeekStrip` (dari `from`/`to` minggu berjalan), `TaskList`, dan `AskPanel`. Hitungan minggu atau "perlu dicek" yang gagal tak menyembunyikan umpan; jawaban basi diabaikan saat saringan berganti. 36 tes Beranda (tes lama dipindah atau disesuaikan); lima mutasi ditangkap.
- `MeetingRow` dihapus (diganti `MeetingCard`); tes perilakunya sudah dipindah ke `day-feed.test.tsx` pada 0.8.5. Primitif `Row` dibiarkan (punya tes sendiri) walau tak lagi dipakai halaman mana pun.

### Known limits
- e2e, axe, dan tinjau visual untuk Beranda baru dan halaman Rapat belum dijalankan (memori mesin). Selisih dari artboard: tak ada tombol aura kedua di header (tombol Rekam sudah di sidebar), panel Comi tetap `AskPanel` dengan saran berupa tautan (artboard menggambar kotak tanya).

## [0.8.6] - 2026-12-16

### Added
- S13.2: `WeekStrip` (Senin sampai Minggu minggu berjalan; hari ini bertanda `aria-current="date"`; tiap hari menaut ke `/meetings?from&to` hari itu dengan nama aksesibel "Senin, 14 Des, 2 rapat" atau "…, tidak ada rapat") dan `countByDay` (jumlah rapat per hari kalender Jakarta). 7 tes; tiga mutasi ditangkap.

### Known limits
- Satu tes web yang bertenggat waktu gagal sekali saat seluruh suite berjalan paralel dan tak muncul saat dijalankan sendiri lima kali: `assistant.test.tsx` "a session that cannot be created is reported and nothing is sent". Itu kemungkinan besar kegagalan sesekali yang dicatat di 0.8.4; akar masalahnya belum dicari.

## [0.8.5] - 2026-12-16

### Added
- S13.1: `lib/dates.ts` menambah `dayOf` (hari kalender Jakarta), `formatDayLong` ("Rabu, 16 Des"), `weekOf` (Senin sampai Minggu), `formatMeetingTime` ("14:00 · 48 mnt"); `lib/days.ts` `groupByDay` ("Hari ini", "Kemarin", "Senin, 14 Des", tahun bila bukan tahun ini; urutan masuk dipertahankan). `MeetingCard` (judul sebagai satu tautan yang direntangkan ke seluruh kartu, cuplikan rekap, hitungan keputusan dan tugas atau alasan belum ada rekap, avatar) dan `DayFeed` (satu bagian per hari). 54 tes baru, termasuk tes status dan polling yang dipindahkan dari `MeetingRow`.

### Changed
- `MeetingStatus` (kemajuan, "N belum dikenali", label status) diekstrak dari `MeetingsTable` dan `MeetingRow` agar tabel dan kartu memakai satu komponen; `statusOf` dan `effectiveStatus` pindah ke sana.
- Cuplikan rekap ditampilkan pada status apa pun bila ada (sebelumnya hanya `done` pada rancangan awal kartu): satu mutasi lolos dan menunjukkan aturan itu tak berdasar.

## [0.8.4] - 2026-12-16

### Added
- S12.3: halaman `/meetings` (konsep D, tabel padat). `MeetingsToolbar`: cari berjeda 300 ms (judul, peserta, isi transkrip), saringan Status (Diproses mencakup antre), Tanggal (7 hari, 30 hari, bulan ini, atau rentang khusus dari tautan), Peserta (dari direktori; disembunyikan bila direktori gagal), tombol Milikku dan Perlu dicek, Atur ulang. `MeetingsTable`: `<table>` dengan caption, `aria-sort`, kolom judul (tautan) dengan cuplikan rekap, tanggal, durasi, peserta (plus "?" untuk pembicara belum dikenali), tugas, status (progres job bagi yang diproses). `Pagination` "21–40 dari 48". `useMeetingsFilter`: keadaan di URL lewat History API, tombol kembali dipulihkan. Keadaan memuat, kosong (dengan atau tanpa saringan), galat dengan "Coba lagi"; jawaban basi diabaikan; tautan melewati halaman terakhir jatuh ke halaman terakhir. Di bawah 720 px baris menjadi kartu (kolom Durasi dan Tugas disembunyikan). `addDays` dan `datePresets` di `lib/dates.ts`. 23 tes halaman dan 7 tes kalender; lima mutasi ditangkap (tanpa penjaga jawaban basi, tanpa jeda ketik, tanpa pemulihan halaman, tanpa popstate, arah urut salah).

### Known limits
- Sidebar "Rapat" masih menaut ke `/#rapat` sampai S12.4. Sekali dalam satu putaran penuh, satu tes web gagal tanpa bisa diidentifikasi (empat putaran berikutnya hijau, 573 lulus); diduga tes bertenggat waktu saat mesin sibuk.

## [0.8.3] - 2026-12-16

### Added
- S12.2: `apiFetchWithTotal` (badan dan `X-Total-Count`, null bila header tak ada atau bukan bilangan bulat tak negatif; galat dan sesi habis ditangani sama seperti `apiFetch`), tipe `MeetingListItem`, dan `lib/meetingsQuery.ts`: keadaan saringan halaman Rapat yang hidup di URL (`parseFilter` membuang nilai tak sah dan tak pernah melempar, `toSearchParams` hanya menulis yang berbeda dari bawaan, `toApiQuery` selalu membawa `limit` dan `offset`, `hasActiveFilter`). Halaman dibatasi 5000 (offset API 100.000), `q` 200 karakter, rentang tanggal terbalik membuang `to`.

### Fixed
- `ChunkUploader.flush()` bisa selesai sebelum potongan terakhir terkirim bila potongan itu masuk persis saat loop kirim berakhir (antrean sudah kosong tetapi `running` belum dibersihkan): perekam lalu salah melapor "Sebagian rekaman belum terkirim" padahal tak ada yang gagal. Terlihat saat refaktor `api.ts` menggeser waktu microtask; `flush` kini mengulang sampai antrean kosong atau berhenti karena galat (commit e7a7d55). Tes menyapu kedalaman microtask 0 sampai 39 dengan potongan kedua tertahan; hanya kedalaman 3 yang mengenai jendela dan gagal sebelum perbaikan.

## [0.8.2] - 2026-12-16

### Added
- S12.1: `GET /api/meetings` menerima `status` (berulang), `mine`, `participant_id`, `review`, `sort` (`date`|`title`|`duration`|`status`), `order`, `offset`; `q` kini mencari judul, nama peserta, dan teks transkrip (tiap rapat sekali, karakter `%` `_` `\` literal); header `X-Total-Count` berisi jumlah setelah saringan dan sebelum halaman (hanya rapat yang terlihat). Tiap butir menambah `recap` (≤200 karakter dari ringkasan versi terbaru, dipotong di batas kata), `decision_count`, `task_count`, `unnamed_speakers`. `services.meetings.query_meetings`; jumlah kueri tetap (tanpa N+1). Bentuk larik dan parameter lama tak berubah; alat asisten tak terpengaruh.
- 18 tes di `tests/test_meetings_list.py` (akses, tiap saringan, urut dengan durasi kosong terakhir, halaman dan total, ringkasan versi terbaru, jumlah kueri); lima mutasi ditangkap (tanpa akses, tanpa `nulls_last`, tanpa escape LIKE, versi ringkasan lama menang, pemotongan di tengah kata).

### Changed
- Ruling: batas `limit` tetap 1 sampai 500 (rencana S12.1 menulis 200) agar pemanggil lama tidak patah. Pencarian transkrip memakai ILIKE tanpa indeks (`shortcut` tercatat di kode: naik ke pg_trgm atau FTS bila melambat).

## [0.8.1] - 2026-12-16

### Fixed
- Unggah berkas lebih dari 10 MB lewat web gagal dengan 500: rewrite Next ke FastAPI menyangga isi permintaan dan memotongnya di 10 MB (`socket hang up`). `next.config.ts` kini memakai `experimental.proxyClientMaxBodySize: "500mb"` (setara `MAX_UPLOAD_MB` bawaan), dengan tes (`tests/next-config.test.ts`, commit f286161). Rekam langsung tak terpengaruh (diunggah per potongan). Ditemukan lewat uji web nyata dengan berkas 22 MB.

### Changed
- Koreksi catatan 0.8.0: Whisper `large-v3-turbo` **berjalan** di GPU laptop (RTX 3050), dan bersama pyannote muat di 4 GB (puncak 3944 dari 4096 MiB, rekaman 11,8 menit diproses 371 detik, RTF 0,52); batas "belum diukur" di entri 0.8.0 dan di RESULTS S1.4 keliru. Ruling: koreksi dicatat di sini, bukan dengan menulis ulang entri lama. Pengukuran di `docs/spikes/RESULTS.md`.

### Known limits
- Sisa VRAM hanya ±150 MiB di GPU 4 GB pada audio 12 menit; penanganan kehabisan memori GPU belum ada. Pengujian rapat nyata dengan banyak pembicara masih menunggu rekaman.

## [0.8.0] - 2026-12-16

Slice S4 (transkrip dan pembicara) selesai: S4.2 tertutup bersama S6.4 dan S1.4, yang memakai kode yang sama.

### Added
- S4.2 dan S6.4: `PyannoteDiarizer` dan `PyannoteEmbedder` (`providers/pyannote.py`). Model `pyannote/speaker-diarization-community-1` (keluaran tanpa tumpang tindih bila ada) dan `pyannote/wespeaker-voxceleb-resnet34-LM` (vektor 256 dimensi). Audio dikirim sebagai kamus waveform dari WAV 16 kHz hasil tahap convert, sehingga torchcodec/FFmpeg bersama tak dibutuhkan; audio didekode sekali per berkas. Muat malas; `auto` memilih CUDA hanya bila ada.
- `PROVIDERS_MODE=real` memakai pyannote bila `HF_TOKEN` diisi **dan** paketnya terpasang (extra `pyannote`, opt-in karena menarik torch); selain itu tetap satu pembicara, dengan peringatan bila token ada tetapi paket tidak. `IdentifyStage` dan pendaftaran suara kini bekerja dengan suara nyata. Compose meneruskan `HF_TOKEN`; `.env.example` dan `docs/DEPLOY.md` menjelaskan langkahnya.
- Tes `gpu`: pemisahan dan embedding nyata, serta pencocokan suara (jendela pembicara A dicocokkan ke A, bukan B). 23 tes adaptor tanpa torch di `tests/test_pyannote.py`.
- S1.4: pengukuran VRAM di RTX 3050 4 GB: puncak 1629 MiB dialokasikan / 2008 MiB dipesan untuk audio 12 menit (RTF 0,08 sampai 0,10), 2 pembicara terdeteksi benar. Di `docs/spikes/RESULTS.md`.

### Fixed
- Embedding suara di GPU sesekali berupa NaN penuh pada panggilan yang sama yang kemudian benar (2 dari 8 proses yang terukur di RTX 3050, lalu 5 proses tanpa NaN; tak pernah di CPU). Adaptor mengulang sekali dengan peringatan di log, gagal bila tetap tak valid (tes untuk kedua cabang). Akar masalah belum diketahui.
- Galat akses model bergerbang (syarat belum disetujui, token salah) menjadi pesan yang menunjuk halaman model dan `HF_TOKEN`, tanpa membawa isi galat asli (bisa memuat token).

### Changed
- Ruling: tiga tugas (S1.4, S4.2, S6.4) memakai satu perubahan kode, sehingga satu entri dan satu kenaikan versi; karena S4 tertutup, versi minor naik ke 0.8.0 (patch ke 0). `.impeccable/config.json` mengabaikan temuan font `Inter` pada `globals.css`: itu `Inter Tight` dari DESIGN.md yang sudah disetujui pemilik.

### Known limits
- Jumlah pembicara pada rapat nyata (tumpang tindih, 4 sampai 6 orang) dan ambang kecocokan suara (S6.5) belum diukur: butuh rekaman nyata. Whisper dan pyannote bersama di GPU 4 GB belum diukur. Docker dengan extra `pyannote` belum dicoba. Uji pyannote dijalankan di PC pengembang (CPU dan RTX 3050); token tidak dikirim ke server GPU uji.

## [0.7.2] - 2026-12-15

### Added
- S4.2 (bagian Whisper): `FasterWhisperASR` (`providers/whisper.py`): model dimuat saat dipakai pertama kali, VAD menyala, tanpa stempel waktu per kata, segmen kosong atau berdurasi nol dibuang, bahasa: argumen > `ASR_LANGUAGE` > deteksi otomatis. Bila GPU diminta tetapi pustaka CUDA tak ada, beralih sekali ke CPU (int8) dengan peringatan dan tetap di sana; galat lain tidak ditelan.
- S4.2: `SingleSpeakerDiarizer`: seluruh rekaman satu pembicara ("Pembicara 1") sampai pyannote terpasang (S1.4), sehingga rapat nyata sudah diproses ujung ke ujung. `PROVIDERS_MODE=real` kini membangun Whisper dan satu-pembicara; pengenal suara (`embedder`) belum ada: pendaftaran suara menjawab "belum tersedia" dan `IdentifyStage` melewatinya dengan peringatan (rapat tak gagal karenanya, walau ada voice print dari mode demo).
- S4.2: CLI `python -m metups.pipeline.cli FILE [--language id]` mencetak segmen berlabel pembicara tanpa basis data dan tanpa `SECRET_KEY`; `tests/test_providers_gpu.py` (`pytest -m gpu`, butuh `METUPS_SAMPLE_WAV`) dengan pengait `conftest` yang melewati tes `gpu` secara bawaan.
- Extra `asr` (`faster-whisper`, `av<17`); image bawaan memasangnya (`--build-arg EXTRAS=` untuk image tanpa ASR). Compose meneruskan `ASR_MODEL`, `ASR_DEVICE`, `ASR_COMPUTE_TYPE`, `ASR_LANGUAGE` dan menyimpan cache model di volume (`HF_HOME=/data/hf`). Pengaturan baru `ASR_LANGUAGE`.
- Terbukti: RTX 5080 di server GPU uji (lewat VPN): 176 detik audio dalam 3,3 detik (RTF 0,019), `pytest -m gpu` lulus; ujung ke ujung di Compose mode `real` (Whisper small CPU + LLM sungguhan) menghasilkan transkrip, rekap, keputusan, dan tugas. Rinciannya di `docs/spikes/RESULTS.md`; `docs/DEPLOY.md` diperbarui.

### Fixed
- PyAV 19 menolak argumen `metadata_errors` yang dikirim faster-whisper 1.2.1, sehingga membaca audio gagal dengan `TypeError`; extra `asr` membatasi `av<17` (tes penjaga di `test_dependencies.py`). Ditemukan saat uji di server GPU.

### Known limits
- Pemisahan pembicara dan pengenal suara nyata menunggu token Hugging Face (S1.4, S4.2 bagian pyannote, S6.4). Mutu bahasa Indonesia dan keputusan `language=id` belum diukur (tak ada suara Indonesia di mesin pengembang; S1.3 butuh rekaman nyata). Docker GPU belum dicoba (image dasar tanpa CUDA).

## [0.7.1] - 2026-12-15

### Added
- S1.1 selesai: spike `s1_llm_tools.py` dijalankan pada `Qwen4-35B-A3B-Uncensored` (lewat `https://llm.example.com/v1`; alamat LAN tak terjangkau dari mesin pengembang): TOOL_CALLING, JSON_MODE, TOOL_ROUNDTRIP, JSON_SCHEMA semuanya PASS. Putusan final: `COMI_MODE=tools`. Hasil, perintah menjalankan ulang (tanpa kunci), dan batas yang teramati ada di `docs/spikes/RESULTS.md`.
- Rekap dan Comi diverifikasi untuk pertama kalinya pada **model sungguhan** (sebelumnya hanya LLM palsu dan demo): rekap valid tanpa poin terbuang dengan tenggat "Jumat" diurai benar; Comi menjawab empat pertanyaan dengan rantai alat yang benar, kutipan sah, `notfound` jujur, dan penolakan sopan untuk pertanyaan di luar topik. Pengaturan LLM disimpan lewat API admin (terenkripsi di basis data; kunci tak pernah masuk repositori).

### Known limits
- Validasi kutipan tidak memeriksa bahwa segmen yang dikutip milik rapat yang sedang dibicarakan (teramati sekali: `[S29]` dari rapat lain di bawah butir rapat 11, isinya kebetulan sama). Lihat RESULTS.md.

## [0.7.0] - 2026-12-15

Slice S10 (pengerasan dan rilis kandidat) selesai. Demo dijalankan nyata: `PROVIDERS_MODE=demo docker compose up -d --build` menjalankan db, api, worker, web, dan proxy HTTPS; `bash scripts/smoke.sh` mencetak `SMOKE OK` lewat proxy; 21 uji Playwright lulus (alur emas, kebocoran antarpengguna, aksesibilitas pada semua layar tanpa pelanggaran serius, gerak berkurang); 462 uji web dan 628 uji backend lulus.

### Added
- S10.3: `docs/design/IMPLEMENTATION_NOTES.md`: tinjauan visual tiap layar pada 1440×900 dan 390×844 terhadap mockup, daftar selisih yang disengaja beserta alasannya, selisih yang belum dibuat (menunggu keputusan pemilik di S11), dan batas tinjauan (tanpa perbandingan piksel, hanya status Comi siaga yang dilihat, hanya Chromium).
- S10.3: `PrivacyNote` di Rapat baru: "Audio diproses di server ini dan tidak dikirim keluar" dan apakah teks transkrip hanya ke model di jaringan lokal atau ke luar, dari `GET /api/privacy` (tanpa alamat server); gagal dibaca = tidak menyatakan apa pun. Endpoint ini ada sejak S7.1 tetapi tak dipakai UI mana pun sampai sekarang.

### Fixed
- Luapan di ponsel: tata letak satu kolom memakai `1fr` (isi lebar mendorong halaman melewati layar; Tanya Comi dan detail rapat terpotong); kini `minmax(0, 1fr)` di semua modul CSS. Pemutar audio tak lagi melebar (batang garis waktu boleh menyusut; di bawah 720 px garis waktu pindah ke baris sendiri); baris pembicara dan kepala Tanya Comi membungkus.
- Waktu topik di rekap tercetak tebal dan terang, dan angka disk di Penyimpanan tak redup: modul CSS menarget kelas `.num` global dengan nama polos sehingga aturannya tak mengenai apa pun. Kini `:global(.num)`.
- Tiga penjaga baru di `tokens.test.ts` untuk ketiga kelas masalah itu (`1fr` polos, `.num` polos di modul, batang garis waktu bermin-lebar).

### Changed
- Tes halaman Rapat baru memakai pembantu `chain` yang menjawab `/api/privacy` sendiri agar urutan jawaban lain tak bergeser.

## [0.6.2] - 2026-12-15

### Added
- S10.2: Playwright Test dan `@axe-core/playwright` (`npm run test:e2e`, `frontend/playwright.config.ts`, `frontend/e2e/`), dijalankan terhadap tumpukan mode demo yang sedang berjalan. Setup global membuat admin sekali pakai lewat `docker compose exec` (atau memakai `E2E_ADMIN_EMAIL` dan `E2E_ADMIN_PASSWORD`); data uji dibuat lewat API.
- S10.2: `flow.spec.ts` (7 uji): jalur emas (masuk lewat formulir, buat rapat, pilih "Unggah file", "Mulai proses", status "Selesai", rekap, klik kutipan menyorot ucapan, tanya Comi dengan tanggal hari ini sampai muncul jawaban berkutipan, Comi terlihat, rail sumber); kutipan Comi membuka rapat pada detiknya tanpa memutar audio; tanggal kosong dijawab jujur tanpa layar galat; bukan peserta tak bisa membuka rapat dan Comi tak membocorkan isi atau judulnya; anggota diarahkan keluar dari `/admin`; admin melihat tab dan daftar anggota; keluar mengakhiri sesi.
- S10.2: `a11y.spec.ts` (11 uji): axe (WCAG 2.0/2.1 A dan AA) tanpa pelanggaran serius atau kritis pada Masuk, Beranda, Rekam rapat baru, Tanya Comi (kosong dan dengan jawaban), Suara saya, detail rapat, dan ketiga tab Pengaturan; ditambah satu uji kontrol yang harus menemukan tombol tanpa nama, gambar tanpa alt, dan kontras rendah sehingga lulusnya uji lain berarti.
- S10.2: `motion.spec.ts` (3 uji): Comi bergerak secara bawaan (kontrol), dan dengan `prefers-reduced-motion: reduce` tak ada animasi yang berjalan di Tanya Comi, Beranda, maupun saat Comi menjawab.
- `docs/DEPLOY.md`: bagian "Uji untuk pengembang". Rute Caddy (`/api` ke api, sisanya ke web) sudah ada sejak S5.2.

### Changed
- Ruling: elemen `role="alert"` bawaan Next (pengumuman rute) selalu ada di halaman, jadi uji "bukan layar galat" memeriksa alert di dalam percakapan saja.

### Known limits
- E2E butuh Docker di mesin yang sama (untuk membuat admin uji) kecuali `E2E_ADMIN_*` diberikan; berjalan satu worker karena satu antrean pemrosesan; hanya Chromium, hanya 1440×900.

## [0.6.1] - 2026-12-15

### Added
- S10.1: `scripts/smoke.sh` (uji asap lewat proxy HTTPS, `SMOKE OK` bila lulus): API sehat, mode demo, http dialihkan 308 ke https, buat admin sekali pakai (sandi acak tak dicetak), masuk, buat rapat, unggah `tiny.wav`, tunggu `done`, rekap dan transkrip ada, audio 206 (Range), Comi menjawab lewat SSE sampai `done`, `/api/admin/health` sehat, lalu menonaktifkan akun uji bila masih ada admin lain. Dicoba gagal dengan benar pada tiga kasus (alamat salah, bukan dari akar repo, pemroses mati) dan lulus pada tumpukan nyata. Caddy tidak mengompres aliran SSE.
- S10.1: `docs/DEPLOY.md` (pertama kali, akses dari perangkat lain dan HTTPS dengan langkah memercayai CA per OS, mode demo/nyata, LLM, GPU, data dan pencadangan, pembaruan, keamanan, pemecahan masalah) dan `docker-compose.gpu.yml` (memesan GPU NVIDIA untuk worker; belum dicoba karena penyedia nyata belum ada).
- S10.1: `restart: unless-stopped` untuk semua layanan Compose.

### Fixed
- Worker **mati permanen** bila basis data sebentar tak terjangkau (restart `db` saat pembaruan): galat putaran merambat keluar dari loop dan kontainer berhenti, sehingga rapat menumpuk antre. Kini putaran yang gagal dicatat dan diulang setelah 10 detik; `worker.main` dipecah menjadi `step` (dapat diuji) dan `main`; pekerjaan berkala memakai `Timers` (None = langsung jatuh tempo, jadi denyut pertama tak menunggu). Ditemukan saat uji asap sesudah `db` dibuat ulang.
- `db` kini hanya terikat ke `127.0.0.1:5433` (sebelumnya semua antarmuka) padahal memakai sandi bawaan `metups`; tes dari host tetap bisa.

### Changed
- Ruling: tidak ada `backend/Dockerfile.worker`: satu image (`metups-backend`, sudah membawa `ffmpeg`) dipakai `api` dan `worker`; pemisahan baru berguna bila penyedia nyata membutuhkan pustaka CUDA (S4.2).
- Ruling: uji asap memakai `PROVIDERS_MODE=demo` (plan menyebut `METUPS_FAKE_PROVIDERS=1`, nama yang tak pernah dipakai) dan Caddyfile tetap di `docker/Caddyfile` (plan menyebut `deploy/`).

## [0.6.0] - 2026-12-15

Slice S9 (admin, retensi, anggota) selesai. Demo dijalankan nyata di Chromium lewat Compose: admin menyimpan "Hapus segera" lewat dialog konfirmasi, worker menghapus audio 6 rapat (audio menjawab 410, `has_audio: false`) sementara transkrip dan rekap tetap ada; email ganda saat mengundang ditolak dengan pesan jelas dan isian tetap, lalu undangan dengan email baru muncul di daftar dan sandi awalnya bisa dipakai masuk.

### Added
- S9.2: halaman `/admin` bertab (`Tabs`, pola WAI-ARIA: panah dan Home/End, satu tab dalam urutan Tab): **Model AI** (`LlmSettings`), **Penyimpanan** dan **Anggota**. Hanya panel aktif yang dirender, jadi tab lain tak memuat apa pun sebelum dibuka.
- S9.2: `RetentionSettings`: pilihan "Audio asli" (30, 90, 180 hari, selamanya, segera setelah transkrip jadi; batas lain yang diatur lewat API ikut tampil apa adanya), simpan hanya mengirim `retention`. Memperpanjang tersimpan langsung; **memendekkan** (termasuk "segera") meminta konfirmasi yang menyebut akibatnya (audio lebih dari N hari dihapus paling lambat sejam lagi, rapat tak bisa diputar ulang, tidak bisa dipulihkan, transkrip dan rekap tetap) dan tak mengirim apa pun sampai disetujui. Menampilkan apa yang selalu disimpan (transkrip, rekap, voice print), pemakaian disk ("38,4 GB dari 500 GB" dengan bilah progres) dan status pemroses rapat (aktif, belum pernah terlihat, atau tidak terlihat selama N menit); kegagalan memuat disk tak merusak formulir.
- S9.2: `MemberTable`: daftar anggota (nama, email, peran, suara Terdaftar/Belum daftar, status Aktif/Nonaktif, penanda "(kamu)", hitungan). **Undang anggota** (dialog: nama, email, kata sandi awal minimal 8 karakter dengan petunjuk menyampaikannya lewat saluran aman, peran): validasi di klien sebelum mengirim; galat server (mis. "Email sudah terdaftar.") tampil di dialog tanpa menghapus isian. **Kelola** (nama, peran, kotak "Akun aktif" dengan penjelasan akibat nonaktif, kata sandi baru opsional): hanya field yang berubah yang dikirim; tombol simpan mati bila tak ada perubahan; menurunkan atau menonaktifkan akun sendiri meminta konfirmasi "Kehilangan akses admin?"; penolakan server ("Harus tersisa minimal satu admin aktif.") tampil di dialog.
- S9.2: primitif `Select`, `Dialog` (dialog formulir yang melepas isinya saat tertutup), `Tabs`.

### Changed
- Ruling: undangan memakai kata sandi awal yang ditetapkan admin (belum ada surel keluar atau tautan undangan); admin menyampaikannya sendiri.
- Ruling: konfirmasi retensi hanya untuk pemendekan; memperpanjang tak mengancam data, jadi tak diganggu.

### Known limits
- Belum ada layar bagi anggota untuk mengganti kata sandinya sendiri; admin yang mengaturnya lewat Kelola.

## [0.5.1] - 2026-12-15

### Added
- S9.1: retensi audio (`services/retention.py`): `purge_expired_audio(db, now, retention_days)` menghapus folder audio rapat (`data/audio/{id}`) yang dibuat lebih dari N hari lalu (batas tepat N hari belum dihapus) dan mengisi `audio_deleted_at`; transkrip, rekap, dan voice print tak tersentuh, dan audio yang sudah terhapus menjawab 410 sementara halaman rapat tetap terbuka (`has_audio: false`). `None` = simpan selamanya. `0` = segera setelah transkrip jadi (hanya rapat `done`). Rapat yang masih diunggah, antre, atau diproses tak pernah disentuh; rapat `failed` baru dihapus setelah batasnya (bukan oleh "segera"). Folder yang gagal dihapus (izin, dipakai proses lain) dicoba lagi putaran berikutnya tanpa menghentikan rapat lain; berkas yang sudah tak ada cukup dicatat terhapus; hanya folder rapat itu sendiri yang dihapus; batas di luar 0 sampai 3650 ditolak.
- S9.1: pengaturan retensi (`get_retention_days`, `save_retention_days`): bawaan 90 hari, "selamanya" disimpan sebagai `null` (berbeda dari "belum diatur"). `GET /api/admin/settings` kini memuat `retention: {audio_days}`; `PUT` menerima `llm`, `retention`, atau keduanya (yang tak dikirim tak berubah; permintaan kosong 422; nilai buruk 422 dengan alasan). `retention.audio_days` wajib ada (null = selamanya).
- S9.1: worker mencatat denyut tiap 30 detik dan menghapus audio kedaluwarsa tiap jam dan sesudah tiap job selesai (agar "hapus segera" benar-benar segera); kegagalan pekerjaan sampingan itu dicatat tetapi tak mematikan worker.
- S9.1: `GET /api/admin/health` (hanya admin): `db`, `worker_last_seen`, `llm: {configured, is_local}` (tanpa alamat dan kunci), `disk_free_gb`, `disk_total_gb`, `audio_used_bytes`.

### Changed
- Ruling: batas retensi dihitung dari `created_at` rapat (saat audionya masuk), bukan `started_at`; rekaman lama yang baru diunggah tak langsung terhapus pada putaran berikutnya. Biayanya: rapat yang dibuat lalu audionya baru diisi berhari-hari kemudian dihitung dari pembuatannya.
- Ruling: penghapusan dijalankan tiap jam (plan: sekali sehari) karena kebijakan "hapus segera setelah transkrip jadi" ada di mockup admin.
- Ruling: `llm` pada health hanya menyatakan sudah diatur atau belum; uji koneksi sungguhan tetap lewat tombol "Tes koneksi" agar halaman kesehatan tak menunggu server LLM yang mati.
- Audio Range (206) dan 410 sudah dikerjakan di S3/S4 (`tests/test_audio_range.py`); S9.1 hanya menambah sisanya.

## [0.5.0] - 2026-12-15

Slice S8 (Comi, asisten rapat) selesai. Demo dijalankan nyata di Chromium lewat Compose (mode demo, `DemoLLM`): pertanyaan "Tolong ingatkan saya apa yang dilakukan pada meeting hari Senin tanggal 14-12-2026" dijawab dengan teks yang mengalir, kutipan berwarna yang menaut ke rapat, dan rail sumber; "Bagaimana dengan hari Minggu 13-12-2026?" dijawab "Tidak ada rapat pada Minggu, 13-12-2026." dengan wujud tak ketemu. Belum pernah dicoba dengan model bahasa sungguhan (server LLM mati, S1.1).

### Added
- S8.5: layar Tanya Comi (`/assistant`): kepala dengan Comi 116 px dan teks status ("siap membantu", "mendengarkan", "mencari di rapat…", "menjawab", "tidak menemukan datanya"), percakapan (`ChatThread`), kotak pertanyaan (`Composer`) dan rail "Sumber jawaban" (`SourcesRail`, dikelompokkan per rapat dengan jumlah kutipan; tersembunyi di bawah 1180 px). Membuka layar memuat percakapan terakhir; "Percakapan baru" memulai yang baru; riwayat yang lebih lama belum bisa dibuka.
- S8.5: `parseSse` (potongan terbelah di mana saja, termasuk di tengah karakter multi-byte dan CRLF; komentar diabaikan; peristiwa yang belum lengkap saat aliran putus dibuang; berhenti membaca melepas koneksi), `apiStream` (POST JSON dengan CSRF; 401 menyimpan halaman tujuan lalu ke login; abort diteruskan) dan `postMessageStream`.
- S8.5: status Comi mengikuti peristiwa SSE (`stateForSseEvent`) dan ketikan (mendengarkan saat kotak terisi, siaga saat kosong atau kehilangan fokus). Wujud "tak ketemu" bertahan 3 detik sesudah jawaban selesai dan dibatalkan oleh pertanyaan berikutnya. Kotak terkunci selama Comi menjawab; kirim ganda diabaikan; Enter mengirim, Shift+Enter baris baru, Enter saat IME menyusun tidak mengirim.
- S8.5: penutup jujur: `notfound` menampilkan kalimat dari server tanpa gaya galat; `error` menampilkan pesan berbahasa biasa tanpa jejak teknis; aliran putus menandai jawaban "terputus" dan membuka kotak lagi. Pertanyaan yang gagal dikembalikan ke kotak. Draf disimpan di `sessionStorage` (`draft:assistant`), baru dihapus setelah server menerima pertanyaan, sehingga selamat dari muat ulang dan login ulang (diuji pada saat `goto` dipanggil, karena muat ulang penuh membuang kode sesudahnya). Aliran dibatalkan saat halaman ditinggalkan.
- S8.5: kutipan di jawaban: `[S12]` dan `[S12, S15]` menjadi chip berwarna menurut pembicara ("31:42 · Dimas", pembicara belum dikenali ditulis utuh, mis. "Pembicara 2") yang menaut ke `/meetings/{id}?t={detik}`; penanda tanpa kutipan padanannya (atau yang belum lengkap di ujung aliran) tak pernah tampil mentah. Teks model dirender sebagai teks, bukan HTML; baris berawalan "-" menjadi daftar dan `**tebal**` menjadi penekanan.
- S8.5: `?t=` di detail rapat menyorot ucapan pada detik itu dan menggeser audio **tanpa memutar** (`AudioPlayerHandle.seekTo(s, { play: false })`), sekali per kunjungan; nilai tak sah atau di luar rentang diabaikan.
- S8.5: `AskPanel` di Beranda (Comi 68 px, tautan "Tanya Comi", dua saran yang menaut ke `/assistant?q=…` dan hanya mengisi kotak, tidak mengirim); item "Tanya Comi" di sidebar aktif; `Citation` bisa berupa tautan (`href`) selain tombol.
- S8.5: backend: kutipan Comi memuat `user_id` (warna pembicara) dan `meeting_started_at` (rail sumber); potongan `delta` diberi jeda 30 ms (`DELTA_DELAY_S`) agar teks dan status "menjawab" benar-benar terlihat mengalir; `Cache-Control: no-cache, no-transform` pada aliran.

### Fixed
- Percakapan yang disimpan sebelum 0.5.0 (kutipan tanpa `meeting_started_at` dan `user_id`) merobohkan seluruh halaman dengan `RangeError: Invalid time value`; kini tanggal dihilangkan, warna netral, dan label ditulis utuh. Ditemukan lewat pemeriksaan di browser, bukan tes.
- Proksi Next mengompres aliran SSE (`Content-Encoding: gzip`) sehingga browser menerima semua potongan sekaligus di akhir; `no-transform` mencegahnya. Curl tanpa `Accept-Encoding` tidak memperlihatkan masalah ini.
- Label kotak pertanyaan tercetak di dalam kotak karena kelas `.sr` hanya ada di mockup.

### Changed
- Ruling: halaman membaca `?q=` dan `?t=` dari `window.location` (bukan `useSearchParams`) agar halaman tak butuh batas Suspense dan tetap bisa dirender statis.
- Ruling: layar membuka percakapan terbaru, bukan daftar percakapan (mockup tak memuat daftar).

### Known limits
- Belum ada `error.tsx`: galat render di sisi klien menampilkan halaman galat bawaan Next berbahasa Inggris. Tidak ada kontrol riwayat percakapan lama dan tidak ada auto-scroll yang menahan diri bila pengguna menggulir ke atas (hanya menggulir saat pesan baru ditambahkan).
- Status "menjawab" dan denyut inti memakai potongan dari jawaban yang sudah utuh; dengan model sungguhan, teks mulai mengalir baru setelah seluruh jawaban dibuat dan divalidasi.

## [0.4.4] - 2026-12-15

### Added
- S8.4: `<Comi state size amplitude? />` (`components/comi/`), dipindahkan dari `docs/design/mockups/persona.{js,css}`: SVG makhluk lubang hitam dengan lima status (siaga, mendengar, berpikir, menjawab, tak ketemu) yang seluruhnya digerakkan CSS lewat atribut `data-state`. `aria-label` mengikuti status ("Comi sedang mencari di data rapat", dst., juga diekspor sebagai `COMI_LABELS`); id gradien dan filter unik per instans lewat `useId`; aturan `[transform]` dari mockup dipertahankan; `prefers-reduced-motion` mematikan semua animasi.
- S8.4: denyut inti saat menjawab: prop `amplitude` (dijepit 0,8 sampai 1,3) dipicu pemanggil per potongan teks; tanpa prop, denyut acak 0,95 sampai 1,09 tiap 140 ms. Dengan gerak dikurangi tidak ada timer sama sekali; timer berhenti dan inti kembali ke 1 saat status berganti atau komponen dilepas.
- S8.4: `lib/comiState.ts`: `ComiState` dan `stateForSseEvent(event, current)` (`thinking` dan `tool` = berpikir; `delta` dan `citations` = menjawab; `notfound` = tak ketemu; `done` dan `error` = siaga; peristiwa tak dikenal tidak mengubah status). Status "mendengar" tidak datang dari server, klien yang memicunya saat pengguna mengetik.

### Known limits
- Komponen belum dirender di halaman mana pun sampai S8.5, jadi CSS-nya belum diperiksa lewat build Next dan tampilannya belum dilihat di browser.

## [0.4.3] - 2026-12-15

### Added
- S8.3: agen Comi (`services/assistant/agent.py`): `run_agent(db, llm, user, session_id, question, today, mode)` menghasilkan peristiwa SSE `thinking`, `tool`*, lalu `notfound` atau `delta`+ dengan `citations`, lalu `done` (berisi `message_id`); `error` mengakhiri aliran tanpa `done`. Prompt sistem memuat tanggal dan zona waktu hari ini, nama dan id pengguna dari sesi, serta aturan (hanya soal rapat, alat kosong = jujur, kutipan `[S<segment_id>]` wajib). Maksimum 6 pemanggilan alat per pertanyaan (yang lebih dari itu dijawab "batas tercapai" ke model); galat argumen alat dikembalikan ke model agar memperbaiki diri, `user_id` buatan model ditolak.
- S8.3: validasi kutipan sebelum apa pun tampil: tiap `[S<id>]` harus ada di hasil alat giliran itu dan terlihat oleh pengguna, dan wajib ada bila alat mengembalikan segmen. Gagal: diulang sekali dengan pesan koreksi; gagal lagi: `error` kode `no_valid_citation`, tanpa jawaban tersimpan. Penanda grup `[S1, S2]` diterima.
- S8.3: bila tidak ada alat yang mengembalikan data tetapi ada yang kosong, hasilnya `notfound` dengan kalimat deterministik dari argumen alat ("Tidak ada rapat pada Minggu, 13-12-2026."), karangan model dibuang. Rapat yang ada tetapi tak terlihat dan rapat yang tak ada menghasilkan kalimat yang persis sama.
- S8.3: hasil alat dibungkus `<<DATA_RAPAT>>` ... `<<AKHIR_DATA>>` dengan penanda di dalam isi dinetralkan, sehingga instruksi di dalam transkrip tak bisa menutup blok lebih awal.
- S8.3: mode `fallback` (`COMI_MODE=fallback`, untuk model tanpa tool-calling): aplikasi mengurai tanggal dengan `parse_id_date` lalu memanggil `list_meetings` dan `get_meeting` (maks 3 rapat), tanpa tanggal memakai `search_transcript`, lalu model hanya menyusun jawaban tanpa `tools`; kosong = `notfound` tanpa memanggil model.
- S8.3: API `POST|GET /api/chat/sessions`, `GET /api/chat/sessions/{id}` (riwayat dengan kutipan; tambahan di luar plan, dibutuhkan layar Tanya Comi), `POST /api/chat/sessions/{id}/messages` (SSE, header `Cache-Control: no-cache` dan `X-Accel-Buffering: no`, isi 1 sampai 2000 karakter). Percakapan hanya milik pembuatnya: pengguna lain, termasuk admin, mendapat 404. Pertanyaan tersimpan sebelum LLM dipanggil; jawaban tersimpan dengan `tool_trace` dan `citations` hanya bila selesai. Judul sesi diambil dari pertanyaan pertama; konteks model memuat 6 pesan terakhir tanpa jejak alat.
- S8.3: `LLMNotConfigured`, `UnconfiguredLLM` dan `llm_or_unconfigured` (menggantikan `_Misconfigured` milik router admin; uji koneksi tetap menjawab sama). Pesan galat ke anggota sengaja generik (alamat server LLM internal dan detail penolakan tidak dibuka); detailnya masuk log.
- S8.3: `DemoLLM` bisa menjalankan agen (memanggil satu alat menurut pertanyaan lalu menjawab dengan kutipan bertanda "(demo)"), `FakeLLM` menerima `ChatResult` dan `tool_reply(...)`.

### Changed
- Ruling: `run_agent` adalah generator sinkron, bukan `async` seperti di plan; klien LLM dan sesi DB sinkron, dan `StreamingResponse` menjalankannya di threadpool.
- Ruling: tidak ada streaming token langsung dari model. Semua panggilan LLM tanpa stream dan jawaban akhir dipecah per tiga kata setelah lolos validasi; token langsung akan menampilkan klaim tanpa kutipan sebelum sempat ditolak. Biayanya: pengguna menunggu seluruh jawaban dibuat sebelum teks mulai mengalir (Comi berstatus "Berpikir" selama itu).
- Ruling: kutipan wajib hanya bila hasil alat memuat id segmen; jawaban yang hanya berdasar `list_meetings` (ringkasan satu kalimat) tak wajib berkutipan. Prompt mengarahkan model memakai `get_meeting` atau `search_transcript` untuk isi rapat.
- Tes `test_assistant_tools.py` memakai `make`/`recap` dari `tests/helpers.py`.

### Known limits
- Belum dicoba pada model sungguhan (server LLM mati): format `tool_calls` dan kepatuhan pada aturan kutipan hanya diuji dengan LLM palsu dan demo. Penguraian peserta dari pertanyaan di mode fallback tidak dibuat (hanya tanggal dan kata kunci).

## [0.4.2] - 2026-12-15

### Added
- S8.2: `parse_id_date(text, today)` (`services/assistant/dates.py`): `DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY` (selalu hari-bulan-tahun), ISO, "14 Desember 2026" dan "14 des" (tanpa tahun = kemunculan terbaru yang belum lewat), hari ini / kemarin / besok, minggu dan bulan ini/lalu, nama hari ("Senin lalu" selalu sebelum hari ini; "Senin" saja = yang terbaru sampai hari ini; "Minggu" berarti hari hanya bila didahului "hari"). Dua tanggal menjadi rentang; satu tanggal mustahil (31-02) membuat seluruhnya `None` alih-alih menebak.
- S8.2: alat Comi (`services/assistant/tools.py`): `list_meetings` (maks 30, dengan peserta beserta id dan satu kalimat ringkasan), `get_meeting` (rekap tanpa `dibuang` + hanya segmen yang dikutip rekap; tanpa rekap: 30 segmen pertama dengan penanda terpotong; `NotFound` identik untuk rapat tak ada dan tak terlihat), `search_transcript` (lewat `search_segments`), `list_action_items` (maks 50; **`date_from`/`date_to` membatasi tenggat**, tugas tanpa tenggat tak ikut bila rentang diberikan). Semua hasil memuat `segment_id` dan `start_s` agar bisa dikutip, dan bisa diserialisasi JSON.
- S8.2: `TOOL_SPECS` (format function-calling, `additionalProperties: false`, tanpa `user_id`) dan `call_tool(db, user, name, arguments)`: menolak alat dan argumen tak dikenal (termasuk `user_id` buatan model), argumen wajib yang hilang, tanggal selain `YYYY-MM-DD` yang nyata, rentang terbalik, dan angka yang bukan bulat; menerima id yang ditulis model sebagai teks atau pecahan bulat.

### Changed
- Ruling: tenggat, bukan tanggal rapat, yang dibatasi `date_from`/`date_to` pada `list_action_items` (plan tidak merinci). "Tugasku minggu ini" lazimnya soal tenggat; pertanyaan tentang tugas dari rapat tertentu dijawab lewat `get_meeting`.

## [0.4.1] - 2026-12-15

### Added
- S8.1: `search_segments(db, user, query, date_from, date_to, limit=8)` (`services/search.py`): skor 0,6 x kemiripan kosinus pgvector + 0,4 x porsi kata kunci yang muncul sebagai kata utuh (regex `\m…\M`, kata sambung dan kata pendek dibuang), selalu lewat `visible_meeting_ids`; rentang tanggal inklusif menurut tanggal kalender Jakarta; hasil `SegmentHit` memuat judul rapat, detik mulai, dan nama pembicara (anggota, lalu label klaster, lalu "Pembicara tak dikenal"). Segmen tanpa vektor tetap ditemukan lewat kata kunci; pertanyaan kosong tak memanggil embedder; embedder yang gagal menurunkan pencarian ke kata kunci saja alih-alih menggagalkan pertanyaan; tanda `%`, `(` dan sejenisnya dalam pertanyaan diperlakukan sebagai teks biasa.
- S8.1: `TextEmbedder` (`embed_texts`), `HashingTextEmbedder` (kantong kata ter-hash 1024 dimensi, tanpa makna semantik; untuk mode demo dan tes), `BgeM3Embedder` (sentence-transformers, CPU; **belum dijalankan**), `get_text_embedder(settings)` (demo = hashing; nyata = bge-m3 atau None bila paketnya belum terpasang), `FakeTextEmbedder`.
- S8.1: `EmbedStage` (tiga percobaan, kelompok 64, idempoten; segmen tanpa kata tidak diindeks; tanpa penyedia, tahap dilewati dengan peringatan log agar rapat tidak gagal).

### Changed
- Ruling: tahap `embed` dijalankan **sebelum** `summarize` (spec bagian 5 menulis sebaliknya). Tahap LLM paling mudah gagal; bila `summarize` di depan, rapat yang rekapnya gagal tidak pernah diindeks dan Comi tak bisa mencarinya. Biayanya kecil: urutan tahap di spec berbeda dari kode. Pipeline bawaan kini tujuh tahap.
- Tes urutan tahap (`test_pipeline_stages.py`, `test_summary.py`) disesuaikan.

### Known limits
- Ambang `VECTOR_MIN = 0,45` dan bobot 0,6/0,4 belum diuji pada bge-m3 sungguhan (kalibrasi menyusul bersama S1.1/S1.4). Rapat yang diproses sebelum S8.1 belum berindeks (hanya kata kunci) sampai diproses ulang. Urutan penuh tanpa indeks ANN (`shortcut` di kode); cukup untuk puluhan ribu segmen.

## [0.4.0] - 2026-12-15

Slice S7 (rekap berkutipan) selesai. Demo dijalankan nyata di Chromium lewat Compose (mode demo): rapat diproses sampai rekap, klik kutipan menyorot segmen dan memajukan audio, tugas muncul di Beranda pemiliknya, admin menyimpan alamat dan menguji koneksi. Rekap oleh model bahasa sungguhan belum pernah dicoba karena server LLM mati (S1.1).

### Added
- S7.5: halaman `/admin` ("Pengaturan", hanya admin; anggota biasa diarahkan ke Beranda tanpa memuat apa pun) dengan `LlmSettings`: Base URL, API key, Model ID. Kunci tidak pernah diisi ulang dari server (kolom kosong, tersamar "••••••••" bila ada kunci; kosong saat simpan = pertahankan, ada "Hapus kunci tersimpan"). Label "Jaringan lokal" atau peringatan "Di luar jaringan lokal" mengikuti alamat yang tersimpan (hilang selama alamat diedit); LLM yang belum diatur ditulis "Belum diatur". Menyimpan alamat eksternal memunculkan dialog dengan alasan dari server (409) dan baru dikirim ulang dengan `confirm_external` setelah disetujui. Tombol "Tes koneksi" memakai pengaturan tersimpan: dinonaktifkan dengan petunjuk selama ada perubahan yang belum disimpan, menampilkan pesan sukses atau alasan gagal dari server.
- S7.5: item "Pengaturan" di sidebar aktif untuk admin.

### Changed
- Mockup `07-admin.html` memuat bagian "Transkripsi dan pembicara · Siap" yang sengaja tidak ditiru: belum ada endpoint status penyedia ASR dan menampilkan "Siap" berarti mengarang. Menyusul bersama penyedia nyata (S4.2). Tab Penyimpanan dan Anggota menyusul di S9.

## [0.3.10] - 2026-12-15

### Added
- S7.4: kolom "Tugas untukmu" di Beranda (`TaskList`, `GET /api/action-items?owner=me&status=open`): kotak centang dengan teks tugas, tenggat ("18 Des" atau "Tanpa tenggat") dan tautan ke rapat asalnya. Penanda "Terlambat", "Hari ini", "Besok" menurut tanggal kalender Jakarta (bukan UTC). Mencentang menyimpan lewat PATCH dan mencoret tugas tanpa menghilangkannya sampai halaman dimuat ulang; gagal menyimpan mengembalikan centang dan menampilkan pesan. Daftar kosong memberi petunjuk, galat muat bisa dicoba lagi tanpa menyembunyikan daftar rapat.
- `daysUntil` (selisih hari kalender) di `lib/dates.ts`.

### Changed
- Tes halaman Beranda memilih jawaban fetch menurut URL (kini ada dua permintaan: rapat dan tugas), bukan menurut urutan panggilan.

## [0.3.9] - 2026-12-15

### Added
- S7.3: rekap di halaman rapat (`SummaryView`), dua kolom bersama transkrip: ringkasan, topik (klik melompat ke awal topik), keputusan, tabel action item (centang selesai dengan pembaruan optimistis dan dikembalikan bila gagal disimpan; PIC bernama atau penanda "PIC belum jelas"; tenggat "18 Des" atau "Tanpa tenggat", penanda "Hari ini"), dan pertanyaan terbuka. Bagian kosong tidak ditampilkan; rapat tanpa ucapan menampilkan "Tidak ada isi yang bisa dirangkum".
- S7.3: kutipan (`Citation`) berlabel "mm:ss · Nama" menyorot segmen sumber di transkrip dan memajukan audio ke sana; pembicara belum dikenali memakai label utuh ("Pembicara 2"), anggota memakai nama depan. Rekap hasil suntingan diberi keterangan "Disunting · versi N".
- S7.3: `SummaryEditor`: ubah ringkasan, hapus atau tambah keputusan, tugas (PIC, tenggat), dan pertanyaan; baris kosong dibuang saat simpan; sumber poin lama dan topik dipertahankan, poin baru menjadi catatan tanpa sumber. Penolakan server (422) ditampilkan di formulir tanpa kehilangan isian.
- S7.3: toolbar rapat selesai atau gagal: Edit rekap, Salin (Markdown ke papan klip), Ekspor .md (unduhan), Buat rekap / Buat ulang rekap. Regenerasi memantau job `summarize` lalu memuat ulang rapat; rapat gagal tetap menampilkan transkrip, galat tahap, dan tombol buat ulang. Mengganti rekap hasil suntingan meminta konfirmasi lebih dulu.

### Fixed
- `httpx` dipindah dari extra `dev` ke dependency runtime. Sejak S7.1 image `api` gagal start (`ModuleNotFoundError: httpx`) karena `openai_compat.py` mengimpornya; tes tidak menangkapnya karena `httpx` terpasang di lingkungan dev. Tes baru `test_dependencies.py` memeriksa semua impor di `src/metups`.

### Changed
- `Citation`: nama aksesibel kini "mm:ss · Nama" (sebelumnya nama lebih dulu); `useJobStatus` mengosongkan kabar lama saat dinyalakan lagi.

## [0.3.8] - 2026-12-15

### Added
- S7.2: rekap berkutipan (`services/summary.py`): prompt berbahasa Indonesia dengan baris `[S<id> mm:ss Nama] teks`, tanggal rapat dan peserta; JSON bertipe (ringkasan, topik, keputusan, action item, pertanyaan terbuka); `validate_summary` membuang poin tanpa id sumber yang sah (dihitung di `dibuang`, juga dicatat di log) dan menyaring id tak dikenal; JSON rusak diulang maksimum dua kali dengan pesan galat (keluaran buruk ikut dikirim agar bisa diperbaiki), pagar kode dan teks di sekitar JSON ditoleransi; transkrip panjang (> ~60K token) memakai map-reduce dengan gabungan tanpa duplikat; tanpa ucapan: rekap kosong tanpa memanggil LLM. LLM tak terjangkau langsung gagal tanpa mengulang JSON.
- S7.2: `match_owner` (nama lengkap lalu nama depan; ambigu atau tak dikenal = tidak ada pemilik; PIC asli tetap disimpan di `owner_label`), tugas (`action_items`) mengikuti rekap terbaru dengan status selesai dipertahankan untuk teks yang sama, tenggat yang tak terbaca menjadi kosong.
- S7.2: `SummarizeStage` (dua percobaan) sebagai tahap terakhir pipeline; gagal tidak menghapus transkrip. `stages_for(kind)`: job `summarize` hanya membuat ulang rekap; worker memilih tahap menurut jenis job.
- S7.2: `GET /api/meetings/{id}` memuat `summary` (versi, `edited`, isi) dan `action_items` (dengan nama pemilik); `PATCH /api/meetings/{id}/summary` (versi baru dengan `edited_by`; sumber tak dikenal ditolak 422, catatan manual tanpa sumber boleh); `POST /api/meetings/{id}/summary/regenerate` (202, antre job `summarize`; 409 bila rapat belum selesai atau sudah ada job aktif); `GET /api/meetings/{id}/export.md` (Markdown dengan kutipan `[mm:ss Nama]`, kotak centang tugas, PIC dan tenggat; 404 untuk non-peserta atau bila belum ada rekap); `GET /api/action-items?owner=me|all&status=open|done|all` dan `PATCH /api/action-items/{id}` (hanya rapat yang terlihat).
- S7.2: `DemoLLM` (rekap sintetis bertanda "(demo)" yang sah dan bersumber pada segmen sungguhan) pada `PROVIDERS_MODE=demo`, `FakeLLM` untuk tes.

### Changed
- Pipeline bawaan kini enam tahap. Tanpa LLM yang diatur, rapat yang selesai ditranskrip berakhir `failed` di tahap summarize dengan pesan "LLM belum dikonfigurasi... di Pengaturan"; transkripnya tetap tersedia dan rekap bisa dibuat ulang setelah LLM diatur.

## [0.3.7] - 2026-12-15

### Added
- S7.1: `OpenAICompatClient` (`/chat/completions` kompatibel OpenAI: suhu 0,2, mode JSON, alat, aliran SSE; blok `<think>` dibuang dan penalaran disimpan terpisah; timeout, koneksi gagal, 429, dan 5xx menjadi `LLMUnavailable` yang bisa dicoba lagi, respons rusak dan 4xx menjadi `LLMError`; kunci API tak pernah muncul di pesan galat), `LLMClient`, `ChatResult`, `ChatDelta`, `ToolCall`.
- S7.1: pengaturan LLM di basis data (`app_settings`): kunci API dienkripsi Fernet dengan kunci turunan HKDF dari `SECRET_KEY` (IV acak, tak pernah dikembalikan ke klien; bila `SECRET_KEY` berubah, pesan jelas meminta kunci dimasukkan lagi), `null` mempertahankan kunci, `""` menghapusnya; nilai env `LLM_*` menjadi nilai awal sebelum admin menyimpan; alamat di luar jaringan lokal (`is_local_url`: loopback, RFC1918, link-local, `.local`, `.internal`, nama tanpa titik) butuh konfirmasi eksplisit (409).
- S7.1: `GET|PUT /api/admin/settings` (respons memuat `llm.is_local` dan `has_key`), `POST /api/admin/llm/test` (menjawab dengan kalimat yang jelas termasuk bila LLM belum diatur), `GET /api/privacy` untuk semua pengguna login (`{"llm_is_local": bool}`, tanpa alamat server; benar bila LLM belum diatur karena tak ada yang dikirim). Galat domain `LLMError` (502) dan `LLMUnavailable` (503).

## [0.3.6] - 2026-12-15

### Added
- S6.3: bagian "Pembicara" di detail rapat (`SpeakerList`) dengan status tiap klaster (Belum dikenali, Dikenali dengan persen skor, Ditetapkan manual, Nama manual), tombol "Beri nama" atau "Ubah", dan penanda di header "N pembicara belum dikenali". `NameSpeaker` (dialog "Siapa pembicara ini?"): pilih salah satu peserta rapat atau "Orang lain" dengan nama bebas, "Lepas nama" untuk klaster yang sudah dikenali; Simpan baru aktif setelah ada pilihan yang sah; galat server tetap di dalam dialog sehingga pilihan tidak hilang. Nama baru langsung tampil di daftar, transkrip, dan header tanpa muat ulang. Terbukti di browser: nama tersimpan di `speaker_clusters`.

## [0.3.5] - 2026-12-15

### Added
- S6.2: layar "Suara saya" (`/voice`): blok persetujuan (data biometrik, hanya di server, tidak dikirim ke model AI, bisa dihapus kapan saja), tiga kalimat tetap untuk dibacakan (rekam, rekam ulang menggantikan bukan menambah, hanya satu rekaman berjalan, berhenti otomatis setelah 20 detik, rekaman di bawah 1,5 detik dibuang dengan penjelasan), panel status (Belum terdaftar, Belum lengkap, Tersimpan; progres kalimat; tanggal tersimpan), Simpan hanya aktif setelah setuju dan tiga kalimat terekam (kirim multipart satu permintaan), Hapus hanya aktif bila sudah tersimpan dan meminta konfirmasi lewat `<dialog>` bawaan sebelum memanggil DELETE. Galat server (mis. 422 tanpa suara, 503 penyedia belum ada) ditampilkan dan rekaman dipertahankan untuk dicoba lagi.
- S6.2: `lib/mic.ts` (pesan galat mikrofon dan deteksi konteks aman dipakai bersama `Recorder`), `ConfirmDialog`, `ConsentBlock`, `EnrollSteps`, `formatDate`; item sidebar "Suara saya" aktif.
- Terbukti di Chromium sungguhan dengan mikrofon sintetis: tiga rekaman webm/opus disimpan lewat ffmpeg dan embedder demo ("Tersimpan pada 15 Des 2026"), lalu dihapus lewat dialog dan barisnya hilang dari basis data.

## [0.3.4] - 2026-12-15

### Added
- S6.1: pencocokan suara (`best_match`/`match_cluster`, kosinus dengan numpy; cocok hanya bila skor ≥ ambang dan selisih dengan kandidat kedua ≥ margin; kandidat berdimensi lain atau nol dilewati; `VOICE_MATCH_THRESHOLD` 0,55 dan `VOICE_MATCH_MARGIN` 0,05 dapat diatur dan **belum terbukti**, dikalibrasi di S6.5), `enroll` (wajib persetujuan; menyimpan rata-rata vektor yang dinormalisasi satu per satu, `consent_at` terisi; mendaftar ulang menimpa), `delete_voice` (baris dihapus fisik).
- S6.1: `IdentifyStage` sebagai tahap terakhir pipeline: hanya dibandingkan dengan voice print peserta rapat itu, 15 segmen terpanjang per klaster (≥ 1 detik), klaster yang sudah punya `user_id` (koreksi manual) tidak disentuh, satu orang tidak diberikan ke dua klaster (skor terbaik menang), dan tidak ada pekerjaan embedding sama sekali bila tak ada yang terdaftar.
- S6.1: `SpeakerEmbedder` pada penyedia, `FakeEmbedder` untuk tes, `DemoEmbedder` (profil energi spektrum; hanya untuk mencoba antarmuka, bukan pengenal pembicara sungguhan).
- S6.1: `GET /api/voice`, `POST /api/voice/samples` (3 sampai 5 contoh suara dalam satu permintaan, persetujuan wajib di permintaan yang sama, tiap contoh divalidasi dan diubah ke WAV; 503 jelas bila penyedia nyata belum ada), `DELETE /api/voice`, dan `PATCH /api/meetings/{id}/clusters/{cid}` (menetapkan peserta atau nama bebas; hanya bidang yang dikirim diterapkan; penetapan manual menghapus skor; voice print tak pernah berubah). `has_voice` di direktori anggota mengikuti pendaftaran.
- S6.1: `media.ffmpeg_to_wav` dipakai bersama oleh tahap convert dan contoh suara; galat `ServiceUnavailable` (503).

### Changed
- Persetujuan suara dikirim bersama contoh di `POST /api/voice/samples` dan tidak ada `POST /api/voice/consent` terpisah seperti di plan, agar tak ada profil setengah jadi tanpa embedding. Pencocokan murni dipisah ke `voicematch.py` untuk menghindari impor melingkar.

## [0.3.3] - 2026-12-15

### Added
- S5.1: `ChunkUploader` (antrean satu per satu menurut urutan, percobaan ulang dengan jeda berlipat dua, nomor yang sama tak pernah dikirim dua kali, galat permanen seperti 4xx tidak diulang, berhenti membombardir setelah satu potongan gagal total dan lanjut saat `flush()` atau saat koneksi kembali) dan `Recorder` (persetujuan wajib sebelum mulai, `MediaRecorder` dengan potongan 10 detik yang diunggah selagi merekam, penghitung waktu tabular yang tidak menghitung jeda, jeda dan lanjut, indikator sinyal, status pengiriman, peringatan sebelum menutup tab selama merekam atau ada potongan tertunda, `finish` hanya dipanggil setelah semua potongan terkirim, pesan jelas untuk izin mikrofon ditolak, mikrofon tak ada, mikrofon dipakai aplikasi lain, konteks tidak aman (butuh HTTPS), browser tanpa `MediaRecorder`, dan keterangan saat menunggu izin).
- S5.1: `AudioSource` pada halaman detail rapat tanpa audio: pilihan "Rekam di browser" atau "Unggah file"; bawaannya unggah bila browser tak bisa merekam.
- Terbukti di browser sungguhan (Chromium, mikrofon sintetis): rekaman 55 detik terkirim sebagai potongan, `finish` membuat job, webm tanpa metadata durasi tervalidasi (durasi dihitung dengan men-decode) dan diproses sampai transkrip tampil.

### Changed
- Di Compose, `COOKIE_SECURE` kini bawaan `true` (akses lewat HTTPS) dan port web hanya dibuka di loopback (`127.0.0.1:3000`); isi `COOKIE_SECURE=false` di `.env` bila Metups dibuka lewat http biasa. Akses dari jaringan lewat proxy HTTPS.

### Known limitations
- `audio.duration` untuk webm hasil MediaRecorder bernilai `Infinity` di Chromium; pemutar memakai durasi dari server dan geser tetap bekerja di Chromium. Firefox dan Safari belum diuji; bila bermasalah, buat salinan dengar yang dinormalkan di tahap convert (catat di S10).
- Pilihan perangkat mikrofon dari mockup tidak dibuat; browser memakai mikrofon bawaan.

## [0.3.2] - 2026-12-15

### Added
- S4.3 (backend): `GET /api/meetings/{id}` kini `MeetingDetail` (`meeting`, `segments` berurutan waktu tanpa embedding, `clusters` dengan nama orang bila sudah dikenali tanpa email, `summary: null` dan `action_items: []` sampai S7); `has_audio` pada data rapat; `GET /api/meetings/{id}/audio` dengan Range (206, 416, `Accept-Ranges`), 410 bila audio dihapus retensi, 404 bila belum ada atau berkas hilang atau jalur di luar `DATA_DIR`; kolom `meetings.audio_mime` (migrasi `0002`) diisi saat validasi dan dipakai sebagai `Content-Type`.
- S4.3 (web): `TranscriptPane` berjendela (hanya baris di sekitar viewport yang dirender, tinggi baris diukur setelah tampil, 5000 segmen tetap di bawah 200 simpul DOM, segmen aktif di luar layar digulirkan ke tampilan), `AudioPlayer` (putar/jeda, lajur pembicara berwarna yang berfungsi sebagai slider dengan panah ±5 detik, `seekTo`, pesan bila audio tak bisa diputar), `buildLane`, `formatClock`, dan halaman detail yang menautkan klik transkrip dengan posisi audio serta menyorot segmen yang sedang diucapkan. Audio yang dihapus retensi menyembunyikan pemutar dan menjelaskannya.
- `PROVIDERS_MODE` diteruskan oleh `docker-compose.yml`.

### Changed
- Keterangan status selesai: "Transkrip ada di bawah. Rekap otomatis menyusul." (diganti rekap di S7).

## [0.3.1] - 2026-12-15

### Added
- S4.1: antarmuka penyedia (`ASRProvider`, `DiarizationProvider`, `AsrSegment`, `Turn`), `assign_clusters` (pembicara dengan tumpang tindih terbesar yang dijumlahkan per pembicara; seri untuk yang bicara lebih dulu; segmen berdurasi nol memakai giliran yang sedang berlangsung), dan tahap `TranscribeStage`, `DiarizeStage`, `AlignStage` yang menulis `Segment` dan `SpeakerCluster`. Klaster diberi nomor "Pembicara N" menurut kemunculan pertama, pembicara tanpa kata tidak dibuatkan klaster, teks kosong dibuang, id segmen naik mengikuti waktu, dan `AlignStage` idempoten. Hasil antara (`asr.json`, `turns.json`) tersimpan di folder kerja agar bisa dilanjutkan.
- S4.1: `PROVIDERS_MODE=demo` memakai penyedia sintetis deterministik (kalimat bertanda "(demo)", dua pembicara bergantian per 12 detik) untuk mencoba antarmuka tanpa GPU. Mode `real` (bawaan) belum tersedia sampai S4.2 dan gagal dengan pesan jelas pada tahap transcribe, bukan memalsukan transkrip. `LazyProviders` membangun penyedia saat dipakai sehingga worker tidak mati saat start.

### Changed
- Pipeline bawaan kini convert, transcribe, diarize, align. Selama S4.2 belum ada, rapat yang diunggah pada mode `real` berakhir `failed` di tahap transcribe dengan pesan yang menjelaskan; set `PROVIDERS_MODE=demo` pada `.env` untuk melihat transkrip contoh.

## [0.3.0] - 2026-12-15

Slice S3 (Upload sampai status pemrosesan) selesai. Demo terbukti di browser lewat Compose: `tiny.wav` diunggah dari halaman detail rapat, status berubah "Menunggu" lalu "Selesai" otomatis lewat polling, dan Beranda menampilkan "Selesai"; berkas audio kosong ditolak dengan pesan "Audio kosong: tidak ada suara yang bisa diproses." beserta tombol Coba lagi.

### Added
- S3.3: `ConvertStage` (ffmpeg ke `audio.wav` 16 kHz mono PCM, ditulis atomik, `-protocol_whitelist file`, pesan galat memuat ujung stderr ffmpeg) menjadi tahap pertama `default_stages()`.
- S3.3: `UploadDrop` (pilih atau seret berkas, pemeriksaan awal tipe dan ukuran kosong, progres unggah lewat XHR, Batalkan, Ganti file, Coba lagi), `apiUpload`, `Progress`, `useJobStatus` (polling 3 detik, berhenti saat selesai/gagal/401/404/unmount, galat sementara tidak menghentikan), label tahap berbahasa Indonesia, dan `formatBytes`.
- S3.3: baris rapat di Beranda menampilkan tahap dan persentase saat diproses dan berganti ke tag Selesai atau Gagal; halaman detail menampilkan zona unggah untuk rapat tanpa audio, progres tahap, dan alasan kegagalan, serta memuat ulang saat job selesai.
- S3.3: layanan `worker` di `docker-compose.yml` (image sama dengan `api`, `python -m metups.worker`); `UV_HTTP_TIMEOUT` dinaikkan di Dockerfile karena unduhan PyPI sempat time-out.

### Changed
- Unggah dilakukan dari halaman detail rapat (bukan halaman Rapat baru) sehingga jalur pemulihan bila unggah gagal sama dengan jalur biasa. Selisih dari mockup `02-rekam.html`; catat di S10.3.

## [0.2.2] - 2026-12-15

### Added
- S3.2: antrean job di Postgres: `claim_next` (`FOR UPDATE SKIP LOCKED`, job tertua dulu; diuji dengan dua koneksi sungguhan, termasuk baris yang sedang dikunci worker lain), `requeue_stale` (job `running` yang macet 30 menit dikembalikan ke antrean dan lanjut dari tahap terakhirnya), `run_job` (tahap berurutan, lanjut dari `job.stage`, percobaan ulang per tahap 3 kali untuk non-LLM dan 2 untuk LLM, tulisan percobaan gagal di-rollback, `progress` per tahap, folder kerja dibersihkan saat sukses dan dipertahankan saat gagal).
- S3.2: `GET /api/meetings/{id}/status` (`state`, `stage`, `progress`, `error`; 404 untuk non-peserta; `state: "none"` bila belum ada job), `worker.py` (`python -m metups.worker`, jeda 2 detik saat antrean kosong), protokol `Stage` dan `StageContext`.

## [0.2.1] - 2026-12-15

### Added
- S3.1: `POST /api/meetings/{id}/audio` (unggah), `PUT /api/meetings/{id}/chunks/{n}` (rekam per potongan; nomor sama menimpa, aman diulang), dan `POST /api/meetings/{id}/finish`. Keberhasilan membuat job `process` dan mengubah status rapat ke `queued`; peserta atau admin boleh mengunggah, non-peserta mendapat 404; satu rapat hanya satu audio dan satu job aktif.
- S3.1: `validate_audio` memakai `ffprobe`: menolak berkas kosong, bukan audio, tanpa trek audio, audio berdurasi 0, dan melebihi `MAX_MEETING_HOURS`; hanya kontainer wav/mp3/mp4/m4a/webm/ogg/flac/aac yang diizinkan (allowlist format) dan `ffprobe` dijalankan dengan `-protocol_whitelist file`. Bila header tak memuat durasi (webm dari MediaRecorder), durasi dihitung dengan men-decode berkas.
- S3.1: `ChunkStore` (tulis atomik, `assemble` menolak nomor yang hilang dengan menyebut nomornya, potongan tetap tersimpan agar klien bisa menyusul), batas ukuran total dan per potongan (413), `pipeline/jobs.enqueue`, galat `TooLarge` (413). ffmpeg dipasang di image API.

### Changed
- `InvalidAudio` kini 422 (sebelumnya 400), mengikuti Plan 1 Task 6.
- Unggahan selalu disimpan sebagai `audio/{id}/original.bin`; nama dan ekstensi dari klien tidak dipakai karena ekstensi memengaruhi deteksi format ffmpeg.

## [0.2.0] - 2026-12-15

Slice S2 (Rapat dasar dan akses) selesai. Demo terbukti di browser lewat Compose: admin membuat rapat dari "Rekam rapat" lalu melihat detailnya; anggota non-peserta membuka rapat itu dan mendapat halaman "Rapat tidak ditemukan", Beranda-nya tidak memuat rapat tersebut; admin melihat semua rapat.

### Added
- S2.3: halaman Rapat baru (`/meetings/new`): judul, waktu mulai dalam WIB (bawaan: sekarang di Jakarta, dikirim sebagai `+07:00`), dan `ParticipantPicker` (daftar centang anggota aktif; pembuat selalu ikut, terkunci, ditandai "· kamu"; tag "Suara terdaftar" atau "Belum daftar suara"). Galat server ditampilkan; daftar anggota yang gagal dimuat tidak menghalangi pembuatan rapat.
- S2.3: kerangka Detail rapat (`/meetings/[id]`): header (judul, waktu, avatar peserta, tag status), teks sesuai status, daftar peserta, dan halaman "Rapat tidak ditemukan" yang sama untuk rapat yang tak ada maupun yang tak boleh dilihat. Id non-angka dianggap tak ditemukan tanpa memanggil API.
- S2.3: `ButtonLink` (tautan berwujud tombol), `nowInJakartaLocal`, `jakartaLocalToIso`.

### Changed
- Tombol "Rekam rapat" di sidebar aktif dan menuju `/meetings/new`; keadaan kosong Beranda punya tombol "Buat rapat". Pemilih peserta berupa daftar centang untuk tim kecil, bukan tombol "Tambah" seperti di mockup (selisih sengaja, catat di S10.3).

## [0.1.2] - 2026-12-15

### Added
- S2.2: Beranda memuat `GET /api/meetings` dan menampilkan sapaan serif, daftar rapat berbaris (`MeetingRow`: judul, "Sen, 14 Des · 09:30 · 1 j 12 mnt" dalam `Asia/Jakarta`, avatar peserta berwarna stabil maksimal 5 dengan penghitung `+N`, tag status), keadaan memuat, galat yang bisa diulang, dan keadaan kosong yang menunjukkan langkah berikutnya. `formatMeetingMeta` tidak bergantung pada ICU peramban.

### Changed
- Sapaan antarmuka memakai "kamu" seperti di seluruh mockup yang disetujui (sebelumnya "Anda" pada login, Beranda, dan pesan galat).
- `initials` dipindah ke `lib/names.ts`.

## [0.1.1] - 2026-12-15

### Added
- S2.1: `visible_meeting_ids(user)` sebagai satu-satunya aturan akses rapat (admin semua, anggota hanya rapat tempat ia peserta) dan `services/meetings.py` (`create_meeting`, `get_meeting_for`, `list_meetings`). Rapat yang tak ada dan yang tak terlihat dijawab 404 dengan isi yang sama.
- S2.1: `POST /api/meetings` (pembuat selalu peserta, peserta ganda dibuang, peserta tak dikenal atau nonaktif ditolak 422, waktu wajib berzona), `GET /api/meetings?from&to&q&limit` (tanggal dibaca di `Asia/Jakarta`, `to` inklusif, pencarian judul tak peka huruf dan `%`/`_` literal, terbaru dulu), `GET /api/meetings/{id}`. Daftar peserta hanya berisi id dan nama.
- S2.1: galat domain `InvalidInput` (422).

## [0.1.0] - 2026-12-15

Slice S0 (Kerangka berjalan) selesai. Demo terbukti: `docker compose up -d --build` menyalakan `db`, `api`, `web`; login dari browser dengan akun admin membuka Beranda berlayout sidebar; sandi salah menampilkan pesan dan mempertahankan email.

### Added
- S0.6: `docker-compose.yml` untuk `db`, `api` (migrasi otomatis saat start), dan `web` (build standalone), berikut Dockerfile ringkas. `SECRET_KEY` wajib di `.env`; Compose berhenti dengan pesan jelas bila kosong. Port web `WEB_PORT` (default 3000); `api` tidak dipublikasikan, diakses lewat rewrite web.
- S0.6: `scripts/check_version.py` memeriksa versi `backend/pyproject.toml`, `frontend/package.json`, dan entri teratas CHANGELOG sama (`py scripts/check_version.py`), diuji di `backend/tests/test_check_version.py`.

## [0.0.5] - 2026-12-15

### Added
- S0.5: primitif UI `Button` (primary, ghost, danger, aura; sm/md/lg; loading), `Tag`, `Avatar`, `Citation`, `Input`, `Seg` (radiogroup dengan panah), `Panel`, `Row`, dan `speakerKeyFor`/`speakerColor` (warna pembicara stabil dari token `--speaker-*`). Seluruh set ikon `Icon` diuji (stroke 1,75, dekoratif).
- S0.5: tes disiplin token: CSS aplikasi tidak boleh memuat warna hex atau `rgb()`/`rgba()` mentah, dan gradasi aura hanya boleh ada pada `.aura` (Button) dan Comi.

### Changed
- Sidebar (tombol Rekam) dan halaman login memakai primitif `Button` dan `Input`; gaya duplikat dihapus. Tampilan tidak berubah (dicek di browser).
- Token baru turunan `--field-bg-focus`. Tombol memakai token tipografi `label` (14px) dan `row-title` (16px untuk `lg`) dari DESIGN.md; mockup memakai 15px/16px, selisih kecil dicatat untuk S10.3.

## [0.0.4] - 2026-12-15

### Added
- S0.4: kerangka web `frontend/` (Next.js 16 App Router, React 19, TypeScript 5.9, Vitest 5). `tokens.css` dihasilkan dari frontmatter `DESIGN.md` oleh `npm run tokens`; tes menjaga isinya sama dengan DESIGN.md. Font Inter Tight dan Instrument Serif dihosting sendiri di `public/fonts` (berikut lisensi OFL); tanpa CDN.
- S0.4: klien `apiFetch` (cookie sesi, `X-CSRF-Token` otomatis termasuk saat halaman dimuat ulang, galat berbahasa Indonesia, 401 menyimpan `returnTo` lalu ke `/login`), halaman login (tahan open redirect pada `returnTo`), `AppShell` penjaga sesi, `Sidebar` sesuai mockup, dan kerangka Beranda.
- S0.4: `/api/*` diteruskan ke backend lewat rewrite Next (`API_ORIGIN`, default `http://localhost:8000`).

### Changed
- Sidebar: Rekam rapat, Tanya Comi, Suara saya, dan Pengaturan tampil nonaktif (`aria-disabled`) sampai halamannya ada, supaya tidak ada tautan ke 404. Pengaturan hanya untuk admin. "Rapat" menuju bagian `#rapat` di Beranda (belum ada rute daftar terpisah).
- Titik merek di sidebar dan login berwarna pink datar, bukan gradasi seperti di mockup, agar gradasi aura hanya tersisa di tombol Rekam dan Comi (DESIGN.md: One Gradient Rule). Catat sebagai selisih sengaja di S10.3.
- Warna `::selection` memakai gading (`--ink-bright`), bukan `#fff` seperti di mockup (Warm Ink Rule).
- TypeScript dipin ke 5.9 (TypeScript 7 baru dan belum terbukti kompatibel dengan Next/Vitest).

## [0.0.3] - 2026-12-15

### Added
- S0.3: autentikasi lokal. `POST /api/auth/login|logout`, `GET /api/me`, `GET /api/users` (direktori tanpa email/hash), `GET|POST /api/admin/users`, `PATCH /api/admin/users/{id}`, dan `python -m metups.cli create-admin`.
- S0.3: kata sandi argon2id; cookie `metups_session` HttpOnly, SameSite=Lax, `Secure` lewat `COOKIE_SECURE`; basis data hanya menyimpan hash token sesi; header `X-CSRF-Token` wajib pada metode yang mengubah data; login dibatasi 5 gagal per email+IP per 5 menit (429); respons email tak dikenal dan sandi salah identik.
- S0.3: admin tidak bisa menurunkan atau menonaktifkan admin aktif terakhir; menonaktifkan anggota atau mengganti sandinya mencabut semua sesinya.
- S0.3: galat domain `Unauthenticated` (401) dan `TooManyRequests` (429); pengaturan `SESSION_DAYS` (7) dan `COOKIE_SECURE`.

### Changed
- Pemeriksaan CSRF dilakukan di dependensi `current_user` (semua aksi terautentikasi melewatinya), bukan middleware global, agar tes `/api/health` tetap tanpa basis data. Tes CSRF dari plan memakai `/api/auth/logout` karena `/api/chat/sessions` baru ada di S8.
- Direktori anggota ada di `api/routers/users.py` (bukan `auth.py`) dan logika anggota di `services/users.py`.

## [0.0.2] - 2026-12-15

### Added
- S0.2: 13 model data SQLAlchemy 2 dan migrasi Alembic `0001_initial` (ekstensi `vector`, indeks HNSW kosinus pada `segments.embedding`, CHECK untuk `status`/`state`/`role`, cascade hapus rapat). `voice_profiles.embedding` bertipe `float[]`, `segments.embedding` bertipe `vector(1024)`.
- S0.2: fixture tes `engine` (membangun skema dari migrasi tiap sesi tes pada basis data `*_test`, menolak basis data lain), `user`, `meeting`; tes `test_migration_matches_models` mendeteksi model dan migrasi yang tidak sinkron. Basis data `metups_test` dibuat otomatis oleh `docker/initdb/`.

### Changed
- Spec bagian 4: nama tabel `sessions` menjadi `auth_sessions` dan `settings` menjadi `app_settings`, mengikuti Plan 1 Task 3 dan nama kelas model.
- Fixture `db` tidak lagi dilewati bila basis data tak terjangkau; tes gagal dengan pesan jelas agar "lulus" tidak semu.

## [0.0.1] - 2026-12-15

### Added
- S0.1: kerangka backend `backend/` (FastAPI, `Settings` dengan `SECRET_KEY` wajib ≥32 karakter, `/api/health`, pemetaan galat domain ke 404/400/403/409), `docker-compose.yml` dengan layanan `db` (pgvector), `.env.example`, dan fixture tes `client` serta `db` (dilewati bila `TEST_DATABASE_URL` tidak diset).
- S0.1: repositori git (branch kerja `dev`), `.gitignore` yang mengecualikan `temp/` dan `.env`, `.gitattributes` (LF) agar skrip aman di kontainer Linux.

## [0.0.0] - 2026-12-15

### Added
- Dokumen perencanaan: `PRD.md`, `PRODUCT.md`, `DESIGN.md` (disesuaikan dari template Suno untuk Metups), spec teknis, dan dua plan implementasi.
- Mockup HTML tujuh layar di `docs/design/mockups/`, termasuk persona Comi (makhluk lubang hitam kosmik) dengan lima status.
- `TODO.md` (eksekusi native, vertical slicing S0-S11) dan `CHANGELOG.md` ini.

### Changed
- Template `DESIGN.md` Suno dicadangkan di `docs/design/DESIGN.suno-template.md` dan diganti sistem desain Metups.
