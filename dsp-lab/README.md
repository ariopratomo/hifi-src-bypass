# DSP Lab — reference DSP portable (offline only)

[← README](../README.md) · [Build](../docs/BUILD.md)

**Tidak terdaftar pada Android AudioFlinger/HAL dan tidak dipakai WebUI
live.** Live EQ menggunakan DynamicsProcessing milik ROM. Source C ini
mengukur algoritma offline di Linux/x86-64, bukan ABI audio Android.
Jangan menyalin binary host ke /system atau /vendor.

## Build dan contoh penggunaan Linux

Dari direktori dsp-lab/; gunakan C11 dan libm.

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror dsp.c wavlab.c -lm -o hifi-dsp-lab
cc -std=c11 -O2 -Wall -Wextra -Werror dsp.c test.c -lm -o dsp-test
./dsp-test
./hifi-dsp-lab input.wav tuned.wav --preamp -6 --peq both PK 1000 3 1 --dynamic 6500 2 -24 4 6 3 80 --width .9 --crossfeed .2
```

Gunakan input WAV PCM16 pendek, dan path output baru yang belum ada.
Evaluasi file hasil pada volume rendah. Perintah ini tidak mengubah
pengaturan Android atau DAC. Untuk syntax/opsi lengkap, lihat wavlab.c.

## Implementasi

- Biquad peak, low/high shelf, notch, high/low pass, band pass.
  Channel mask L/R/both.
- Linked dynamic PEQ dengan detektor band-pass, attack/release dan
  attenuasi dibatasi; contoh 6500 Hz merupakan target de-esser.
- Mid-side stereo width dan crossfeed low-pass; tidak menambah reverb.
- Impulse response PCM16 mono/stereo dengan sample rate yang sama
  (hingga 2048 tap, direct FIR); normalisasi memakai max L1 norm
  untuk membantu menghindari penguatan semata-mata akibat convolution.
- Input PCM16 maksimal 120 detik; output stereo PCM16; output tidak
  boleh sudah ada. Meter pre-quantization peak/RMS dan jumlah frame
  clipped; bukan true-peak. FIR tail dipotong sepanjang input.

## Status

Tes sine/impulse, channel independen, notch, width, crossfeed, FIR dan
linked dynamic EQ lulus pada host. WAV CLI pernah diuji dengan fixture
PCM16; ASan/UBSan sebelumnya lulus tanpa leak detector karena batas
ptrace host. Kompilasi Android ARM64, efek live, latency/CPU realtime,
registrasi HIDL/AIDL, SELinux dan uji perangkat belum dilakukan.

Untuk membuat efek kustom Android live diperlukan toolchain NDK, exact
effect ABI/glue sesuai ROM, registrasi dan lifecycle efek yang reversible,
pengukuran realtime, serta pengujian device. RC ini tidak mengubah
audio_effects.xml atau memuat library DSP Lab. Tidak ada sakelar palsu
untuk fitur offline tersebut.
