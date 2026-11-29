# Equalizer USB · Studio — panduan lengkap

[← README](../README.md) · [Audio Studio](STUDIO.md)

## Cara kerja

Engine `DynamicsProcessing` bawaan Android dibuat untuk sesi mixer USB
yang aktif. Readback memeriksa parameter asli dan enable state sebelum status
`attached`. Editor adalah target kurva, bukan alat ukur respons IEM/DAC.
Direct/exclusive dan bit-perfect tidak diproses. Tidak ada efek global.

## Kontrol

| Kontrol | Rentang / fungsi |
|---|---|
| Graphic EQ | 10, 20 atau 31 band; gain −8 hingga +8 dB |
| 10 band | 31.5 Hz–16 kHz |
| 20 band | 31.5 Hz–20 kHz |
| 31 band | 20 Hz–20 kHz; ⅓ oktaf, tergantung ROM |
| Preamp | −18 hingga 0 dB; headroom otomatis memperhitungkan kedua kanal |
| Quick tuning | Sub-bass, bass, mid, treble, air ±6 dB; mengganti kurva |
| PEQ target | Maks. 20 Bell / Low shelf / High shelf / Notch, Fc, gain & Q; diproyeksikan ke band native |
| Trim stereo | Kiri & kanan independen ±6 dB per band; gabungan dibatasi ±8 dB aktual per kanal |
| Balance | −12 hingga +12 dB, cut-only; membutuhkan dua kanal |
| Limiter | Threshold −18 hingga −0.5 dBFS, ratio 1–20:1, attack 1–100 ms, release 20–1000 ms |
| MBC | 3 band (≤250 Hz, ≤3.5 kHz, ≤20 kHz), threshold −36 sampai −3 dBFS, ratio 1–8:1 |

MBC memakai knee 6 dB, attack 12/8/3 ms, release 160/120/80 ms, tanpa makeup
gain. High band bisa mengurangi treble keras; bukan de-esser presisi.
Limiter/headroom membantu mengurangi overload, bukan jaminan anti-clipping
di semua titik jalur atau true-peak. Selalu uji dengan volume rendah.

## Preset bawaan (18)

| Kelompok | Pilihan |
|---|---|
| Netral | Flat |
| Dawn MS | Reference, Vocal Forward, Sub Bass, Clarity, Relaxed |
| Karakter | Warm, Deep Bass, Punch, Air, Anti-fatigue |
| Genre | Acoustic, Rock, Pop, EDM / Hip-hop, Jazz |
| Penggunaan | Vocal/podcast, Gaming |

Preset adalah kurva awal subjektif, **bukan kalibrasi terukur** untuk unit IEM,
DAC, telinga, atau firmware tertentu. Dawn MS Reference memakai preamp awal
−4 dB; headroom aktual bisa lebih rendah. Mulai dari Flat atau Reference;
hindari boost ekstrem. Tidak ada anjuran mana yang pasti terbaik.

## Alur tuning dan uji

1. Putar musik di USB DAC via mixer Android dengan level rendah.
2. Pilih 20 band, preset atau kurva manual. Jika perlu, gunakan Fine tuning.
3. Centang **Aktifkan DSP saat musik diputar**, lalu **Terapkan EQ**.
4. Tunggu readback **DSP terpasang**, cek sesi, UID dan status. Jika 31 band
   ditolak, pakai 20/10. Matikan MBC/trim jika ROM tidak mendukung.
5. Matikan Smart Profile sebelum uji manual. **Bandingkan flat (A/B)**
   mempertahankan preamp efektif, tetapi level masih dapat berubah.
6. Tekan **Tes preamp −15 dB**. Volume seharusnya turun nyata; jangan
   menaikkan volume perangkat untuk mengompensasinya. Tekan lagi pada
   volume rendah untuk memulihkan profil, lalu verifikasi status lagi.

Jika kurva berubah tanpa menekan Terapkan, perubahan editor belum tentu
dikirim ke engine. Kurva target bukan readback respons frekuensi.
Reset semua mereset editor; terapkan bila ingin perubahan live.

## Impor dan ekspor

- Sampai 40 preset custom pada penyimpanan lokal WebUI; nama maksimal 64
  karakter. Ekspor JSON v3 untuk mempertahankan gain, trim, dynamics,
  limiter dan target filter; v1/v2 kompatibel untuk impor.
- Format Equalizer APO / AutoEQ contoh:

```text
Preamp: -4 dB
Filter 1: ON PK Fc 100 Hz Gain 2 dB Q 1.00
Filter 2: ON LS Fc 60 Hz Gain -1 dB Q 0.70
Filter 3: ON HS Fc 8000 Hz Gain -1 dB Q 0.70
Filter 4: ON NO Fc 6500 Hz Gain 0 dB Q 2.00
```

atau:

```text
GraphicEQ: 20 0; 100 2; 1000 0; 10000 -1; 20000 0
```

Jangan impor file sembarang tanpa melihat gain/preamp. Filter dihitung
sebagai target pada 48 kHz dan diproyeksikan ke pusat band native. Q yang
sempit bisa kehilangan detail. GraphicEQ ekspor adalah kurva bersama,
bukan backup lengkap stereo/dynamics. Gunakan JSON untuk konfigurasi utuh.

## Status yang mungkin muncul

- **off:** DSP tidak aktif pada konfigurasi dasar.
- **starting / stopping:** menunggu verifikasi/release.
- **waiting:** sesi mixer USB aktif belum dapat diidentifikasi.
- **attached:** readback native cocok pada sesi yang ditargetkan.
- **partial:** sebagian target terpasang; sesi lain gagal.
- **unsupported / error:** efek atau parameter ditolak, atau ada error.
- **stopped / stalled:** helper tidak berjalan atau heartbeat usang.

Lihat [troubleshooting](TROUBLESHOOTING.md). Status attached tidak membuktikan
respons akustik, keberhasilan DAC fisik atau mode bit-perfect.
