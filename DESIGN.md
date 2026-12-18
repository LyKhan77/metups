---
name: Metups
description: Ruang dengar gelap untuk rapat tim, dengan Comi, makhluk lubang hitam kosmik, sebagai satu-satunya sumber cahaya berwarna selain suara manusia.
colors:
  frame-black: "#000000"
  canvas: "#101012"
  surface: "#18181b"
  surface-raised: "#202024"
  ink: "#ebe6da"
  ink-bright: "#f7f2e7"
  ink-soft: "#bdb8ac"
  ink-muted: "#8f8b80"
  primary: "#efe9dc"
  on-primary: "#101012"
  aura-pink: "#ff4f8b"
  aura-orange: "#ff9a3d"
  aura-gold: "#f5b942"
  aura-magenta: "#c13bd6"
  signal-green: "#5fd49a"
  signal-amber: "#f5b942"
  signal-red: "#ff7a6b"
  speaker-gold: "#f2b95c"
  speaker-coral: "#f0806f"
  speaker-teal: "#62cdb9"
  speaker-lilac: "#aa9df4"
  speaker-sky: "#6fb6f0"
  speaker-unknown: "#8f8b80"
  hairline: "rgba(255,255,255,0.12)"
  hairline-soft: "rgba(255,255,255,0.08)"
  hairline-strong: "rgba(255,255,255,0.2)"
typography:
  display:
    fontFamily: "'Instrument Serif', 'Times New Roman', serif"
    fontSize: "3.5rem"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.02em"
  page-title:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 500
    lineHeight: "36px"
    letterSpacing: "-0.013em"
  section-title:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: "28px"
  row-title:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: "24px"
  body-long:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: "26px"
  body:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: "22px"
  label:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: "20px"
  caption:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "16px"
  timer:
    fontFamily: "'Inter Tight', system-ui, sans-serif"
    fontSize: "4rem"
    fontWeight: 400
    lineHeight: "64px"
    letterSpacing: "-0.025em"
rounded:
  tag: "6px"
  input: "12px"
  row: "12px"
  media: "20px"
  panel: "24px"
  pill: "9999px"
spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  page-x: "44px"
  section: "56px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 18px"
  button-primary-lg:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.pill}"
    height: "48px"
    padding: "0 26px"
  button-aura:
    backgroundColor: "{colors.aura-pink}"
    textColor: "#1a0b08"
    rounded: "{rounded.pill}"
    height: "48px"
    padding: "0 26px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-bright}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 18px"
  button-danger-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.signal-red}"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 18px"
  tag:
    backgroundColor: "rgba(255,255,255,0.07)"
    textColor: "{colors.ink-soft}"
    typography: "{typography.caption}"
    rounded: "{rounded.tag}"
    height: "20px"
    padding: "0 8px"
  tag-success:
    backgroundColor: "rgba(95,212,154,0.15)"
    textColor: "{colors.signal-green}"
    rounded: "{rounded.tag}"
    height: "20px"
  tag-warning:
    backgroundColor: "rgba(245,185,66,0.15)"
    textColor: "{colors.signal-amber}"
    rounded: "{rounded.tag}"
    height: "20px"
  input:
    backgroundColor: "rgba(255,255,255,0.04)"
    textColor: "{colors.ink-bright}"
    typography: "{typography.body}"
    rounded: "{rounded.input}"
    height: "44px"
    padding: "0 14px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "24px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 14px"
  nav-item-active:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.pill}"
    height: "44px"
  citation:
    backgroundColor: "rgba(255,255,255,0.04)"
    textColor: "{colors.ink-soft}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    height: "22px"
    padding: "0 8px"
  prompt-box:
    backgroundColor: "rgba(34,34,38,0.94)"
    textColor: "{colors.ink-bright}"
    rounded: "{rounded.media}"
    padding: "14px 14px 12px 20px"
---

# Design System: Metups

## Overview

**Creative North Star: "Ruang Dengar di Tepi Cakrawala"**

Metups adalah ruangan gelap tempat orang mendengarkan kembali rapat mereka. Kanvas hampir hitam, teks gading hangat, dan hampir tidak ada warna kecuali dua sumber cahaya: **suara manusia** (tiap pembicara punya warna sendiri di avatar, kutipan, dan garis audio) dan **Comi**, makhluk lubang hitam kosmik yang menjadi wajah AI Assistant. Cakram akresi pink-oranye milik Comi adalah satu-satunya gradasi berwarna di seluruh produk selain tombol Rekam. Karena langka, ia terbaca sebagai "di sinilah AI berada".

