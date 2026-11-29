# Catatan audit keamanan — Security R1

[← README](../README.md) · [Status pengujian](../TEST-STATUS.md) · [Diagnostik](TROUBLESHOOTING.md)

**Status: review statis terfokus dan hardening RC, bukan sertifikasi bebas malware.**
Modul ini berjalan dengan hak root Android. Jangan memasang archive yang
tidak dipercaya atau menyamakan fork dengan aplikasi yang telah disandbox.

## Dasar yang diperiksa

- Upstream: [lizi600jin/hifi-src-bypass](https://github.com/lizi600jin/hifi-src-bypass).
- Tag v2.0.2: `8bee5f32d4fbecbcc450209b9e5b08d804dcb221`.
- Main pada saat review: `109717ff77bc288dacee5539140bd932bca1d9b1`.
  Kode inti pada kedua revisi cocok; perubahan main berupa README dan gambar.
- Review script root, installer, boot/service/uninstall, payload, WebUI
  upstream dan source mixer tidak menemukan indikasi downloader/exfiltrasi
  jaringan atau pelemahan SELinux yang jelas. Tidak ditemukan workflow
  GitHub mencurigakan dalam revisi yang diperiksa.
- Executable upstream `bin/tinymix_min` adalah ELF ARM64 statis stripped;
  string/perilaku yang terlihat sesuai mixer ALSA (termasuk
  `/dev/snd/controlC0` dan ioctl). Pemeriksaan heuristik tidak membuktikan
  binary sama dengan source atau bebas dari kode tak diharapkan.

## Temuan dan mitigasi

| Temuan di upstream | Perubahan Security R1 |
|---|---|
| Config dan migrasi di-source sebagai shell dengan root. | Parser data-only mengizinkan key dan value finite; tidak mengeksekusi substitusi/perintah. Nilai flag penting invalid dinonaktifkan. Simpan atomik mode 0600, late-start menggunakan parser yang sama. |
| Report dan scratch Doctor memakai nama tetap di /data/local/tmp; report menerima path bebas. Risiko symlink/overwrite dan keterbacaan data. | State 0700; report di diagnostics 0700 dengan file 0600 dan rename atomik. Tolak symlink/non-regular tujuan. Doctor memakai direktori privat unik per run dan trap cleanup. |
| Mixer name mentah masuk assignment eval. | Validasi prefix/ID WSA dan assign data via read; indirect lookup indeks internal tetap digunakan. |
| Binary mixer ARM64 prebuilt tidak bisa direproduksi di lingkungan review. | Tidak memasukkan atau mengeksekusi fallback binary tersebut, termasuk kemungkinan file lama tersisa saat upgrade. Source C tetap disimpan. |
| Cleanup lama menyasar pola file tmp yang luas. | Cleanup file legacy dibatasi nama HiFi yang diketahui, tanpa wildcard recursive pada lokasi shared. |

Harness `security-tests/test_hardening.py` menggunakan state sintetis dan
stub command terisolasi. Canary shell benign mereproduksi masalah parser
sebelum perbaikan. Setelah hardening, canary config/migrasi tidak dijalankan,
symlink ditolak, mode privat/scratch dan nilai valid teruji. Ini bukan
pengujian exploit terhadap perangkat nyata.

## Perubahan penggunaan

- `hifi report` membuat `/data/adb/hifi_src_bypass/diagnostics/report.txt`.
  `hifi report boot` membuat `report-boot.txt` di direktori yang sama.
  Path output arbitrer tidak lagi diterima. Ekspor melalui root read
  eksplisit sesuai [panduan diagnostik](TROUBLESHOOTING.md).
- Jika upgrade dari versi lama, report lama di `/data/local/tmp/` mungkin
  tetap ada. Tinjau dan bersihkan salinan yang dikenal bila tidak diperlukan.
- Smart PA dan beberapa kontrol mixer speaker memerlukan tinymix bawaan
  ROM. Tanpa itu fitur terkait skip atau tidak tersedia. Jangan menaruh
  binary mixer tidak tepercaya di PATH atau module dir.
- Core tetap root/systemless; algoritma patch XML/HAL/volume dan engine
  Audio Studio tidak diganti. Tidak ada boot hook baru. Bila restore gagal
  menyimpan state nonaktif, disable modul lewat pengelola sebelum reboot.

## Batas verifikasi

Fokus mitigasi adalah input konfigurasi dan file diagnostik pada Android
yang memiliki state root privat dan direktori parent tepercaya. Proses
atau modul lain yang sudah mempunyai root tetap dapat mengubah file, kode,
PATH, mount dan konfigurasi. Tidak ada klaim perlindungan terhadap lawan
dengan root, peninjauan setiap dependency atau audit supply chain lengkap.

Tidak ada rebuild ARM64 terverifikasi, pengujian malware dinamis, pengujian
Android/ROM fisik, analisis boot timing, atau bukti akustik pada perangkat.
JAR Studio lama tidak dibangun ulang; pemeriksaan CRC dan test class mock
bukan bukti ekivalensi DEX terhadap source. Sebelum stable, diperlukan
review independen dan device acceptance dengan recovery siap.

README upstream asli disimpan sebagai arsip historis; instruksi path report
dan fallback mixer di sana tidak berlaku pada Security R1. Jangan publikasi
dump raw, log, konfigurasi pribadi, UID, serial atau token. Pertahankan
atribusi dan periksa izin lisensi upstream sebelum redistribusi publik.
