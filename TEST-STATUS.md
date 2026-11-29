# Audio Studio 2.0 RC — status pengujian dan acceptance

[← README](README.md) · [Build](docs/BUILD.md) · [Rollback](docs/INSTALL.md)

**Status: release candidate, bukan production release.**
Berbasis core upstream 2.0.2 dengan Security R1; algoritma patch tetap
sama. Tidak ada boot hook tambahan, driver efek kustom, registrasi efek
global, atau perubahan SELinux.

## Matriks hasil

| Fitur | Bukti | Status |
|---|---|---|
| 10/20/31 band, config v1/v2/v3 | Mock/kontrak Java, validasi shell dan DOM mock | Host PASS; ROM belum diuji |
| Stereo L/R, MBC native | Mock channel/MBC readback; mismatch ditolak | Host PASS; ROM belum diuji |
| Smart Profile | Mock Java dan shell rule save/delete/restore; fallback DAC ambigu | Host PASS; perangkat belum diuji |
| Analyzer | Mock Visualizer: FFT, peak/RMS, missing bins dan release | Host PASS; izin/capture nyata belum diuji |
| Fast analyzer poll | Mock bridge; telemetry lama dipertahankan saat light read; gagal → full poll | Host PASS; performa bridge belum diuji |
| Signal path/history/XRUN | Fixture parser policy/probe dan DOM mock | Host PASS; route hardware belum diuji |
| Generation-safe status | Isolated shell harness: revision/capture lama ditolak | Host PASS; shell Android belum diuji |
| Recovery | State terisolasi, PID helper mock; restore selalu nonaktif | Host PASS; release audio aktual belum diuji |
| WebUI EQ/Studio | Node DOM mock: preset, JSON/APO, mode, A/B, rules, recovery, error/stale | Host PASS; tampilan WebView belum diuji |
| Legacy live telemetry | Regression JS dan fixture parser/probe | Host PASS |
| DSP Lab C | Sine/impulse: +6 dB kiri, notch, width, crossfeed, FIR, dynamic EQ; ASan/UBSan sebelumnya | Offline host PASS |
| DSP Lab WAV CLI | Fixture stereo PCM16: perbedaan gain kiri +6 dB vs kanan | Offline host PASS sebelumnya |
| Parser root, migrasi, report, Doctor, mixer name | Canary config/migrasi, symlink, izin, scratch, nama WSA, canonical boot config | Host PASS; ROM belum diuji |
| Fallback native mixer | Binary upstream dihapus; syntax check source C; belum rebuild ARM64 | Tidak dieksekusi/dibundel; tinymix ROM diperlukan |
| Native custom DSP live | Belum ada effect ABI/registrasi Android | **Belum diimplementasi live** |
| Actual S20 FE / LineageOS + USB DAC | Device ADB tidak tersedia; Android WebView nyata belum diuji | **NOT RUN** |

## Verifikasi Security R1 (30 November 2026, WIB)

- Canary benign pada config upstream sebelum perbaikan terbukti dijalankan
  saat dibaca. Setelah hardening, config dan migrasi tidak mengeksekusi
  canary. Nilai valid, CRLF, akhir file tanpa newline, duplicate key,
  preferensi restart dan canonical boot config teruji.
- Symlink config/diagnostics/report ditolak; mode state/report/config,
  penulisan atomik, tujuan report non-arbitrer dan cleanup Doctor teruji.
- Nama mixer WSA valid terdeteksi; nama tidak valid tidak dieksekusi.
- Sintaks shell dan JS, EQ/Studio/live Node mock, controller Python,
  fixture policy/probe, Java test class sebelumnya, DSP Lab C test
  dan JAR CRC lulus pada host. Tidak ada build ulang DEX.
- Source mixer C lulus syntax-only check host. ARM64 toolchain tidak
  tersedia; binary upstream sengaja tidak dikirim, dan fallback execution
  dihapus dari controller dan Doctor. Tidak ada uji Smart PA fisik.
