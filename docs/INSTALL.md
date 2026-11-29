# Instalasi, upgrade dan rollback

[← README](../README.md) · [Troubleshooting](TROUBLESHOOTING.md)

## Prasyarat

- Android yang sudah memiliki root dan pengelola modul kompatibel (Magisk,
  KernelSU atau APatch sesuai dukungan sistem). Core upstream mempunyai
  batas kompatibilitas tersendiri; lihat [README asli](../README.upstream.zh-CN.md).
- USB DAC yang didukung jalur Android; WebUI dengan jembatan eksekusi root
  kompatibel untuk fitur Studio. API Android DynamicsProcessing/Visualizer
  harus tersedia, dan ROM harus mengizinkan pemasangan efek/capture sesi.
- Cadangan penting, akses pengelola root dan cara recovery perangkat yang
  sudah dipahami. Jangan mencoba flash jika cara memulihkan perangkat belum
  jelas. RC belum tervalidasi di HP.
- Tidak menjalankan dua modul audio yang bertabrakan. Installer upstream
  dapat menolak pemasangan jika mendeteksi overlap; jangan paksa bypass.
- Gunakan volume rendah saat memasang, mengubah route, atau beralih EQ.
  Jangan mengejar gain atau Smart PA; kemampuan perangkat berbeda.

## Instalasi bersih atau upgrade

1. Jika modul lama masih aktif, buka WebUI lama, matikan EQ/analyzer terlebih
   dahulu; bila tersedia gunakan Emergency bypass. Cadangkan preset lokal dan
   backup Studio. Buat salinan konfigurasi core yang diperlukan untuk pribadi.
2. Unduh ZIP dari sumber tepercaya dan verifikasi SHA-256 yang disediakan
   untuk ZIP tersebut. Jangan flash archive source GitHub secara langsung.
3. Instal ZIP dari penyimpanan lewat pengelola modul. Perhatikan output
   installer; jika konflik, berhenti dan evaluasi modul yang disebut.
4. Reboot. Pastikan suara normal dengan Studio tidak aktif; jalankan doctor
   atau cek status core. Pada perangkat yang memakai mekanisme prepare-only
   upstream, ikuti petunjuk status boot alih-alih memaksa mount.
5. Sambungkan USB DAC, mulai musik dengan volume rendah. Cek **Audio USB
   sekarang** dan buka **Audio Studio · v2**. Jika bridge root tidak ada,
   gunakan pengelola/WebUI runner kompatibel; situs browser biasa tidak bisa
   menjalankan controller root.
6. Aktifkan 20 band EQ, pilih preset, tekan Terapkan. Ikuti uji preamp pada
   [panduan EQ](EQUALIZER.md). Aktifkan analyzer, MBC, trim, atau Smart Profile
   satu per satu setelah baseline berhasil.

Nama tampilan terbaru adalah HiFi Audio Studio, dengan deskripsi Indonesia.
ID dan versionCode sama dengan upstream. Tidak perlu memasang upstream lalu
RC sebagai dua modul. Studio tidak menambah boot hook. Security R1
memperkeras pembacaan config dan report pada boot hook yang sudah ada;
core tetap menggunakan root/systemless mount. Jika pengelola
menampilkan versi 2.0.2, itu memang versi core.

Security R1 tidak mengirim binary `tinymix_min` upstream yang belum dapat
direbuild secara terverifikasi. Perangkat tanpa tinymix ROM mungkin tidak
dapat menggunakan Smart PA/kontrol mixer speaker tertentu; USB core dan
Studio tidak bergantung pada fallback tersebut. Jangan menambahkan binary
acak sebagai pengganti. Report kini privat; lihat [diagnostik](TROUBLESHOOTING.md).

Helper DSP tidak di-autostart oleh RC saat reboot. Konfigurasi disimpan;
tekan Apply atau aktifkan analyzer secara sengaja bila ingin memulai kembali.
Sebelum A/B, matikan Smart Profile agar konfigurasi dasar benar-benar dipakai.

## Backup

- Preset EQ lokal: ekspor JSON dari Equalizer. Ekspor GraphicEQ hanya untuk
  kurva bersama; tidak menyimpan semua konfigurasi. Simpan file pribadi.
- Studio: **Backup, diagnostik & pemulihan → Ekspor backup**, salin JSON.
  Backup menyimpan profil dasar dan aturan root; restore mematikan DSP,
  analyzer dan Smart Profile, terlepas dari flag yang disimpan.
- Backup Studio tidak mencakup konfigurasi core atau preset/pengaturan
  WebUI lokal. Cadangkan keduanya terpisah bila dibutuhkan.
- Jangan mengunggah backup/dump diagnostik mentah ke issue publik.

## Tiga tingkat pemulihan

| Tingkat | Tindakan | Dampak |
|---|---|---|
| Studio | Pure / bypass atau Emergency bypass | Matikan DSP, analyzer & Smart Profile; core tetap ada |
| Core HiFi | Restore bawaan core | Melepas patch/mount core; tidak menggantikan Emergency bypass Studio |
| Modul | Disable/uninstall melalui pengelola root, reboot | Menonaktifkan/menghapus modul; lakukan bypass dahulu jika dapat |

Jika WebUI tidak berfungsi tetapi root terminal tersedia, gunakan perintah
read-only atau bypass berikut. Pastikan modul ada di path itu:

```sh
su
MOD=/data/adb/modules/hifi_src_bypass
sh "$MOD/webroot/eqctl.sh" status
sh "$MOD/webroot/eqctl.sh" emergency
sh "$MOD/bin/hifi" status
sh "$MOD/bin/hifi" doctor
# Hanya jika ingin memulihkan patch core:
sh "$MOD/bin/hifi" restore
```

Uninstaller menghapus state di `/data/adb/hifi_src_bypass/`; Security R1
juga membatasi cleanup file diagnostik lama ke nama yang diketahui;
ekspor konfigurasi yang ingin disimpan sebelum uninstall. Reboot untuk
menghentikan proses yang tersisa, lalu verifikasi playback normal.
Jika boot bermasalah, gunakan fungsi disable module/recovery yang didukung
pengelola perangkat, bukan menghapus file vendor atau melemahkan SELinux.
