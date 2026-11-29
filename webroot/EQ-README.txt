HiFi Audio Studio 2.0 RC ID — core HiFi SRC Bypass 2.0.2
==================================================
Panduan singkat; baca README.md dan docs/ di root ZIP untuk panduan lengkap.
Berbasis core HiFi 2.0.2 dengan Security R1; ID, versionCode dan author
upstream tidak diubah. Ini RC komunitas, bukan rilis resmi/stable.
Config data-only; report privat di /data/adb/hifi_src_bypass/diagnostics/.
Fallback tinymix_min tidak dibundel; Smart PA memerlukan tinymix ROM.
Baca docs/SECURITY.md untuk mitigasi dan batas verifikasi.

MULAI
1. Matikan EQ/analyzer versi lama; backup konfigurasi pribadi.
2. Instal ZIP via pengelola root kompatibel, reboot, cek playback normal.
3. Hubungkan USB DAC; putar musik volume rendah melalui mixer Android.
4. Equalizer USB Studio -> 20 band -> pilih preset -> aktifkan -> Terapkan EQ.
5. Periksa sesi, UID dan readback. Matikan Smart Profile saat A/B.
6. Tes preamp -15 dB: level semestinya turun. Jangan menaikkan volume untuk
   mengimbangi tes; tekan ulang pada volume rendah untuk memulihkan.
7. Coba 31 band, stereo trim atau MBC satu per satu. Jika ROM menolak, pakai
   10/20 band dan matikan opsi terkait.
8. Pure / emergency bypass melepas Studio DSP, analyzer, Smart Profile;
   tidak melepas patch core. Restore core terpisah. Reboot jika diperlukan.
9. Helper tidak autostart setelah reboot. Apply lagi secara eksplisit.

EQ
- 10/20/31 band ±8 dB; 18 preset bawaan (termasuk Dawn MS, perkiraan bukan
  hasil kalibrasi), 40 preset custom lokal.
- Quick tuning ±6 dB; target PEQ hingga 20 filter bell/shelf/notch dengan Q,
  diproyeksikan ke band native. Bukan true biquad PEQ live.
- Trim kiri/kanan ±6 dB, gabungan dibatasi ±8 dB per kanal; balance cut-only;
  preamp -18..0 dB; automatic headroom; limiter bukan true-peak.
- MBC native 3 band, threshold -36..-3 dBFS, ratio 1..8; butuh dukungan ROM.
- Impor JSON v1/v2/v3, Equalizer APO/AutoEQ PK/LS/HS/NO atau GraphicEQ.
  Ekspor JSON untuk konfigurasi lengkap; GraphicEQ hanya kurva bersama.

STUDIO
- Signal path: sesi, UID, jalur, readback DSP, PCM/rate/format/clock USB bila
  terlihat, fallback policy, VID:PID DAC. Rate mixer bukan rate DAC.
- Analyzer opt-in: Visualizer Android pada satu sesi mixer USB, FFT 32
  bucket, waveform mono 64 sampel, peak/RMS bila tersedia, waterfall 48
  frame. Bukan pengukuran fisik DAC. Tidak merekam audio atau memakai mic.
  Frame sementara. Tetap berjalan saat WebUI ditutup hingga dimatikan.
- Smart Profile: 32 aturan, UID aplikasi > satu DAC teridentifikasi >
  profil dasar. DAC ambigu dilewati. Berlaku bila DSP aktif.
- Mode Studio/Audiophile/Cinematic/Gaming/Night/Custom muat editor,
  lalu Apply. Pure/bypass tidak memaksa direct.
- Backup Studio JSON: restore selalu menonaktifkan DSP/analyzer/auto.
  Preset lokal dan config core dibackup terpisah.
- Diagnostik, overlap check, XRUN snapshot dan history 20 entri lokal.
  Redaksi informasi pribadi sebelum berbagi log/backup.

BATASAN
DynamicsProcessing native dari ROM via root app_process. Hanya sesi aktif
mixer USB, bukan global session 0, speaker, direct, offload, MMAP atau
bit-perfect. EQ mengubah sampel. Readback bukan bukti akustik. Permission,
AppOps dan SELinux dapat menolak. Jangan melemahkan SELinux.

DSP Lab C offline: true biquad PEQ, dynamic EQ/de-esser, width, crossfeed,
IR FIR dan WAV CLI. Tidak terhubung audio live Android atau WebUI;
bukan efek/driver kustom yang terinstal.
Hasil host test lulus; S20 FE / Android nyata + DAC belum diuji.
Lihat TEST-STATUS.md, docs/EQUALIZER.md, docs/STUDIO.md,
docs/INSTALL.md dan docs/TROUBLESHOOTING.md.
