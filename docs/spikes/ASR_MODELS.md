# Model ASR: akurasi, kebutuhan perangkat, dan rekomendasi (bahan S17)

Dikumpulkan 2026-12-17 untuk fitur "rekomendasi model transkripsi menurut perangkat". Angka yang tidak diterbitkan sumbernya ditandai **perkiraan**; jangan dibaca sebagai hasil ukur.

## Akurasi (WER, persen; makin kecil makin baik)

Sumber: makalah Whisper (arXiv 2212.04356), Tabel 13 (FLEURS, semua bahasa) dan Tabel 8 (bahasa Inggris, dekode serakah). Tabel 8 memuat AMI-SDM1, yaitu rapat berbicara jauh dari mikrofon, yang paling mirip pemakaian Metups.

| Model | Parameter | FLEURS Indonesia | FLEURS Inggris | LibriSpeech bersih / ruwet | AMI-SDM1 (rapat, Inggris) |
|---|---|---|---|---|---|
| tiny | 39 jt | 51,7 | 12,4 | 6,7 / 15,0 | 57,3 |
| base | 74 jt | 33,1 | 8,9 | 4,9 / 11,0 | 50,0 |
| small | 244 jt | 16,3 | 6,1 | 3,3 / 7,2 | 43,5 |
| medium | 769 jt | 10,2 | 4,4 | 2,7 / 5,6 | 43,0 |
| large (v1) | 1550 jt | 8,5 | 4,5 | 2,8 / 5,7 | 37,1 |
| large-v2 | 1550 jt | 7,1 | 4,2 | 2,5 / 4,9 | 39,9 |
| large-v3 | 1550 jt | **perkiraan** 5,7 sampai 6,4 | tak ada angka | tak ada angka | tak ada angka |
| large-v3-turbo | 809 jt | **perkiraan** sekitar 7,1 | tak ada angka | tak ada angka | tak ada angka |

Dasar perkiraan: OpenAI menyatakan large-v3 menurunkan galat 10 sampai 20 persen dibanding large-v2 (diskusi 1762 dan kartu model HF), dan turbo "performs similarly to large-v2" (diskusi 2363). Angka per bahasa untuk large-v3 dan turbo hanya ada di gambar (`language-breakdown.svg`), tidak di teks. Skor English-centric HF Open ASR Leaderboard: large-v3 7,44 dan turbo 7,83 (rata-rata WER). Urutan akurasi yang bisa dipertanggungjawabkan: tiny < base < small < medium < large < large-v2 ≈ turbo < large-v3. Pengukuran pada rekaman nyata (S1.3) menggantikan perkiraan ini.

Model `*.en`, `distil-*`: hanya Inggris, tak cocok untuk rapat berbahasa Indonesia.

## Kebutuhan memori

Dua pengukuran terbit di README faster-whisper (13 menit audio): large-v2 di GPU (RTX 3070 Ti) memakai 4525 MB (fp16) dan 2926 MB (int8); small di CPU memakai 2257 MB (fp32) dan 1477 MB (int8). Keduanya cocok dengan rumus kasar **memori ≈ parameter x byte per bobot + beban tetap**, dengan beban tetap ±1,4 GB di GPU dan ±1,2 GB di CPU (large-v2 fp16: 3,1 + 1,4 = 4,5 GB; int8: 1,55 + 1,4 = 2,95 GB; small fp32: 0,98 + 1,2 = 2,18 GB; int8: 0,24 + 1,2 = 1,44 GB). Rumus ini perkiraan untuk model lain; pengukuran sendiri: large-v3-turbo int8 di RTX 3050 (4 GB) berjalan, tetapi bersama pyannote hampir penuh (3944 dari 4096 MiB).

Kecepatan: README OpenAI memberi "kecepatan relatif" pada A100 (tiny 10x, base 7x, small 4x, medium 2x, large 1x, turbo 8x), tetapi di CPU turbo tak secepat itu karena encodernya sebesar large. Di CPU tak ada tabel resmi; pengukuran sendiri: Whisper `small` int8 di Docker (12 utas) mentranskripsi 117 detik audio dalam ±29 detik.

## Apa yang dilihat Docker

Diperiksa 2026-12-17 pada Docker Desktop (WSL2): tanpa `--gpus`, kontainer melihat 12 CPU, RAM mesin virtual Docker (8 GB dari 15,6 GB; `memory.max` tak dibatasi, jadi angkanya RAM mesin virtual), dan **tak ada GPU** (`ctranslate2.get_cuda_device_count()` = 0, tak ada `nvidia-smi`). **Dengan `--gpus all`, kontainer melihat RTX 3050 4 GB** (`nvidia-smi` di dalamnya menjawab); koreksi atas dugaan awal bahwa GPU laptop ini tak bisa diserahkan. Image bawaan (`python:3.12-slim`) tak membawa cuBLAS dan cuDNN 9; extra `gpu` menambahkannya (image ±1,2 GB lebih besar), dan dengan image itu Whisper `small` float16 berjalan di CUDA dari dalam kontainer (diuji; kecepatan belum diukur). Karena batas Docker berbeda dari mesin, deteksi dilakukan dua kali: skrip `scripts/setup-asr.py` di host (menghitung batas mesin virtual Docker dan menguji `--gpus all`) dan worker di dalam kontainer (apa yang benar-benar terlihat, ditampilkan di Pengaturan, Transkripsi).

## Rencana S17 (menunggu jawaban pemilik)

1. `hardware.detect()` di worker: CPU, RAM bebas dan total (sadar cgroup), GPU dan VRAM (CTranslate2 dan `nvidia-smi` bila ada), jenis komputasi yang didukung; hasilnya ditulis ke basis data saat worker mulai dan berkala.
2. Katalog model dengan WER dan sumbernya, rumus memori di atas, `recommend(hardware)`: model paling akurat yang muat (dengan ruang sisa), model lain ditandai "muat" atau "tidak muat" beserta alasannya.
3. Admin memilih manual (pilihan disimpan di basis data, mengalahkan `ASR_MODEL` env); tab Pengaturan, "Transkripsi" menampilkan perangkat, tabel model, WER, kebutuhan memori, dan lencana "Direkomendasikan".
4. Worker memuat ulang model saat pilihan berubah; unduhan model punya tombol dan status.
5. Perintah CLI `python -m metups.cli recommend-asr` untuk saat pemasangan, dan pemberitahuan bagi admin selama model belum dipilih.
