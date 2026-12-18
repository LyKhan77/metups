# Hasil Spike Keputusan Teknis

Dokumen ini diisi tiap spike selesai dan dibaca oleh tugas yang bergantung padanya (lihat `docs/superpowers/plans/2026-12-15-metups-plan-1-backend.md`, Task 2). Status: **terbukti**, **sebagian**, atau **belum diukur**. Putusan sementara ditandai jelas dan diganti begitu ada bukti.

## S1: Tool-calling dan JSON mode pada endpoint LLM

**Status: terukur 2026-12-15** pada `Qwen4-35B-A3B-Uncensored` (llama.cpp, DGX) lewat alamat publik `https://llm.example.com/v1`. Alamat LAN `http://192.168.1.20:8080/v1` tak terjangkau dari mesin pengembang (hanya dari jaringan kantor), jadi hasil di bawah diukur lewat Cloudflare Tunnel.

```
TOOL_CALLING:   PASS (list_meetings({'date': '14-12-2026'}) 2,1 s)
JSON_MODE:      PASS (7,4 s; kunci=['keputusan', 'ringkasan'])
TOOL_ROUNDTRIP: PASS (1,9 s; model menyusun jawaban dari hasil alat)
JSON_SCHEMA:    PASS (7,4 s)
```

Menjalankan ulang (kunci dibaca dari env, jangan ditulis ke berkas atau dicetak):

```bash
cd backend
LLM_BASE_URL=https://llm.example.com/v1 LLM_MODEL=Qwen4-35B-A3B-Uncensored LLM_API_KEY=<kunci> uv run python spikes/s1_llm_tools.py
```

**Putusan final:** `COMI_MODE=tools` (bawaan) dipakai. Jalur `fallback` tetap tersedia untuk model tanpa tool-calling tetapi tidak dibutuhkan model ini.

**Diverifikasi pada aplikasi sendiri dengan model ini (bukan hanya spike):**

- Rekap rapat 8 ucapan (sintetis): JSON valid, `dibuang: 0`, setiap poin bersumber pada segmen sungguhan, "tenggat Jumat" pada rapat Senin 14-12-2026 diurai menjadi 2026-12-18, PIC dibiarkan kosong karena pembicara belum bernama.
- Comi, empat pertanyaan lewat `POST /api/chat/sessions/{id}/messages`: "apa yang dilakukan pada meeting hari Senin tanggal 14-12-2026" (rantai `list_meetings` lalu `get_meeting`, kutipan sah, 16 detik); "hari Minggu 13-12-2026" (`notfound` deterministik, 5 detik); "siapa menyiapkan catatan rilis dan kapan tenggatnya" (`list_action_items`, jawaban jujur bahwa pemilik tugas kosong, 7 detik); pertanyaan resep rendang (ditolak sopan tanpa memanggil alat, 2 detik).
- Penalaran model datang di `reasoning_content` terpisah dan tidak tercampur ke jawaban.

**Batas yang teramati:**

- Validasi kutipan memastikan id berasal dari hasil alat giliran itu dan terlihat pengguna, **bukan** bahwa id itu milik rapat yang sedang dibicarakan: model sekali menaruh `[S29]` (rapat lain yang transkripnya sama) di bawah butir rapat 11. Isinya kebetulan sama; pada data nyata ini bisa menyesatkan. Tindak lanjut yang mungkin: hasil alat memuat `meeting_id` per segmen dan prompt menuntut kutipan dari rapat yang sama.
- Belum diuji: rapat panjang (ambang map-reduce 60 ribu token), banyak pengguna bersamaan (server punya 8 slot), `fallback`, dan alamat LAN. Lewat domain publik, Cloudflare memutus bila byte pertama lebih dari ±100 detik (prompt di atas ±170 ribu token).
- Memakai alamat publik berarti teks transkrip meninggalkan jaringan kantor; aplikasi menandainya "Di luar jaringan lokal" dan memberi tahu semua anggota di halaman Rapat baru. Untuk pemakaian kantor, isi alamat LAN agar berlabel "Jaringan lokal".

