# Audio Studio — pemantauan, analyzer, mode dan profil

[← README](../README.md) · [Equalizer](EQUALIZER.md)

## Mode

| Mode | Tindakan |
|---|---|
| Pure / bypass | Melepas DSP/analyzer dan mematikan Smart Profile; tidak memaksa direct |
| Studio | Memuat profil netral ke editor |
| Audiophile | Memuat Dawn MS |
| Cinematic | Memuat profil karakter cinematic |
| Gaming | Memuat profil detail |
| Night | Memuat profil dengan MBC |
| Custom | Pertahankan konfigurasi editor |

Mode selain Pure perlu **Muat mode**, kemudian centang Aktifkan DSP dan
**Terapkan EQ**. Bila Smart Profile aktif, aturan yang cocok dapat
menggantikan profil dasar; matikan Smart Profile untuk A/B.

## Signal path

Alur observasi: aplikasi/sesi/UID → jalur Android → DSP native (readback) →
PCM/clock USB → DAC VID:PID. Beberapa data dapat tidak tersedia pada ROM.
Interpretasikan sesuai sumber:

| Bukti | Yang dapat disimpulkan |
|---|---|
| PCM playback RUNNING/DRAINING + hw_params | Rate/format/kanal PCM aktif pada kernel, saat dapat dibaca |
| Clock USB momentary | Estimasi clock endpoint saat playback, bukan format lengkap |
| Audio policy fallback | Konfigurasi/jalur Android, bukan konfirmasi clock atau bit depth fisik DAC |
| DSP readback | Parameter native yang dibaca kembali dari efek sesi; bukan pengukuran suara |
| XRUN | Snapshot endpoint yang berstatus XRUN saat dibaca; bukan akumulasi drop |

Riwayat jalur maksimum 20 entri di memori halaman. Tidak menyimpan histori
tersebut ke repository atau server. Kesamaan angka rate saja tidak
membuktikan sampel benar-benar bit-perfect.

## Analyzer

Aktifkan **Real-time analyzer** pada sesi mixer USB aktif. Memakai
`android.media.audiofx.Visualizer` bawaan ROM, bukan mikrofon:

- FFT 32 bucket log sampai 20 kHz (bucket kosong tidak digambar).
- Waveform mono 8-bit, 64 sampel.
- Waterfall sampai 48 frame; peak/RMS dBFS jika tersedia.
- Helper mengambil frame sekitar 3 kali/detik; polling ringan WebUI sekitar
  600 ms jika bridge lancar, telemetry penuh sekitar 2–4 detik.
- Puncak dekat 0 dBFS hanya peringatan level pada titik capture, bukan
  true-peak atau bukti clipping fisik.
- Capture bersifat opt-in, frame sementara, tidak merekam file audio atau
  mengirimnya ke network. Analyzer dapat tetap berjalan saat WebUI ditutup;
  matikan secara eksplisit atau restart perangkat.

Dukungan izin capture, AppOps dan SELinux tergantung ROM. Jangan memaksa
akses dengan mengubah SELinux ke permissive. Direct/exclusive tidak
ditargetkan. Tidak ada analyzer baru bila sesi valid tidak tersedia.

## Smart Profile

Maksimal 32 aturan disimpan pada state privat root. Urutan pemilihan:

1. UID aplikasi yang cocok.
2. Satu DAC dengan VID:PID teridentifikasi.
3. Profil dasar.

Jika lebih dari satu kartu USB ber-ID, atau ID tidak tersedia, aturan DAC
dilewati. UID bisa berubah setelah reinstall aplikasi atau dipakai oleh lebih
dari satu package. Smart Profile hanya berlaku ketika DSP diaktifkan.

Cara membuat aturan:

1. Atur EQ dan **Terapkan EQ**.
2. Putar musik lewat target aplikasi/DAC. Tekan Cek Studio.
3. Pilih target terdeteksi; **Cek nama aplikasi** opsional untuk memastikan UID.
4. **Simpan profil dasar ke target**; ini menyimpan konfigurasi root terakhir
   yang diterapkan, bukan perubahan editor yang belum dikirim.
5. Aktifkan Smart Profile, ganti aplikasi atau cabut-pasang DAC; verifikasi
   aturan terpilih dan readback aktual. Hapus aturan tidak terpakai melalui UI.

## Backup, diagnostik, pemulihan

Backup `hifi-studio-backup-v1` berisi konfigurasi dasar, aturan dan flag.
Restore mengganti aturan lama, memerlukan konfirmasi, dan selalu mematikan
DSP, analyzer, dan Smart Profile. Setelah restore, aktifkan secara manual.
Ekspor preset EQ terpisah untuk data lokal editor.

**Ekspor diagnostik** membuat snapshot teks/JSON tanpa raw FFT atau waveform;
tetap dapat berisi sesi, UID, DAC ID dan detail perangkat. Redaksi sebelum
berbagi. **Cek overlap modul** mengindikasikan file audio yang mungkin
bertumpang tindih, bukan bukti pasti adanya konflik. Doctor berasal dari core.
**Emergency bypass** menonaktifkan Studio dan menghentikan helper yang
dikenali; patch core tidak dibongkar.
