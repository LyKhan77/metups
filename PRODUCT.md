# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Dipilih pemilik produk: Python FastAPI (API + worker), Next.js (frontend), Postgres + pgvector, semua lewat Docker Compose. Rincian ada di `PRD.md` dan `docs/superpowers/specs/2026-12-15-metups-technical-spec.md`.

## Users

Tim kecil, 2-20 orang, satu organisasi, dengan peran `admin` dan `member`. Mereka menghadiri rapat (tatap muka atau online) dan perlu mengingat keputusan serta tugas dari rapat itu. Rapat berbahasa Indonesia bercampur istilah Inggris.

## Product Purpose

Metups adalah aplikasi self-hosted untuk merekam rapat dan mengubahnya menjadi rekap terstruktur yang akurat, lengkap dengan identitas pembicara. AI Assistant (persona beranimasi) menjawab pertanyaan tentang isi rapat, misalnya "apa yang dilakukan di rapat hari Senin tanggal X". Keberhasilan: tim percaya rekap karena tiap poin bisa dilacak ke ucapan aslinya, dan data rapat tidak keluar dari kendali tim.

## Positioning

Self-hosted. Audio dan voice print tetap di server sendiri (ASR lokal); hanya teks yang dikirim ke LLM yang dikonfigurasi admin, bisa berupa server LAN. Setiap poin rekap punya kutipan ke potongan transkrip. Pembicara dikenali dengan nama lewat voice enrollment berpersetujuan. Assistant hanya menjawab dari rapat yang boleh dilihat penggunanya.

## Operating Context

Rapat direkam lewat upload file atau rekaman langsung di browser (v1). Pemrosesan berjalan di background setelah rekaman selesai. Pengujian awal di laptop RTX 3050 4 GB; produksi di server GPU. Endpoint LLM default: Strata Qwen3.8-Flash-Next (OpenAI-compatible, konteks 131K, 5 slot paralel).

## Capabilities and Constraints

- v1: upload, rekam di browser, transkripsi, pemisahan dan pengenalan pembicara, rekap berformat tetap (ringkasan, topik, keputusan, action item, pertanyaan terbuka), pustaka rapat, assistant chat teks streaming, voice enrollment, admin.
- Ditunda: tangkap audio tab online (v1.5), bot Zoom/Meet/Teams (v2), live transcript, TTS dan input suara, SSO, template per jenis rapat.
- Akses: hanya peserta rapat dan admin. Login lokal email + password. Retensi audio diatur admin.
- Voice print adalah data biometrik: wajib persetujuan eksplisit dan bisa dihapus.
- Nama assistant: Comi (diputuskan pemilik). Rupa final karakter masih usulan di mockup.

## Brand Commitments

Nama produk: Metups. Persona assistant: Comi, makhluk lubang hitam kosmik yang memampat menjadi orb saat berpikir dan menjawab (diputuskan pemilik). Bahasa antarmuka: Indonesia. `DESIGN.md` di root adalah template sistem desain (listening room gelap, pil gading, aura grainy) yang pemilik minta disesuaikan untuk tema Metups.

## Evidence on Hand

Belum ada rekaman rapat nyata, belum ada logo atau ilustrasi karakter final. Semua data di mockup adalah data contoh sintetis dan harus berlabel demikian. Dokumen endpoint LLM ada di `temp/` dan memuat API key: jangan disalin ke repositori atau dokumen desain.

## Product Principles

1. Setiap klaim AI bisa dilacak: poin rekap dan jawaban assistant selalu menunjuk ke sumbernya.
2. Identitas pembicara harus bisa dikoreksi; salah label tanpa jalan perbaikan adalah kegagalan.
3. Privasi terlihat, bukan hanya dijanjikan: antarmuka menunjukkan ke mana data pergi.
4. Assistant jujur soal ketiadaan data; lebih baik "tidak ada rapat" daripada mengarang.
5. Alat kerja yang tenang: persona memberi karakter pada momen tertentu, bukan di setiap layar.

## Accessibility & Inclusion

Standar belum ditetapkan pemilik. Usulan: WCAG AA, fokus keyboard terlihat, `prefers-reduced-motion` dihormati (terutama animasi persona).
