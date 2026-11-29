# Arsitektur dan batas keamanan

[← README](../README.md) · [Build](BUILD.md) · [Status pengujian](../TEST-STATUS.md) · [Audit keamanan](SECURITY.md)

## Komponen

```text
WebUI (index.html, app.js, eq-ui.js, studio-ui.js)
  ├─ root bridge → bin/hifi → core upstream (systemless)
  ├─ root bridge → live-probe.sh → /proc/asound, fallback audio_policy
  └─ root bridge → eqctl.sh → state privat root + app_process
                                 ├─ Main: sesi USB & DynamicsProcessing
                                 └─ Studio: profil, route, Visualizer
DSP Lab C (offline) ── tidak terhubung ke AudioFlinger/HAL
```

Base pinned: upstream tag `v2.0.2`, commit
`8bee5f32d4fbecbcc450209b9e5b08d804dcb221`. Security R1 mengubah
batas input dan file state pada installer, boot scripts, controller, Doctor
dan cleanup; payload patch XML/HAL/volume, identitas teknis module.prop
dan gambar upstream dipertahankan. Nama tampilan dan deskripsi module.prop
dilokalkan pada revisi branding. Fallback native `bin/tinymix_min` dikeluarkan;
source C historis tetap tersedia. Smart PA memakai tinymix ROM bila ada.
Studio bukan replacement HAL. Root bridge dibutuhkan, sehingga jangan
menganggap WebUI atau modul root sebagai aplikasi biasa tanpa hak istimewa.

## Source dan state

| Path | Peran |
|---|---|
| `webroot/eqctl.sh` | validasi config, lock, staging, launch helper, readback, rules, recovery |
| `webroot/eq-engine.jar` | DEX helper (bukan APK) |
| `webroot/eq-engine-src.java.txt` | source Main (runtime reflection API ROM) |
| `webroot/studio-engine-src.java.txt` | source Studio (rules, analyzer, routes) |
| `webroot/live-probe.sh`, `live-policy.awk` | telemetry read-only |
| `webroot/eq-ui.js`, `studio-ui.js` | editor, UI state, commands, parser |
| `dsp-lab/` | source dan pengujian DSP offline |
| `/data/adb/hifi_src_bypass/` | direktori state core privat 0700; config data-only 0600 |
| `/data/adb/hifi_src_bypass/diagnostics/` | report privat 0600, termasuk report boot; direktori 0700 |
| `/data/adb/hifi_src_bypass/.probe.*` | scratch Doctor unik per run (0700), dihapus saat selesai normal/sinyal tertangani |
| `/data/adb/hifi_src_bypass/eq/` | state privat root dan helper |
| WebUI localStorage | preset/editor/appearance lokal |

State Studio memakai umask 077, direktori 0700 dan config/rules via validasi
saat dibaca/tulis. Helper distage sebagai JAR 0444, memakai PID terverifikasi
untuk recovery. File tertentu ditulis atomik. Generation/revision memblokir
status/route/capture lama setelah config/rule berganti. Heartbeat harus
segar. Ini mengurangi risiko salah reporting; bukan jaminan keamanan
terhadap proses lain yang sudah memiliki root.

## Batas kepercayaan

- Tidak ada modifikasi SELinux, effect registration global, custom live
  library atau boot hook tambahan oleh Studio.
- Tidak ada akses mikrofon atau upload audio dari analyzer. FFT/waveform
  berada di state sementara lokal; backup/diagnostik tidak berisi frame raw.
- Config core dan migrasi memakai daftar key/nilai yang eksplisit; late-start
  memakai parser yang sama. Report tidak menerima path arbitrer; file baru
  ditulis ke direktori privat dan dipindah atomik.
- Data diagnostik tetap dapat mengungkap UID, aplikasi, DAC, route dan log.
  Review/redaksi sebelum mempublikasikan apa pun.
- Studio melepas efek ketika sesi tidak valid atau verifikasi gagal;
  dukungan API/readback Android nyata masih harus diuji.
- Core upstream beroperasi dengan root dan bind mount. Kesalahan/konflik
  dapat menyebabkan no audio, ketidakstabilan atau boot bermasalah.
  Jangan mem-flash RC tanpa recovery yang siap.
- Ada review statis terfokus dan tes regresi keamanan host (Security R1),
  bukan audit keamanan menyeluruh, pentest, jaminan bebas malware atau
  pengujian semua ROM. Verifikasi source, commit dan hash ZIP
  sebelum memasang; jangan pakai archive dari pihak tak tepercaya.