## S4: HTTPS lokal untuk rekam di browser

**Status: sebagian.** Caddy `tls internal` terbukti menerbitkan sertifikat dengan SAN berupa IP LAN, CA lokal dapat dipercaya (klien menolak tanpa CA, menerima dengan CA), dan `default_sni` wajib agar akses lewat IP di balik NAT Docker berhasil. Rincian dan langkah memercayai CA ada di `backend/spikes/s4_https/README.md`. **Belum dibuktikan:** rekam 5 detik dari perangkat kedua di LAN (butuh perangkat pemilik).

**Putusan sementara untuk S5.2:** layanan `proxy` memakai Caddy dengan `tls internal`, `default_sni` bernilai alamat akses, dan `COOKIE_SECURE=true`. Alamat akses (IP atau nama host) menjadi satu env `SITE_ADDRESS`.

## S2: WER bahasa `id` versus auto-detect

**Status: belum diukur.** Butuh rekaman rapat nyata beserta transkrip rujukan dari pemilik (tugas S1.3 pada rencana kerja pemilik). Sampai ada hasil, default `language=None` (auto-detect) ditinjau ulang di S4.2; keputusan final menunggu tabel WER.

## S3: pyannote pada GPU 4 GB

**Status: belum diukur.** Butuh token Hugging Face dan persetujuan lisensi model pyannote oleh pemilik (tugas S1.4 pada rencana kerja pemilik).

## S5: Ambang kecocokan suara

**Status: belum diukur.** Dijadwalkan di S6.5 setelah rekaman nyata tersedia. Ambang awal 0,55 dengan margin 0,05 belum terbukti.

## S4.2: Whisper nyata (faster-whisper)

**Status: Whisper selesai dan teruji; pyannote menunggu token Hugging Face (S1.4).** Diukur 2026-12-15.

- **GPU (server GPU uji, RTX 5080, CUDA 12.8, GPU 1; lewat VPN):** `large-v3-turbo`, `cuda` + `float16`: model dimuat 1,8 detik, audio 176 detik (sampel bahasa Inggris 17,7 detik diulang 10×) ditranskripsi dalam 3,3 detik, RTF 0,019, 27 segmen, tanpa peringatan jatuh-ke-CPU. `pytest -m gpu tests/test_providers_gpu.py`: 1 passed.
- **CLI pada sampel (17,7 detik, dua suara TTS Windows, bahasa Inggris):**

  ```
  [00:00-00:05] Pembicara 1: Good morning everyone. Today we will review the sprint plan and decide when to release the new
  [00:05-00:11] Pembicara 1: onboarding flow. I think we should move the release by one day, so the support team can
  [00:11-00:16] Pembicara 1: be informed first. Agreed. Please prepare the release notes before Friday.
  ```

  Semua "Pembicara 1": pemisahan pembicara belum ada (satu pembicara sementara).
- **Ujung ke ujung di Compose, mode `real`** (Whisper `small` di CPU, `ASR_LANGUAGE=en`, LLM Qwen4 lewat alamat publik): unggah, konversi, transkrip bertimestamp (5 segmen), satu klaster, rekap valid dengan keputusan ("release digeser satu hari") dan tugas ("menyiapkan release notes sebelum Jumat", tenggat 2026-12-18). 197 detik termasuk unduhan model.
- **Temuan:** `faster-whisper` 1.2.1 tidak membatasi `av`, dan PyAV 19 menolak argumen `metadata_errors` (`TypeError` saat membaca audio). Extra `asr` membatasi `av<17` (16.1 teruji); ada tes penjaga.

**Batas:** sampel hanya bahasa Inggris dari suara sintetis (tak ada suara Indonesia di mesin pengembang), jadi **mutu bahasa Indonesia dan keputusan `language=id` versus auto-detect belum diukur** (S1.3 butuh rekaman rapat nyata dengan transkrip rujukan). Belum diuji: rekaman panjang (memori), Docker GPU, noise dan banyak pembicara.

