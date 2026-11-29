# Build dan verifikasi

[← README](../README.md) · [Arsitektur](ARCHITECTURE.md) · [Audit keamanan](SECURITY.md)

Perintah berikut diasumsikan dijalankan dari root checkout yang berisi
`module.prop`, `webroot/`, `bin/`, `payload/`. Perbedaannya dengan
archive source biasa: ZIP instalasi harus berisi `module.prop` di root,
bukan direktori repo pembungkus.

## Source dan toolchain

- Core upstream pinned v2.0.2 dengan hardening Security R1; jangan
  mengganti binary/script core tanpa alasan dan uji perangkat. Dokumen
  asli (historis) tersedia di root.
- WebUI vanilla HTML/CSS/JS; tidak perlu Node runtime di Android.
- Source Java helper memakai reflection untuk API Android. Kompilasi class
  Java 8, kemudian convert dengan Android DX (RC memakai dx 1.13).
  Android JDK/toolchain harus berasal dari sumber tepercaya; tidak dibundel.
- DSP Lab membutuhkan C compiler, C11 dan libm pada host Linux.
  Output host bukan library Android. Tidak menyalin binary host ke modul.
- `payload/tinyalsa_min.c` adalah source historis fallback mixer ARM64.
  Jangan menambahkan binary kembali tanpa toolchain tepercaya, review,
  build terverifikasi dan pengujian perangkat. Security R1 tidak membundel
  binary native tersebut, termasuk pada Doctor.
- Gunakan LF (bukan CRLF) untuk shell/awk.

## Membangun DEX helper

Gunakan JDK dengan `javac` dan DX jar yang kompatibel. Contoh Linux:

```sh
set -eu
TMP=$(mktemp -d)
mkdir -p "$TMP/src/hifi/eq" "$TMP/classes"
cp webroot/eq-engine-src.java.txt "$TMP/src/hifi/eq/Main.java"
cp webroot/studio-engine-src.java.txt "$TMP/src/hifi/eq/Studio.java"
javac -source 8 -target 8 -d "$TMP/classes" \
  "$TMP/src/hifi/eq/Main.java" "$TMP/src/hifi/eq/Studio.java"
# Set DX_JAR ke file Android dx.jar yang kompatibel (mis. dx 1.13).
java -cp "$DX_JAR" com.android.dx.command.Main --dex \
  --output="$TMP/eq-engine.jar" "$TMP/classes"
unzip -t "$TMP/eq-engine.jar"
unzip -l "$TMP/eq-engine.jar"
# Ganti artifact hanya setelah build dan pemeriksaan classes.dex berhasil.
cp "$TMP/eq-engine.jar" webroot/eq-engine.jar
```

JAR hasil harus memuat `classes.dex`. Gunakan toolchain yang sama untuk
membandingkan hasil; versi toolchain, timestamp dan metadata dapat mengubah
hash ZIP/JAR. Source Java dan JAR existing tidak diubah oleh Security R1. JAR lulus
CRC; compiler Java tidak tersedia saat verifikasi, jadi tidak diklaim
sebagai build ulang JAR/DEX.

## Verifikasi host

```sh
for js in webroot/app.js webroot/eq-ui.js webroot/studio-ui.js; do
  node --check "$js" || exit 1
done
for s in action.sh customize.sh post-fs-data.sh service.sh uninstall.sh \
  bin/hifi bin/probe192.sh webroot/eqctl.sh webroot/live-probe.sh; do
  sh -n "$s" || exit 1
done
unzip -t webroot/eq-engine.jar
python3 security-tests/test_hardening.py
cc -std=c11 -Wall -Wextra -fsyntax-only payload/tinyalsa_min.c
TMP=$(mktemp -d)
cc -std=c11 -O2 -Wall -Wextra -Werror dsp-lab/dsp.c dsp-lab/test.c \
  -lm -o "$TMP/dsp-test"
"$TMP/dsp-test"
cc -std=c11 -O2 -Wall -Wextra -Werror dsp-lab/dsp.c dsp-lab/wavlab.c \
  -lm -o "$TMP/hifi-dsp-lab"
```

GPU, Android SDK/emulator atau ADB tidak diperlukan untuk pemeriksaan host
ini, tetapi pengujian live memerlukan device yang benar. Hasil mock Java,
UI dan controller pada [TEST-STATUS](../TEST-STATUS.md) adalah bukti host,
bukan hasil injeksi Android. Harness pengembangan/mock internal terpisah
dari ZIP instalasi ini; DSP Lab test dan harness keamanan sintetis ikut
paket. Pemeriksaan sintaks source mixer di host bukan build ARM64 atau
verifikasi kesetaraan binary upstream.

## ZIP instalasi

Dari root checkout, siapkan archive di luar checkout. Gunakan pengelola ZIP
yang mempertahankan file mode; jangan memasukkan cache, .git, log pribadi,
IDE config, artifact build, token atau ZIP lain. Contoh bash:

```sh
OUT="$(pwd)/../HiFi-SRC-Bypass-v2.0.2-AudioStudio-2.0-RC-ID-security-r1.zip"
test ! -e "$OUT" || { echo 'Gunakan nama ZIP baru'; exit 1; }
zip -r -q "$OUT" module.prop action.sh customize.sh post-fs-data.sh \
  service.sh uninstall.sh META-INF bin payload webroot out dsp-lab docs security-tests \
  README.md README.upstream.zh-CN.md CHANGELOG.md TEST-STATUS.md \
  .gitattributes .gitignore
unzip -t "$OUT"
unzip -Z1 "$OUT" | head -30
sha256sum "$OUT"
```

Pastikan `module.prop` dan installer ada di root ZIP, `webroot/eq-engine.jar`
ada, `bin/tinymix_min` tidak ada, tidak ada log/test dump pribadi, dan SHA-256 sesuai rilis yang akan
dibagikan. Uji host lalu ikuti acceptance perangkat; tidak menandai
production/stable hanya karena ZIP valid.
