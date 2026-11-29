# Troubleshooting & diagnostik

[← README](../README.md) · [Instalasi dan rollback](INSTALL.md)

| Masalah | Cek dan tindakan aman |
|---|---|
| WebUI tidak terbuka / root gagal | Pastikan pengelola root dan WebUI runner mendukung root bridge. Browser biasa tidak menjalankan perintah. |
| Installer menolak konflik | Baca nama/file yang terdeteksi. Jangan paksa installation guard; cek kompatibilitas modul audio lain. |
| DAC terdeteksi tapi PCM kosong | Mulai playback; cek kabel/power, route, status kernel dan policy. Fallback policy bukan bukti rate DAC. |
| EQ waiting | Putar musik melalui mixer USB; app yang memakai USB exclusive, direct, offload atau MMAP tidak diproses. |
| EQ tidak terdengar | Matikan Smart Profile, cek readback dan lakukan tes preamp −15 dB dengan volume rendah. Bukan jaminan efek akustik. |
| 31 band / trim / MBC gagal | Coba 20 atau 10 band, nonaktifkan fitur tambahan satu per satu; jangan paksa API. |
| Analyzer kosong | Cek izin ROM, sesi mixer USB dan status. Capture opsional; jangan ubah SELinux. |
| Profil otomatis salah | Cek UID, aturan, VID:PID dan apakah ada dua DAC teridentifikasi. Reinstall app bisa mengubah UID. |
| Helper stopped/stalled | Cek status/log; gunakan Emergency bypass, lalu Apply ulang secara eksplisit bila audio sudah normal. |
| Setelah reboot EQ tidak aktif | Helper tidak autostart; Apply/aktifkan analyzer secara sengaja. |
| Smart PA/tinymix tidak tersedia | Security R1 hanya memakai tinymix yang disediakan ROM/PATH. Tanpa itu, fitur mixer speaker tertentu tidak tersedia; jangan sideload binary tidak tepercaya. |
| Rate tinggi menyebabkan suara hilang | Kembali ke preset core yang kompatibel dengan DAC. Gunakan doctor; rate yang diiklankan bukan jaminan seluruh route mendukungnya. |
| Speaker berdesis/bermasalah | Studio tidak menargetkan speaker. Gunakan pengaturan speaker/core yang aman; lihat batas 44.1 kHz QTI AIDL pada README upstream. |
| Suara pecah atau clipping | Kurangi gain/preamp dan volume perangkat, bypass bila berlanjut. Limiter bukan true-peak. |
| Audio tidak normal setelah bypass Studio | Gunakan restore core bawaan, disable/uninstall melalui pengelola root bila masih bermasalah, lalu reboot. |

## Perintah diagnostik read-only

Di root terminal Android yang kompatibel:

```sh
su
MOD=/data/adb/modules/hifi_src_bypass
sh "$MOD/bin/hifi" status
sh "$MOD/bin/hifi" doctor
sh "$MOD/webroot/eqctl.sh" status
sh "$MOD/webroot/live-probe.sh"
sh "$MOD/webroot/eqctl.sh" conflicts
```

## Report privat (Security R1)

Buat snapshot melalui terminal Android dengan root:

```sh
su
sh /data/adb/modules/hifi_src_bypass/bin/hifi report
```

Report biasa berada di `/data/adb/hifi_src_bypass/diagnostics/report.txt`;
report tahap post-fs-data, bila berhasil dibuat, di
`/data/adb/hifi_src_bypass/diagnostics/report-boot.txt`. File mode 0600,
direktori mode 0700. Perintah lama `hifi report /path/...` tidak diterima;
jangan membuka permission direktori state atau menyalin report ke
penyimpanan bersama. Ekspor eksplisit dari PC (dengan ADB dan root):

```sh
adb exec-out su -c 'cat /data/adb/hifi_src_bypass/diagnostics/report.txt' > hifi-report.txt
adb exec-out su -c 'cat /data/adb/hifi_src_bypass/diagnostics/report-boot.txt' > hifi-report-boot.txt
```

Upgrade tidak menjamin salinan lama yang dibuat versi sebelumnya di
`/data/local/tmp/` sudah hilang. Periksa dan hapus secara sadar hanya
file report/dump HiFi lama yang diketahui jika tidak diperlukan lagi.
Jangan gunakan wildcard atau menghapus seluruh direktori tersebut.

Opsional: log helper untuk investigasi pribadi setelah memastikan file ada:

```sh
tail -n 50 /data/adb/hifi_src_bypass/eq/engine.log
```

Tidak perlu mempublikasikan raw dump. Untuk laporan bug, sertakan versi core
dan Studio, versi Android/ROM, jenis pengelola, model ponsel/DAC, jenis playback,
langkah reproduksi, expected/actual, status setelah bypass dan hasil doctor
yang sudah disunting. Hapus serial, path pribadi, UID/nama paket bila tidak
relevan, data akun, token, dan informasi lain yang tidak dibutuhkan.
Jangan lampirkan state backup pribadi atau audio capture.

Tidak ada daftar kompatibilitas RC yang telah dibuktikan di HP saat ini.
Data kompatibilitas dalam [README upstream](../README.upstream.zh-CN.md)
berlaku untuk versi core yang dicantumkan di sana, bukan jaminan Studio.
