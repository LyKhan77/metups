# Catatan implementasi terhadap mockup

Ditinjau 2026-12-15 (v0.6.3), S10.3. Tiap layar ditangkap dari tumpukan mode demo pada 1440×900 dan 390×844, lalu dibandingkan dengan mockup di `docs/design/mockups/`. Mockup hanya punya tata letak desktop, jadi ponsel dinilai pada kelayakan pakai (tak ada luapan, tak ada konten terpotong), bukan kemiripan.

## Cara dan batas tinjauan

- **Dilihat:** Beranda, Rapat baru, Detail rapat, Tanya Comi, Suara saya (desktop dan ponsel), Pengaturan (ketiga tab, desktop), Masuk (tanpa mockup).
- **Tidak dilakukan:** perbandingan piksel demi piksel; peninjauan visual tiap status Comi (hanya siaga yang dilihat; status lain diverifikasi lewat atribut `data-state` dan tes); layar perekam saat merekam (diuji nyata di S5); Firefox dan Safari; tema terang (tak ada).
- Aksesibilitas diperiksa terpisah oleh axe pada semua layar (`frontend/e2e/a11y.spec.ts`, tanpa pelanggaran serius).

## Cacat yang ditemukan tinjauan ini dan sudah diperbaiki

1. **Luapan di ponsel.** Tata letak satu kolom memakai `grid-template-columns: 1fr`, yang membiarkan isi lebar mendorong halaman melewati layar (Tanya Comi dan detail rapat terpotong di kanan). Kini `minmax(0, 1fr)` di semua modul CSS, dijaga tes.
2. **Pemutar audio melebar** melewati layar sempit karena 96 batang garis waktu punya lebar minimum. Batang kini boleh menyusut dan garis waktu pindah ke baris sendiri di bawah 720 px.
3. **Baris pembicara dan kepala Tanya Comi terpotong** di ponsel; kini membungkus.
4. **Kelas `.num` global tak terjangkau dari modul CSS**: waktu topik di rekap tercetak tebal dan terang (mockup: redup) dan angka disk di Penyimpanan tidak redup. Diperbaiki dengan `:global(.num)`, dijaga tes.
5. **Catatan privasi hilang di Rapat baru.** Mockup menjelaskan ke mana audio dan teks pergi; endpoint `/api/privacy` sudah ada sejak S7.1 tetapi tak dipakai UI mana pun. Kini `PrivacyNote` menampilkannya (lokal atau di luar jaringan lokal; gagal dibaca = tak menyatakan apa pun).

## Selisih yang disengaja