## S4.2 dan S6.4: pyannote nyata (pemisah pembicara dan pengenal suara)

Diukur 2026-12-16 di PC pengembang (CPU; torch 2.15, pyannote.audio 4.2.0), model `pyannote/speaker-diarization-community-1` dan `pyannote/wespeaker-voxceleb-resnet34-LM` (total ±60 MB).

- **Pemisahan pembicara pada sampel 17,7 detik (dua suara TTS Windows, Inggris):** 5 giliran, 2 pembicara, 12,8 detik di CPU. Whisper `small` + pyannote lewat CLI memberi label yang benar: kalimat pembuka dan "Agreed" oleh Pembicara 1, "I think we should move the release by one day…" oleh Pembicara 2.

  ```
  [00:00-00:02] Pembicara 1: Good morning everyone.
  [00:02-00:07] Pembicara 1: Today we will review the Sprint plan and decide when to release the new onboarding flow.
  [00:07-00:12] Pembicara 2: I think we should move the release by one day, so the support team can be informed first.
  [00:12-00:14] Pembicara 1: Agreed.
  [00:14-00:17] Pembicara 1: Please prepare the release notes before Friday.
  ```

- **Vektor suara:** 256 dimensi. Kosinus antar-giliran pada sampel: pembicara sama 0,56 sampai 0,87 (terendah pada "Agreed", 0,5 detik); pembicara berbeda 0,13 sampai 0,22. Ambang bawaan 0,55 dan margin 0,05 memisahkan kedua suara sintetis ini, **tetapi itu bukan kalibrasi**: dua suara TTS, satu sesi, tanpa derau. Kalibrasi pada rekaman nyata (S6.5) tetap menunggu rekaman dan nama pembicaranya.
- **Galat akses:** token valid tetapi syarat `segmentation-3.0` dan `speaker-diarization-3.1` belum disetujui (model yang memang tidak dipakai); `community-1` dan model suara terbuka. Penyedia memetakan galat akses ke pesan yang menunjuk halaman model dan `HF_TOKEN` tanpa mencetak token.
- **Cacat yang dihindari:** pyannote 4 membaca berkas lewat torchcodec (butuh FFmpeg bersama di Windows); adaptor mengirim audio sebagai kamus `{"waveform", "sample_rate"}` dari WAV 16 kHz hasil tahap convert, sehingga torchcodec tak dipakai. Audio didekode sekali per berkas (bukan per jendela suara).

## S1.4: pyannote di GPU 4 GB (RTX 3050 Laptop)

**Selesai dengan batas.** Diukur 2026-12-16: RTX 3050 Laptop 4096 MiB (790 MiB sudah dipakai desktop), torch 2.14.1+cu130, pyannote.audio 4.2.0, `speaker-diarization-community-1`, ukuran kelompok bawaan (32).

| Langkah | Hasil |
|---|---|
| Audio uji | 706 detik (sampel 17,7 detik diulang 40×), 16 kHz mono |
| Pemisahan pembicara | 56 sampai 74 detik (RTF 0,08 sampai 0,10), 200 giliran, **2 pembicara** (benar: dua suara) |
| Puncak VRAM dialokasikan | **1629 MiB** |
| Puncak VRAM dipesan | **2008 MiB** (2018 MiB setelah 30 jendela embedding) |
| GPU terpakai total (termasuk desktop 790 MiB dan konteks CUDA) | 2838 MiB dari 4096 MiB |
| Embedding suara (wespeaker) | 30 jendela dalam 1,2 detik; tidak menambah puncak alokasi |

**Putusan:** pyannote muat di GPU 4 GB dengan sisa ±1,2 GB, jadi ukuran kelompok tak perlu diturunkan.

