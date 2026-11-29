# Changelog — Audio Studio

Perubahan fork komunitas; untuk riwayat core, baca
[README upstream asli](README.upstream.zh-CN.md).

## HiFi Audio Studio 2.0 RC · revisi branding (Security R1)

- Nama tampilan Magisk/WebUI: HiFi Audio Studio; deskripsi modul Indonesia.
- README dan panduan konsisten dengan nama baru. Slug repo, ID, version,
  versionCode, author upstream, engine dan perilaku runtime tetap sama.

## Audio Studio 2.0 RC · Security R1

- Config core/migrasi dibaca sebagai data whitelist, bukan shell executable;
  flag invalid diperlakukan aman, save atomik 0600; boot self-heal memakai
  parser yang sama.
- Report root-private 0600 dalam diagnostics 0700, tanpa output path bebas;
  Doctor scratch unik dan privat, symlink tujuan ditolak, cleanup lama
  terbatas pada nama yang dikenal.
- Hapus assignment eval dengan nama WSA mentah; validasi identifier.
- Keluarkan fallback native `bin/tinymix_min` yang belum dapat direbuild
  terverifikasi. ROM tanpa tinymix dapat kehilangan fungsi Smart PA
  tertentu; source C dipertahankan.
- Tambahkan catatan audit dan harness keamanan host dengan canary.
  Regresi host lulus; belum diuji pada perangkat, belum stable.

## Audio Studio 2.0 RC · revisi dokumentasi

- README utama Indonesia, panduan instalasi/rollback, EQ, Studio, diagnostik,
  arsitektur, build dan acceptance; dokumentasi asli upstream dipertahankan.
- Status rilis dan batas implementasi diperjelas: DSP internal Android
  versus DSP Lab offline, serta risiko penggunaan root.
- Revisi dokumentasi saja; tidak mengganti engine, patch core, metadata
  modul, installer, boot scripts atau payload.

## Audio Studio 2.0 RC

Berbasis core upstream 2.0.2 (commit
`8bee5f32d4fbecbcc450209b9e5b08d804dcb221`).

- Tambah Graphic EQ 10/20/31 band, independent stereo trim,
  native MBC tiga band, limiter dan headroom otomatis.
- Mode Pure, Studio, Audiophile, Cinematic, Gaming, Night, Custom.
- FFT/waveform/waterfall, peak/RMS, route history, snapshot XRUN.
- Profil otomatis per UID atau DAC VID:PID; fallback aman saat ambigu.
- Backup/restore dalam kondisi nonaktif, emergency bypass, overlap check.
- Penguatan generation-safe readback; polling analyzer lebih ringan.
- DSP Lab C offline (true biquad/dynamic EQ, width, crossfeed, IR FIR, WAV CLI).
  **Belum terintegrasi live** ke Android AudioFlinger/HAL.
- Pengujian host dan kontrak/mock. Device acceptance belum dilakukan.

## LiveUI 1.3 — EQ Pro (pengembangan sebelumnya)

- WebUI Indonesia, live playback PCM/clock dan fallback audio policy.
- EQ native per sesi USB, presets, target PEQ projection, tuning cepat,
  balance, limiter, headroom, impor/ekspor JSON, A/B dan tes preamp.
- Core upstream 2.0.2 dipertahankan.

## Rencana setelah RC

1. Acceptance perangkat (root bridge, per-session DSP, MBC, 31 band,
   Visualizer, switch DAC/UID, recovery dan WebView).
2. Uji lintas ROM, pengukuran latency/CPU dan review keamanan.
3. Riset integrasi Android native custom effect yang reversible untuk
   true PEQ/IR/crossfeed/width. Tidak diklaim sudah tersedia.