- Harness sintetis `python3 security-tests/test_hardening.py` ikut ZIP.
  Tidak menjalankan mount/unmount, root Android, atau kode native.
  Boot timing, restore fisik, respons mixer dan Android SELinux tetap
  memerlukan acceptance perangkat.
- Lihat [catatan audit dan threat model](docs/SECURITY.md); hasil bukan
  sertifikasi bebas malware atau pentest menyeluruh.

## Verifikasi revisi dokumentasi sebelumnya (30 November 2026, WIB)

Run ulang tanpa perubahan pada kode runtime:

- Node: tes EQ UI, Studio UI, light poll; seluruhnya exit 0.
- Python: integrasi shell controller dengan state dan proses fixture
  terisolasi; exit 0.
- Java: ulang jalankan class test MainTest dan StudioTest yang telah
  dikompilasi sebelumnya; keduanya PASS (mock, bukan Android). JDK compiler
  tidak tersedia saat revisi ini, sehingga tidak mengulang kompilasi DEX.
- Sintaks tiga JS dan script shell utama/Studio; semua exit 0.
- Integritas JAR: `classes.dex` dan manifest lulus CRC.
- Kompilasi C11 `-O2 -Wall -Wextra -Werror`, DSP Lab test lulus;
  WAV CLI dapat dikompilasi. Pengujian sanitizer/WAV fixture tercatat
  pada pengembangan RC sebelumnya, bukan dijalankan ulang saat revisi docs.

Pada revisi dokumentasi sebelumnya, source runtime tidak diganti.
Host tests tidak menggantikan device acceptance;
mock Java/controller tidak membuktikan pemasangan efek di Android nyata.
Tidak ada audit keamanan formal/pentest. Harness mock internal tidak ikut
ZIP instalasi; source DSP Lab test ikut paket.

## Acceptance on-device sebelum menandai stable

Catat Android/ROM, root manager, model DAC, rate/format, dan status core.
Jalankan tiap langkah pada volume rendah dan punya recovery siap.

| Langkah | Kriteria penerimaan |
|---|---|
| Upgrade, reboot | Boot normal, core status wajar, playback normal, Studio nonaktif; config/report privat dan boot self-heal sesuai config |
| Jalur USB mixer | PCM/policy tidak dilabeli keliru, status aktif/idle berubah dengan playback |
| 20 band EQ | Sesi/UID/rate benar, readback valid, tes −15 dB terdengar turun, restore berhasil |
| A/B | Smart Profile off, tidak ada lonjakan ekstrem, konfigurasi sebelumnya pulih |
| Mode direct/exclusive | DSP tidak terpasang pada route yang dikecualikan |
| 31 band, trim L/R, MBC | Uji satu per satu; didukung dan terbaca balik atau ditolak dengan jelas, fallback 20/10 |
| Analyzer | Opt-in, FFT/wave berubah saat musik; clear ketika off; tidak mengganggu playback; no mic |
| Smart Profile | Aturan UID dan DAC diterapkan sesuai prioritas; multi DAC ambigu tidak memilih acak |
| Reconnect/DAC/app switch | Efek sesi lama dilepas, target baru diverifikasi; tidak memakai status usang |
| Backup/restore | Aturan terganti sesuai JSON; DSP/analyzer/auto tetap off |
| Emergency bypass | DSP/analyzer mati, core tetap berjalan, playback normal |
| Reboot kedua | Helper tidak auto-start; konfigurasi tersimpan dan hanya aktif setelah opt-in |
| Restore core, disable/uninstall | Mount/state core pulih sesuai upstream, reboot normal, tanpa cleanup wildcard file tmp |
| Smart PA | tinymix ROM tersedia dan kontrol didukung, atau fitur gagal/skip dengan aman tanpa fallback binary |
| WebView | UI responsif, kontrol/keyboard sentuh, error bridge dan status jelas |
| Kinerja | Catat CPU/latency/battery dan stutter selama sesi nyata; evaluasi sebelum stable |

Jika ada suara pecah, no audio, level abnormal, boot bermasalah atau efek
tidak bisa dilepas, hentikan dan rollback. Jangan mengejar pass dengan
mengubah SELinux atau memaksa audio route.