**Batas:** (1) audio ini berulang dan hanya dua suara sintetis, jadi jumlah pembicara pada rapat nyata (empat sampai enam orang, tumpang tindih) belum teruji; (2) memori pyannote naik dengan panjang audio hanya lewat daftar giliran, bukan VRAM, tetapi rekaman 3 jam belum dicoba; (3) ~~Whisper bersama pyannote belum diukur~~ **dikoreksi 2026-12-16**: Whisper `large-v3-turbo` ternyata berjalan di GPU PC ini (CTranslate2 melihat 1 perangkat CUDA dan tak ada pustaka yang kurang; dugaan awal "tak bisa" salah). Lihat bagian "Uji web real" di bawah untuk pengukuran bersama pyannote.

**Temuan:** pada GPU ini, satu panggilan embedding (jendela 2,14 sampai 6,46 detik) sesekali mengembalikan NaN (256 dari 256 nilai) lalu benar pada panggilan sama berikutnya: terlihat 2 kali dalam 8 proses yang hasilnya terbaca (enam proses lain terbaca salah oleh skrip ukur saya, jadi tak dihitung); lima proses berikutnya, termasuk pengukuran VRAM ulang, tanpa NaN. Tak bisa direproduksi sesuai permintaan, jadi frekuensinya tak diketahui. Penyebab belum diketahui (torchaudio 2.11 bersanding dengan torch 2.14.1 karena hanya itu yang tersedia di indeks cu130, bisa jadi faktor; CPU tak pernah menghasilkannya). Adaptor kini mengulang sekali dan baru gagal bila tetap NaN, dengan peringatan di log.

## Uji web real di laptop (RTX 3050 4 GB): Whisper turbo + pyannote bersama

Diukur 2026-12-16 lewat jalur web sebenarnya (login, buat rapat, unggah di `localhost:3000`, worker native, LLM Qwen4 lewat alamat publik). Whisper `large-v3-turbo` `int8` dan pyannote sama-sama di GPU laptop (`ASR_DEVICE=auto`; perangkat Whisper dibaca dari objek modelnya: `cuda`, tanpa peringatan jatuh-ke-CPU).

| Berkas | Hasil |
|---|---|
| Rekaman mik nyata, Indonesia, 37 detik (rapat 47) | Bahasa `id` terdeteksi (p 1,00), 5 segmen, 1 pembicara, rekap setia; 38 detik total (±25 detik untuk transkrip, pemisahan, identifikasi; ±10 detik untuk rekap) |
| Sampel TTS diulang 40×, 11,8 menit (rapat 49) | 100 segmen, 2 pembicara, rekap ada; **371 detik total (RTF 0,52)**, termasuk konversi 6 detik dan rekap LLM 27 detik |
| Puncak VRAM GPU (sampel tiap 2 detik) | **3944 MiB dari 4096 MiB** terpakai total, termasuk ±790 MiB desktop; utilisasi sampai 100% |

**Putusan:** Whisper turbo dan pyannote muat bersama di GPU 4 GB **dengan sisa ±150 MiB** pada audio 12 menit: tak ada OOM, tetapi nyaris. Rekaman lebih panjang, lebih banyak pembicara, atau aplikasi lain yang memakai GPU bisa memicu kehabisan memori; penanganan OOM belum ada (job akan gagal dengan pesan galat). Perkiraan: rapat 1 jam ±31 menit di laptop ini; server GPU besar (RTX 5080, Whisper ±53× waktu nyata) jauh lebih cepat.

**Cacat yang ditemukan:** unggah berkas lebih dari 10 MB lewat web gagal dengan 500 (Next memotong isi permintaan yang diteruskan ke API; log: `Request body exceeded 10MB`, `socket hang up`). Rekam langsung tak terpengaruh karena diunggah per potongan. Diperbaiki dengan `experimental.proxyClientMaxBodySize: "500mb"` (setara `MAX_UPLOAD_MB`), dengan tes.

## S1.3 dan S6.5: audio sintetis ElevenLabs (2026-12-17)