Sistem ini diwarisi dari template `DESIGN.md` Suno (listening room: kanvas gelap, pil gading, aura grainy, bingkai hitam dengan panel membulat) lalu disesuaikan menjadi alat kerja. Serif hanya muncul pada sapaan dan judul besar; semua label, tabel, dan data memakai satu sans. Daftar berbaris menggantikan grid kartu. Warna sampul lagu diganti warna pembicara.

Kepadatan sedang: panel membulat besar dengan jeda lega di luar, tetapi baris dan tabel rapat di dalam (8-24px). Gerak dipakai hanya untuk menyatakan status (merekam, memproses, Comi berpikir), bukan hiasan.

**Key Characteristics:**
- Kanvas hampir hitam (#101012) di bingkai hitam (#000000), panel membulat 24px
- Teks gading hangat, tidak pernah putih murni
- Satu aksi utama per area: pil gading
- Aura pink-oranye hanya untuk Rekam dan Comi
- Warna pembicara membawa identitas manusia ke seluruh layar
- Serif tipis besar untuk sapaan, satu sans untuk semua fungsi
- Daftar berbaris dan panel datar, tanpa bayangan kartu

## Colors

Palet nyaris monokrom hangat dengan dua jenis warna tersaturasi: aura (milik AI dan Rekam) dan warna pembicara (milik manusia). Status (hijau, kuning, merah) hanya muncul sebagai tag kecil.

### Primary
- **Gading** (#efe9dc): isi pil aksi utama dan item navigasi aktif. Teks di atasnya Malam Layar (#101012).

### Secondary (aura, milik Comi dan Rekam)
- **Aura Merah Muda** (#ff4f8b): ujung kiri gradasi tombol Rekam, bagian cakram Comi.
- **Aura Oranye** (#ff9a3d): ujung kanan gradasi tombol Rekam, bagian terang cakram.
- **Aura Emas** (#f5b942): kilau dan partikel di sekitar Comi.
- **Aura Magenta** (#c13bd6): tepi redup cakram dan halo.

### Tertiary (warna pembicara, hanya untuk identitas orang)
- **Emas Suara** (#f2b95c), **Koral Suara** (#f0806f), **Teal Suara** (#62cdb9), **Lilac Suara** (#aa9df4), **Langit Suara** (#6fb6f0): avatar, titik kutipan, dan segmen garis audio satu orang. Pembicara yang belum dikenali memakai **Abu Tanpa Nama** (#8f8b80) dengan garis putus-putus.

### Neutral
- **Bingkai Hitam** (#000000): latar luar di antara panel.
- **Malam Layar** (#101012): kanvas halaman dan sidebar.
- **Grafit Panel** (#18181b): panel dan area kartu tunggal.
- **Grafit Terangkat** (#202024): hover panel dan pemutar audio.
- **Tinta Gading** (#ebe6da): teks utama. **Gading Terang** (#f7f2e7): judul dan label penting. **Perak** (#bdb8ac): teks pendukung. **Abu Hangat** (#8f8b80): metadata dan item tidak aktif.
- **Garis Rambut** (rgba(255,255,255,0.12) / 0.08 lembut / 0.2 kuat): semua kontur, selalu putih transparan, tidak pernah abu solid.

### Status
- **Hijau Siap** (#5fd49a), **Kuning Perlu Dicek** (#f5b942), **Merah Bahaya/Merekam** (#ff7a6b): hanya sebagai teks tag di atas wash 15% dari warnanya sendiri.

### Named Rules
**The Two Lights Rule.** Warna tersaturasi hanya datang dari dua sumber: manusia (warna pembicara) dan Comi (aura). Jika sebuah elemen bukan keduanya, ia gading atau abu.

**The One Gradient Rule.** Gradasi pink-oranye hanya untuk tombol Rekam dan Comi. Tidak untuk banner, tag, atau latar kartu.

**The Warm Ink Rule.** Teks tidak pernah #ffffff. Gading hangat menjaga ruangan tetap hangat.

## Typography

**Display Font:** Instrument Serif (dengan Times New Roman, serif). Pengganti gratis Editorial New Light.
**Body Font:** Inter Tight (dengan system-ui, sans-serif). Pengganti gratis Neue Montreal. Dihosting sendiri, tidak dimuat dari CDN pada produk.

**Character:** Serif tipis yang besar dan rapat memberi nada emosional pada sapaan. Sans yang netral dan padat mengerjakan semua hal fungsional. Lompatan ukuran langsung dari 56px ke 12-18px.

### Hierarchy
- **Display** (400, 3.5rem/56px, 1.02): sapaan Beranda ("Halo, Rani.") dan nama Comi di judul. Tidak pernah di bawah 24px, tidak pernah tebal.
- **Page Title** (500, 1.875rem/30px, 36px): judul halaman dan judul rapat.
- **Section Title** (500, 1.125rem/18px, 28px): judul bagian ("Rapat terbaru", "Keputusan").
- **Row Title** (500, 1rem/16px, 24px): judul baris daftar, nama rapat.
- **Body Long** (400, 1rem/16px, 26px, maksimum 66ch): rekap dan jawaban Comi.
- **Body** (400, 0.9375rem/15px, 22px): transkrip, formulir, tabel.
- **Label** (500, 0.875rem/14px, 20px): tombol, navigasi, label field.
- **Caption** (500, 0.75rem/12px, 16px): tag, kutipan, stempel waktu.
- **Timer** (400, 4rem/64px, tabular-nums): durasi rekaman.

### Named Rules
**The Serif Ceiling Rule.** Serif hanya untuk sapaan dan nama Comi, minimal 24px. Tidak di tombol, tabel, label, atau data.

**The Tabular Time Rule.** Semua stempel waktu, durasi, dan angka yang berubah memakai `font-variant-numeric: tabular-nums`.

## Layout

Bingkai hitam setebal 8px menahan dua panel membulat: sidebar 248px dan area utama. Area utama memakai kontainer maksimum 1240px dengan padding samping 44px dan 120px ruang di bawah. Halaman ritme dua kolom: kolom isi lebar dan kolom pendamping sempit (340-380px) untuk tugas, peserta, atau transkrip. Di bawah 1100px sidebar menyempit menjadi ikon 76px dan kolom pendamping jatuh di bawah kolom isi.

Ritme spasi 8px: panel 24px, baris 16px vertikal, grup rapat 8-12px, antarbagian 44-56px. Ruang di atas judul selalu lebih besar daripada di bawahnya. Daftar memakai baris dengan garis rambut, bukan kartu yang diulang. Pada Detail rapat, rekap (kiri) dan transkrip (kanan) berdampingan dan tertaut lewat kutipan; pemutar audio menempel di bawah.

## Elevation & Depth

Datar. Kedalaman datang dari lapisan nada (kanvas → grafit panel → grafit terangkat), garis rambut putih transparan, dan cahaya. Tidak ada bayangan kartu. Cahaya muncul sebagai aura Comi (blur 13px dengan butiran) dan semburat emas-merah muda tipis di sisi kotak tanya. Blur latar (`backdrop-filter`) hanya untuk elemen yang menempel di atas isi yang bergulir, yaitu pemutar audio dan komposer.

### Named Rules
**The Flat Panel Rule.** Panel dan baris datar saat diam. Hover menaikkan satu lapis nada, bukan bayangan.

## Shapes

Setiap aksi, tautan navigasi, dan tag berbentuk pil penuh (9999px), kecuali tag status yang 6px agar terbaca sebagai label. Panel 24px, kotak tanya 20px, kolom isian 12px. Lingkaran penuh untuk avatar dan penanda. Garis rambut 1px putih transparan, tidak pernah solid.

## Components

### Buttons
- **Shape:** pil penuh (9999px), tinggi 40px (kecil 32px, besar 48px).
- **Primary:** gading (#efe9dc) dengan teks #101012. Satu per area.
- **Aura (Rekam):** gradasi 100° dari #ff4f8b ke #ff9a3d, teks gelap, tebal 600. Satu-satunya tombol berwarna.
- **Ghost:** transparan dengan garis rambut lembut; hover menambah wash 3.5% putih.
- **Danger Ghost:** garis dan teks Merah, hover wash merah 15%. Hanya untuk penghapusan.
- **Disabled:** opasitas 40%, tanpa hover.

### Tags (tag status)
- 20px tinggi, radius 6px, wash 15% dari warna status dengan teks tersaturasi. Satu kata atau frasa pendek.

### Citation (kutipan)
- Pil 22px dengan titik warna pembicara dan stempel waktu. Klik melompat ke segmen transkrip dan memindahkan kepala audio. Ini komponen identitas produk: setiap klaim AI memilikinya.

### Speaker Avatar
- Lingkaran 28px (40px besar), isi 20% warna pembicara, garis 1.5px warna penuh, inisial tebal. Tidak dikenal: garis putus-putus dan tanda tanya.

### Panels / Rows
- Panel: Grafit Panel, radius 24px, padding 24px, tanpa bayangan; maksimal satu tingkat (tidak ada panel di dalam panel).
- Baris daftar: garis rambut di atas, padding 16px 8px, hover wash dan radius 12px, panah kecil bergeser 3px ke kanan.

### Inputs / Fields
- Latar putih 4%, garis rambut, radius 12px, tinggi 44px. Hover menguatkan garis; fokus mengubah garis ke Perak dan latar 6%. Error: garis Merah. Kotak tanya (prompt box): kaca 94% gelap, garis kuat, radius 20px, semburat emas dan merah muda blur 30px di sisi.
- Fokus keyboard di mana pun: outline 2px Gading Terang, offset 2px.

### Navigation
- Sidebar 248px: wordmark, tombol Rekam beraura, item 44px berbentuk pil (aktif: gading dengan teks gelap), bagian bawah memuat Suara saya, Pengaturan, dan chip pengguna.

### Logo
Tanda Metups: cincin gading (lubang hitam Comi sekaligus lingkaran pertemuan) dengan takik kecil tempat satu titik aura-pink duduk, ditulis di samping nama "metups" (Inter Tight 600, huruf kecil, tracking -0.035em). Cincin mengikuti warna teks sekitarnya (gading di latar gelap, `#101012` di latar terang); titik selalu `#ff4f8b`. Diam dan tertutup, tidak menyapu atau terbuka, supaya tidak terbaca sebagai ikon loading. Ruang kosong minimal di sekelilingnya setengah diameter cincin; ukuran terkecil 16px.
- Berkas: `docs/design/logo/metups-mark.svg` (latar gelap), `metups-mark-light.svg` (latar terang), `frontend/src/app/icon.svg` (favicon di atas kanvas gelap), komponen `LogoMark`.
- Gerak pembuka (video promo, muat layar): titik menggambar cincin dalam satu putaran lalu duduk di takiknya dengan satu denyut, kira-kira 2 detik; usulan lain ada di `docs/design/logo/animasi.html`. Dengan `prefers-reduced-motion`, langsung tampil di bingkai akhir.

### Comi (komponen tanda tangan)
Makhluk lubang hitam: tubuh hitam (#000) dengan cincin foton menyala, wajah gading (dua mata pil, senyum, pipi merah muda), cakram akresi pink-oranye miring -10° yang mengalir. Lima status:
- **Siaga:** melayang 4px, berkedip, cakram mengalir lambat.
- **Mendengar:** miring -5°, mata membesar, mulut "o", riak ditarik ke dalam.
- **Berpikir:** badan memampat jadi inti (skala 0.6), wajah lenyap, cakram terbuka (skala 1.1×1.7) dan berputar cepat, partikel jatuh spiral.
- **Menjawab:** inti berdenyut mengikuti aliran teks, jet cahaya atas-bawah, gelombang gravitasi keluar. Akhir jawaban: kembali ke wujud makhluk.
- **Tak ketemu:** mata menyipit, cakram melorot, setetes keringat, aura meredup. Dipakai saat data tidak ada, bukan layar error.
Ukuran pakai: 40, 68, 72, 116, 170px. Dengan `prefers-reduced-motion`, semua animasi berhenti dan status berganti dengan memudar.

## Do's and Don'ts

### Do:
- **Do** biarkan kanvas #101012 dan warna datang dari pembicara dan Comi.
- **Do** beri satu pil gading sebagai aksi utama tiap area.
- **Do** pakai serif tipis hanya untuk sapaan dan nama Comi (≥24px).
- **Do** pasang kutipan pada setiap poin rekap dan setiap klaim Comi, lengkap dengan titik warna pembicara.
- **Do** gambar kontur dengan garis rambut putih transparan.
- **Do** tampilkan status dengan tag 20px (radius 6px, wash 15%), dan beri tahu ke mana data pergi (tag "Jaringan lokal").
- **Do** hormati `prefers-reduced-motion` dan beri teks status untuk pembaca layar pada Comi.

### Don't:
- **Don't** pakai putih murni untuk teks.
- **Don't** pakai gradasi pink-oranye selain di tombol Rekam dan Comi.
- **Don't** menebalkan serif atau memakainya di bawah 24px atau di label dan data.
- **Don't** menambah bayangan kartu atau menumpuk panel di dalam panel.
- **Don't** membuat tombol atau tautan navigasi bersudut tajam.
- **Don't** menaruh gradasi pada teks.
- **Don't** memakai warna pembicara untuk dekorasi atau status. Warna itu berarti satu orang.
- **Don't** menjadikan Comi layar error: ketiadaan data dinyatakan lewat wujud "tak ketemu" dan kalimat jujur.
