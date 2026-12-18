# Spike S4: HTTPS lokal untuk rekam di browser

Browser hanya memberi akses mikrofon (`getUserMedia`) pada *secure context*: `https://` atau `localhost`. Membuka Metups lewat `http://192.168.x.x` dari perangkat lain membuat `navigator.mediaDevices` tidak ada, sehingga rekam gagal. Caddy dengan `tls internal` menerbitkan sertifikat dari CA lokalnya sendiri; CA itu harus dipercaya di tiap perangkat.

## Menjalankan

Dari folder ini (ganti IP dengan alamat server yang dibuka dari perangkat lain):

```bash
docker run -d --name metups-spike-caddy -e SITE_ADDRESS=192.168.1.10 -p 8443:443 \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/record.html:/srv/record.html:ro" caddy:2
```

Buka `https://192.168.1.10:8443/record.html` dari perangkat kedua, tekan **Rekam 5 detik**, lalu putar hasilnya. Hentikan dengan `docker stop metups-spike-caddy && docker rm metups-spike-caddy`.

Di Windows dengan Git Bash, awali dengan `export MSYS_NO_PATHCONV=1` dan pakai jalur Windows pada `-v`.

## Memercayai CA lokal di perangkat

Ambil sertifikat akar dari kontainer:

```bash
docker cp metups-spike-caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
```

Pasang `caddy-root.crt` sebagai CA tepercaya di tiap perangkat. Nama menu berbeda antarversi OS **[Verifikasi di perangkatmu]**:

- **Windows:** klik dua kali berkas, *Install Certificate*, lokasi *Local Machine*, simpan di *Trusted Root Certification Authorities*.
- **macOS:** buka berkas di Keychain Access, atur *Always Trust*.
- **Android:** Setelan, Keamanan, *Install a certificate*, *CA certificate*.
- **iOS:** buka berkas lalu pasang profil, kemudian Setelan, Umum, Tentang, *Certificate Trust Settings*, aktifkan.
- **Firefox:** memakai penyimpanan sendiri; aktifkan `security.enterprise_roots.enabled` atau impor CA di pengaturan Firefox.

Jangan membagikan `root.key`; hanya `root.crt` yang dibagikan.

## Yang sudah dibuktikan di mesin pengembang (2026-12-15)

- `caddy validate` lulus; Caddy menerbitkan sertifikat dari CA internal dengan SAN `IP:192.168.1.10`.
- Tanpa memercayai CA, klien menolak koneksi; dengan CA dipercaya (`curl --cacert root.crt`), `record.html` dijawab HTTP 200 dengan verifikasi sertifikat sukses.
- Akses lewat IP (tanpa SNI) di balik NAT Docker gagal dengan `tlsv1 alert internal error` sampai `default_sni` diset di Caddyfile; sekarang berhasil.

## Belum dibuktikan

- Rekam dari **perangkat kedua** di LAN (mikrofon diminta, rekaman 5 detik terputar). Dari mesin yang sama, `https://192.168.1.10:8443` time-out; kemungkinan firewall Windows memblokir port masuk. Buka port 8443 (atau 443 pada konfigurasi akhir) untuk jaringan privat sebelum menguji dari perangkat lain.
