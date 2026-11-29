# HiFi Audio Studio

**Core upstream 2.0.2 · Audio Studio 2.0 RC · Security R1 · WebUI Indonesia**

Modul audio systemless Android untuk USB DAC dan perangkat audio yang didukung
core HiFi SRC Bypass, dengan kontrol EQ native, pemantauan jalur audio, analyzer
dan profil otomatis. Ini adalah pengembangan komunitas atas
[lizi600jin/hifi-src-bypass](https://github.com/lizi600jin/hifi-src-bypass),
bukan rilis resmi upstream.

> **Release candidate (RC), bukan rilis stabil.** Pengujian host lulus untuk
> logika yang tercantum di [status pengujian](TEST-STATUS.md). Integrasi asli
> Android, S20 FE/LineageOS, DAC dan tampilan WebView belum diuji secara langsung.
> Jangan menyamakan readback software dengan bukti akustik atau bit-perfect.

## Mulai di sini

1. Baca [instalasi dan rollback](docs/INSTALL.md), lalu cadangkan konfigurasi.
2. Pasang ZIP Audio Studio 2.0 RC melalui pengelola root yang kompatibel;
   reboot dan pastikan audio normal sebelum mengaktifkan DSP.
3. Sambungkan USB DAC, putar musik pada volume rendah melalui jalur mixer.
4. Buka **Equalizer USB · Studio** → pilih 20 band dan preset → centang
   Aktifkan DSP → **Terapkan EQ**.
5. Periksa status dan lakukan uji preamp sesuai [panduan EQ](docs/EQUALIZER.md).
   Gunakan **Pure / bypass** bila tidak ingin pemrosesan.

## Fitur dan batasnya

| Area | Implementasi | Batas penting |
|---|---|---|
| Core HiFi SRC Bypass 2.0.2 | Patch kebijakan XML, tabel rate USB HAL, penguncian HiFi rate, volume curve, doctor, restore | Algoritma patch upstream dipertahankan; parser config/diagnostik diperkeras. Smart PA membutuhkan tinymix ROM |
| Live USB | PCM aktif, rate, format, kanal, clock USB jika terbaca; fallback audio policy; snapshot XRUN | Rate mixer bukan rate DAC; observasi bukan sertifikasi bit-perfect |
| Graphic EQ | 10/20/31 band, ±8 dB, preamp, headroom otomatis, limiter, 18 preset, 40 preset lokal | DynamicsProcessing native; 31 band bisa ditolak ROM |
| Target PEQ | Hingga 20 filter bell/shelf/notch, parameter Q dan proyeksi ke band native | Bukan true biquad PEQ live |
| Stereo & dynamics | Trim L/R, balance cut-only, limiter, MBC native 3 band | Butuh stereo untuk trim/balance; dukungan native bervariasi |
| Audio Studio | Mode, signal path, FFT/waveform/waterfall, peak/RMS, history, Smart Profile | Analyzer opt-in pada satu sesi mixer USB, bukan mikrofon atau output fisik DAC |
| Pemulihan | Emergency bypass, backup JSON, restore nonaktif, indikasi overlap | Recovery Studio berbeda dari restore core HiFi |
| DSP Lab | Source C offline: biquad, dynamic EQ, width, crossfeed, FIR, WAV CLI | **Tidak** masuk jalur audio Android; tidak ada integrasi live custom |

EQ hanya menargetkan sesi playback media aktif yang teridentifikasi pada
mixer USB. Direct/exclusive, offload, MMAP, speaker dan sesi global 0 tidak
diproses. Pemrosesan DSP mengubah sampel; **EQ aktif tidak bit-perfect**.
Pure/bypass melepas Studio DSP, tetapi tidak memaksa mode direct atau menjamin
seluruh jalur bit-perfect.

## Dokumentasi

- [Instalasi, upgrade, backup & rollback](docs/INSTALL.md)
- [Equalizer lengkap: preset, PEQ target, stereo & dynamics](docs/EQUALIZER.md)
- [Audio Studio: analyzer, signal path, Smart Profile](docs/STUDIO.md)
- [Troubleshooting & diagnostik](docs/TROUBLESHOOTING.md)
- [Arsitektur, batas keamanan & privasi](docs/ARCHITECTURE.md)
- [Audit keamanan, mitigasi dan batas Security R1](docs/SECURITY.md)
- [Build source, pemeriksaan & packaging](docs/BUILD.md)
- [Status pengujian & acceptance device](TEST-STATUS.md)
- [Changelog Audio Studio](CHANGELOG.md)
- [DSP Lab offline](dsp-lab/README.md)
- [Panduan singkat di dalam WebUI](webroot/EQ-README.txt)
- [README upstream asli (中文; arsip historis)](README.upstream.zh-CN.md)

## Identitas dan kompatibilitas modul

Nama tampilan modul dan WebUI kini **HiFi Audio Studio**, dengan deskripsi
Magisk berbahasa Indonesia. Nama repo tetap `hifi-src-bypass`.
Modul ini mempertahankan `id=hifi_src_bypass`, `version=2.0.2`,
`versionCode=202`, dan metadata author upstream. Karena ID sama, ZIP ini
adalah upgrade/pengganti modul yang sama, bukan modul kedua yang dipasang
bersamaan. Nama repo GitHub boleh berbeda tanpa mengubah ID Android.
Versi Audio Studio terpisah dari versi core.

Security R1 memperkeras controller core, installer, boot scripts, Doctor
dan cleanup. Algoritma patch XML/HAL/volume, payload patch, action dan
identitas teknis modul tidak diganti. Config tidak lagi dieksekusi sebagai shell;
report/Doctor memakai state privat root dan fallback binary Smart PA bawaan
dikeluarkan. Tidak ada patch driver DSP baru, konfigurasi efek global, boot
hook tambahan, atau perubahan SELinux. Lihat [audit](docs/SECURITY.md).
Helper Studio membutuhkan root dan dukungan API efek dari ROM. WebUI
membutuhkan bridge root kompatibel; browser desktop biasa tidak dapat
mendemonstrasikan audio native.

## Kredit dan lisensi

Core, aset dan implementasi asli: **立子 / lizi600jin**. Lihat
[README asli](README.upstream.zh-CN.md) untuk rincian, sejarah, kredit dan batasan
upstream. Dokumentasi dan perubahan Audio Studio merupakan pengembangan
komunitas terpisah; jangan mengatasnamakannya sebagai rilis resmi author asli.

Pada revisi upstream v2.0.2 yang menjadi dasar RC ini tidak ditemukan file
LICENSE atau metadata lisensi yang eksplisit. Tidak ada lisensi baru yang
diterapkan ke source upstream dalam perubahan ini. Pertahankan atribusi dan
periksa izin author sebelum mendistribusikan/melisensikan ulang modifikasi
di luar fork GitHub.

**Hindari mengunggah log perangkat, backup profil pribadi, dump UID/paket,
token, serial, atau data diagnostik mentah ke repo publik.**