| Layar | Mockup | Aplikasi | Alasan |
|---|---|---|---|
| Semua | Lencana "Mockup · data contoh sintetis" | Tidak ada | Hanya penanda mockup. |
| Tanya Comi | Pratinjau status persona dan "Putar urutan" | Tidak ada | Alat peninjau desain; status nyata mengikuti SSE dan ketikan. |
| Tanya Comi | Satu percakapan contoh | Membuka percakapan terbaru; "Percakapan baru" untuk memulai lagi; riwayat lama belum bisa dibuka | Mockup tak menggambarkan daftar percakapan. |
| Tanya Comi | Teks mengalir per token | Jawaban dibuat dan divalidasi utuh, lalu mengalir per tiga kata | Klaim tanpa kutipan tak boleh sempat tampil (lihat CHANGELOG 0.4.3). |
| Rapat baru | Satu layar dengan perekam di dalamnya, pemilih "Rekam di browser / Upload file" di atas | Dua langkah: buat rapat, lalu pilih "Rekam di browser" atau "Unggah file" di halaman rapat | Potongan rekaman dan unggahan butuh id rapat (S3); alurnya diputuskan di plan. |
| Rapat baru | Tombol "Tambah" peserta, pemilih perangkat mikrofon | Semua anggota aktif langsung berkotak centang; tak ada pemilih mikrofon | Tim kecil (puluhan); pemilih mikrofon dicatat sebagai tindak lanjut di CHANGELOG 0.3.x. |
| Beranda | Tugas selesai bertanda "Selesai 11 Des" | Hanya tugas terbuka; yang baru dicentang tetap tampil dicoret sampai muat ulang | Tanggal selesai tak disimpan. |
| Detail rapat | Tombol Edit, Salin, Ekspor rata kanan di baris judul | Di bawah baris meta (membungkus di layar sempit), ditambah "Buat ulang rekap" | Regenerasi dan kegagalan rekap butuh pintu yang terlihat (S7.3). |
| Detail rapat | Meta "Senin, 14 Des 2026 · 09:30–10:42 · 1 j 12 mnt", tautan "‹ Beranda" | "Sel, 15 Des · 22:09 · < 1 mnt", tanpa tautan kembali | Format ringkas sama dengan Beranda; sidebar menjadi navigasinya. |
| Pengaturan | Blok "Transkripsi dan pembicara · Siap" | Tidak ada | Belum ada endpoint status penyedia ASR; menampilkan "Siap" berarti mengarang (CHANGELOG 0.4.0). |
| Pengaturan | "4 dari 20" anggota | "4 anggota" | Batas 20 bukan aturan aplikasi. |
| Pengaturan | Tiga tab | Tiga tab plus baris status pemroses rapat di Penyimpanan | Admin perlu tahu worker hidup (denyut S9.1). |
| Ponsel | Tidak digambar | Sidebar menjadi rel ikon, satu kolom, rail sumber Comi tersembunyi di bawah 1180 px (sesuai mockup) | Mockup desktop-saja. |

### Beranda baru dan halaman Rapat (S12 dan S13, 2026-12-16)

Rujukan: kanvas desain, artboard "Beranda B · Aktivitas harian" dan "Rapat D · Tabel padat". Ditinjau di Chromium pada 1440×900 dan 390×844 dengan data dev.

| Layar | Artboard | Aplikasi | Alasan |
|---|---|---|---|
| Beranda | Tombol aura "Rekam rapat" di kepala halaman | Tidak ada | Tombol Rekam sudah ada di sidebar; satu aksi utama per area. |
| Beranda | Panel Comi berisi kotak tanya | `AskPanel` yang ada: orb, judul tertaut, dua saran berupa tautan | Perilakunya sudah teruji; kotak tanya di Beranda menunggu keputusan pemilik. |
| Beranda | Tugas dikelompokkan "Terlambat / Hari ini / Minggu ini" | `TaskList` apa adanya (tag tenggat per baris) | Di luar lingkup S13. |
| Beranda | Strip minggu: "2 rapat" di bawah angka | Hanya angka; nama aksesibel "Senin, 14 Des, 2 rapat" | Lebar sel sempit. |
| Beranda | Kartu rapat yang diproses menampilkan bilah progres di bawah | Progres dan label tahap berada di sudut kanan atas, di tempat chip status | Satu komponen status dipakai tabel dan kartu. |
| Rapat | Kolom pilih, bilah "N dipilih", ekspor dan hapus massal | Tidak ada | Butuh API hapus dan ekspor banyak rapat (S14, menunggu persetujuan). |
| Rapat | Subjudul "48 rapat · 6 minggu ini · 41 jam terekam" | "51 rapat" (atau "N rapat cocok") | Jam terekam dan hitungan mingguan belum punya sumber data. |
| Rapat | Dua tombol: "Upload file" dan "Rekam rapat" | Satu tombol "Rapat baru" | Halaman rapat baru sudah memuat rekam dan unggah. |
| Rapat | Chip "Status: Semua ▾" | Kotak pilihan bawaan yang menampilkan nama pilihan ("Semua status") | Teks pilihan yang terbaca pembaca layar sama dengan yang terlihat. |
| Ponsel | Tidak digambar | Tabel menjadi kartu: judul, tanggal, avatar, status; kolom Durasi dan Tugas disembunyikan | Mockup desktop-saja. |

