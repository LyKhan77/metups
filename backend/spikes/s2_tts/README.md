# Bahan uji suara sintetis (ElevenLabs) untuk S1.3 dan S6.5

Membuat rekaman rapat Indonesia dari teks yang sudah diketahui, lengkap dengan **kebenaran dasar** per giliran (siapa, kapan, apa), supaya WER bahasa (`id` vs otomatis) dan perilaku pencocokan suara bisa diukur tanpa menunggu rapat nyata.

```bash
cd backend/spikes/s2_tts
python generate.py                      # hanya perkiraan biaya; tidak menagih apa pun
python generate.py --list-voices        # suara premade di akunmu (tanpa kredit)
python generate.py --yes --voices id1,id2,id3,id4   # sintesis; urutan suara = urutan pembicara pertama kali muncul
python generate.py --include-long --yes             # + skenario panjang dari templat (±20.000 karakter)
```

Kunci: `ELEVENLABS_API_KEY` di `.env` repo (git-ignored) atau variabel lingkungan; tak pernah dicetak. Akses yang dipakai: Text to Speech, Models (baca), dan Voices (baca; tak perlu bila `--voices` diisi). Hanya suara **premade**, tak pernah klon.

Keluaran (di `temp/rekaman/synthetic/`, di luar git): `<skenario>.wav` (16 kHz mono), `.truth.json`, `.reference.txt`, `enrolment/<pembicara>-<n>.wav` (tiga kalimat pendaftaran per pembicara, sama dengan layar Suara saya), `voices.json`. Klip per giliran di-cache menurut (suara, model, teks), jadi menjalankan ulang tak menagih lagi.

| Skenario | Untuk apa |
|---|---|
| `rapat-tiga-orang` | tiga pembicara terdaftar; angka, tanggal, nama, keputusan, tugas (WER, kutipan rekap, pencocokan suara) |
| `ekor-sunyi` | senyap 15 detik di ujung: regresi 0.10.1 (kalimat karangan Whisper yang melewati ujung audio) |
| `sela-pendek` | sela di bawah satu detik ("iya", "oke"): menyulitkan pemisahan pembicara |
| `tamu-asing` | satu pembicara yang tak pernah didaftarkan: ukur kecocokan palsu |
| `panjang` (opsional) | rapat panjang dari templat: beban memori GPU |

## Batas yang harus dibaca bersama hasilnya

- TTS bersih tanpa derau ruangan, dan suara yang sama dipakai untuk pendaftaran dan rapat, jadi skor kecocokan **terlalu tinggi** dibanding rapat nyata. `truth.json` bertanda `"synthetic": true`. Jangan menyetel ulang ambang 0,55 / margin 0,05 dari data ini saja; S1.3 dan S6.5 tetap terbuka sampai ada rekaman nyata.
- Suara premade berpenutur asli bahasa Inggris membaca teks Indonesia dengan aksen; itu memengaruhi WER dan bisa tak sama dengan penutur Indonesia.
- Whisper menulis angka dengan numeral ("3,1") sedangkan teks rujukan memakai kata ("tiga koma satu"); normalkan dulu sebelum membandingkan WER, atau baca selisih `id` vs otomatis saja.
- Bentuk jawaban `GET /v1/voices` terbukti terbaca pada kunci yang dipakai; dokumentasinya sendiri belum dicocokkan, karena itu ada `--voices`.

Kodenya: `tts_core.py` (garis waktu, penggabungan WAV, kebenaran dasar, perkiraan biaya; murni), `generate.py` (klien HTTP tipis dan CLI), `scenarios.json`. Tes: `backend/tests/test_spike_tts.py` (20, tanpa jaringan).