**Hasil sintetis; bukan akurasi rapat nyata.** Bahan: empat skenario dari `backend/spikes/s2_tts/` (6.070 karakter, `eleven_multilingual_v2`, suara premade Sarah, Roger, Laura, Charlie), diukur dengan kelas aplikasi sendiri di RTX 3050: `FasterWhisperASR` (`large-v3-turbo`, int8), `PyannoteDiarizer`, `PyannoteEmbedder`, serta `mean_unit` dan `best_match` dengan ambang 0,55 dan margin 0,05. Suara bersih tanpa derau ruangan, penutur asli Inggris membaca teks Indonesia, dan suara yang sama dipakai untuk pendaftaran dan rapat, jadi angkanya terlalu optimistis.

**WER (S1.3):** bahasa `id` dan deteksi otomatis memberi hasil **identik** pada keempat skenario (otomatis mendeteksi Indonesia dengan benar). "Mentah" melebihkan karena Whisper menulis angka sebagai numeral ("3,1", "21") sedangkan rujukan memakai kata; "tanpa angka" membuang kedua sisi.

| Skenario | WER mentah | WER tanpa angka | Catatan |
|---|---|---|---|
| rapat-tiga-orang (2,5 menit) | 10,3% | 5,9% | 27 segmen |
| ekor-sunyi (40 s, 15 s senyap di ujung) | 16,1% | 0,0% | tak ada segmen di ujung senyap; akhir segmen 25,20 s dari 40,48 s |
| sela-pendek (38 s, sela di bawah 1 s) | 16,9% | 14,9% | satu giliran pendek terdengar rusak ("Deda adeda, beks desaul…") |
| tamu-asing (49 s) | 12,8% | 1,1% | |

Senyap TTS yang bersih **tidak** memicu halusinasi ujung audio yang dulu menjatuhkan rapat 52 (itu terjadi pada derau mikrofon), jadi skenario ini bukan penjaga regresi 0.10.1; tes unit `test_segments_past_the_end_of_the_audio_are_clamped_or_dropped` tetap satu-satunya penjaganya.

**Pemisahan pembicara (pyannote community-1):**

| Skenario | Pembicara benar / terdeteksi | Kemurnian waktu | Giliran benar | Giliran < 1 s benar |
|---|---|---|---|---|
| rapat-tiga-orang | 3 / 3 | 0,923 | 25/26 | 0/1 |
| ekor-sunyi | 2 / 2 | 0,897 | 5/5 | |
| sela-pendek | 3 / 3 | 0,780 | 14/17 | 5/8 |
| tamu-asing | 3 / **2** | 0,834 | 9/10 | |

Pada tamu-asing, "tamu" dan "dimas" (dua suara pria) tergabung menjadi satu pembicara. Sela di bawah satu detik adalah titik terlemah.

**Pencocokan suara (S6.5):** kosinus antarprofil terdaftar 0,23 sampai 0,29. Pada tingkat klaster (rata-rata sampai 15 giliran terpanjang, seperti `IdentifyStage`), **semua pembicara terdaftar dikenali dengan benar** di ketiga skenario (skor 0,72 sampai 0,96) dan **"tamu" yang tak pernah didaftarkan tidak dicocokkan dengan siapa pun** (skor tertinggi 0,295). Per giliran (≥ 1 s): pembicara sendiri minimum 0,58 sampai 0,83 dan rata-rata 0,79 sampai 0,87, sedangkan profil orang lain maksimum 0,28 sampai 0,34. Jarak antara 0,34 dan 0,58 memuat ambang 0,55, tetapi hanya dengan sisa 0,03 pada satu giliran pendek terburuk.

**Putusan:** tidak ada yang diubah. Pada data bersih tak ada kecocokan palsu dan tak ada pembicara terdaftar yang terlewat di tingkat klaster; itu hanya membuktikan jalurnya bekerja, bukan bahwa 0,55 / 0,05 tepat untuk rapat nyata. **S1.3 dan S6.5 tetap terbuka** sampai ada rekaman nyata (derau, ruangan, campur kode, pembicara yang mirip) dengan transkrip rujukan.