Temuan tinjauan (sudah diperbaiki): tanggal baris yang tak bisa membungkus menabrak avatar di 390 px, tombol halaman menyembul 3 px dan memunculkan gulir ke samping, judul kartu Beranda terhimpit satu kata per baris oleh chip status, dan "Perlu dicek · N" patah tiga baris. Masing-masing punya tes penjaga pada teks CSS-nya.

**Ruling 2026-12-16 (bisa dibalik):** saringan "Perlu dicek" dan penanda "N belum dikenali" menghitung klaster tanpa nama hanya bila sistem punya setidaknya satu suara terdaftar. Sebelumnya semua rapat memenuhinya selama belum ada suara terdaftar (39 dari 51 rapat di basis data dev), sehingga tanda itu derau. Rapat `failed` tetap selalu masuk. Pemilik belum menjawab pertanyaannya; pilihan lain yang ditolak: biarkan seperti semula, atau hanya hitung rapat dengan lebih dari satu pembicara. Mengembalikannya: hapus `can_recognise` di `query_meetings`.

## Selisih yang belum dibuat (bukan keputusan desain)

Ada di mockup, tidak ada di PRD, belum dikerjakan. Keputusan membuatnya atau menghapusnya dari mockup menunggu pemilik (S11).

1. Panel transkrip tanpa judul "Transkrip" dan kotak "Cari kata…".
2. Chip "Dikutip di rekap" pada segmen transkrip yang dikutip rekap.
3. Tombol Comi melayang di detail rapat (pintu cepat ke Tanya Comi).
4. Deretan avatar di judul rapat hanya memuat peserta; mockup menambahkan penanda "?" untuk pembicara yang belum dikenali.

## Aksi rapat (S14)

Selisih dari artboard "Aksi rapat dan pemulihan rekaman":

1. Menu aksi hanya memuat tiga aksi baru (Ubah judul dan peserta, Proses ulang transkrip…, Hapus rapat…). "Buat ulang rekap" dan "Ekspor .md" tetap di bilah alat yang sudah ada karena sudah dipakai dan diuji di sana; memindahkannya memecah tes dan kebiasaan pemakai tanpa manfaat.
2. Pemicu menu berupa tombol ber-teks "Aksi rapat" dengan ikon sliders, bukan "⋯": tak ada ikon titik tiga di set ikon, dan tombol ber-teks lebih jelas bagi pembaca layar.
3. Dialog proses ulang tak menampilkan perkiraan waktu ("kira-kira 6 menit"): belum ada dasar ukur yang jujur untuk mesin mana pun, jadi hanya "bergantung pada panjang rekaman".
4. Menu hanya ditawarkan kepada pembuat rapat atau admin (aturan server); peserta lain tak melihat tombolnya.
5. Rapat yang masih `uploading` tidak meminta judul diketik; dialognya berjudul "Buang rapat ini?" (rekaman terputus).
6. Panel pemulihan rekaman ada di halaman detail rapat (tempat perekam hidup), bukan di "halaman Rekam": aplikasi tak punya halaman Rekam terpisah. Judulnya "Rekaman ini terputus N menit lalu" tanpa mengulang judul rapat (sudah menjadi judul halaman). Bila potongan ada yang hilang, "Lanjut merekam" dan "Proses yang sudah ada" dinonaktifkan dan hanya "Buang" yang tersisa, karena server menolak menyelesaikan rekaman bercelah.
7. Perekam tak lagi dibuka langsung pada rapat `uploading`: halaman lebih dulu menanyakan `GET /recording`. Sebelumnya membuka perekam pada rapat yang punya potongan tersimpan akan mulai dari nomor 0 dan menimpa potongan lama (server menimpa nomor yang sama). Bila keadaan tersimpan tak terbaca, perekam tak ditawarkan sama sekali.
8. Kolom pilih dan bilah "N dipilih" pada tabel Rapat (ditunda dari S12) ada di S14.8. Pilihan hanya berlaku untuk halaman yang sedang tampil dan dibuang saat daftar dimuat ulang (ganti urutan, saringan, halaman); memilih lintas halaman belum ada. Hapus massal dikonfirmasi dengan mengetik jumlahnya, bukan semua judul.
