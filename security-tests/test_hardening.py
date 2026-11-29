"""Host-only regression for privileged parser/report/probe boundaries.

Uses isolated fixtures, stubs system commands, never calls apply, restore,
uninstall, mount, or the bundled native mixer.
"""
from pathlib import Path
import json
import os
import stat
import subprocess
import tempfile

MODULE = Path(__file__).resolve().parent.parent

def main():
    with tempfile.TemporaryDirectory(prefix="hifi-security-") as tmp:
        root = Path(tmp)
        state = root / "state"
        state.mkdir()
        (state / "targets.lst").touch()
        fake = root / "root"
        fake.mkdir()
        asound = root / "asound"
        asound.mkdir()
        mounts = root / "mounts"
        mounts.touch()
        stub = root / "bin"
        stub.mkdir()
        for name in ("getprop", "dumpsys", "getenforce", "tinymix", "logcat"):
            p = stub / name
            p.write_text("#!/bin/sh\nexit 0\n")
            p.chmod(0o755)
        env = dict(os.environ, PATH=f"{stub}:{os.environ['PATH']}",
                   HIFI_STATE_DIR=str(state), HIFI_FAKE_ROOT=str(fake),
                   HIFI_FAKE_ASOUND=str(asound), HIFI_FAKE_MOUNTS=str(mounts),
                   HIFI_PROBE_SECTION="core", MODDIR=str(MODULE))
        def run(*args, expected=0, script="bin/hifi"):
            r = subprocess.run(["sh", str(MODULE / script), *args],
                               text=True, capture_output=True, env=env, timeout=30)
            assert r.returncode == expected, (args, r.returncode, r.stdout[-1000:], r.stderr[-1000:])
            return r.stdout.strip()

        sentinel = root / "executed"
        config = state / "config.conf"
        # Harmless canary: a configuration line should never be executed.
        config.write_text("MIXER_RATE=44100\nMAX_RATE=192000\nBIT_DEPTH=24\n"
                          "ENABLED=0\nRESTART=0\nHAL_PATCH=0\n"
                          "SPK_RATE=auto\nPA_GAIN=\nPA_BOOST=reset\n"
                          f"UNEXPECTED=$(touch '{sentinel}')\n"
                          f"SPK_LOUD=$(touch '{sentinel}')\n"
                          "VOL_UNLOCK=0\n")
        data = json.loads(run("json"))
        assert not sentinel.exists(), "configuration executed shell code"
        assert data["mixer_rate"] == 44100 and data["max_rate"] == 192000
        assert data["bit_depth"] == 24 and data["enabled"] == 0
        assert data["hifi_rate"] == "auto" and data["spk_rate"] == "auto"
        run("set", "max", "96000")
        saved = config.read_text()
        assert "MAX_RATE=96000\n" in saved and "RESTART=0\n" in saved
        assert "UNEXPECTED=" not in saved and "$(" not in saved
        assert stat.S_IMODE(config.stat().st_mode) == 0o600
        assert stat.S_IMODE(state.stat().st_mode) == 0o700
        # CRLF, no final newline, malformed flags fail closed.
        config.write_bytes(b"MIXER_RATE=48000\r\nENABLED=invalid\r\nRESTART=0\r\nMAX_RATE=176400")
        data = json.loads(run("json"))
        assert data["enabled"] == 0 and data["max_rate"] == 176400

        assert run("boot-config") == "0:16"
        config.write_bytes(b"ENABLED=1\nSPK_DSP_BITS=24\nENABLED=0\r\nSPK_DSP_BITS=32")
        assert run("boot-config") == "0:32"

        # Legacy migration must use the same data-only parser.
        legacy = fake / "data/adb/op13_hifi"
        legacy.mkdir(parents=True)
        (legacy / "config.conf").write_text(
            "MIXER_RATE=44100\nMAX_RATE=176400\nENABLED=0\nRESTART=0\n"
            f"UNKNOWN=$(touch '{sentinel}')\n"
        )
        config.unlink()
        run("migrate", expected=1)  # upstream uses 1 to mean migrated
        assert not sentinel.exists()
        assert "MAX_RATE=176400\n" in config.read_text()
        assert "RESTART=0\n" in config.read_text()

        target = root / "canary"
        target.write_text("untouched")
        config.unlink()
        config.symlink_to(target)
        run("json", expected=1)
        run("boot-config", expected=1)
        run(script="bin/probe192.sh", expected=1)
        assert target.read_text() == "untouched"
        r = subprocess.run(["sh", str(MODULE / "bin/hifi"), "set", "max", "96000"],
                           capture_output=True, text=True, env=env, timeout=30)
        assert r.returncode != 0, r.stdout
        assert config.is_symlink() and target.read_text() == "untouched"
        config.unlink()
        config.write_text("ENABLED=0\nRESTART=0\n")
        diag = state / "diagnostics"
        diag.mkdir(mode=0o700)
        report = diag / "report.txt"
        report.symlink_to(target)
        run("report", expected=1)
        assert target.read_text() == "untouched" and report.is_symlink()
        report.unlink()
        assert run("report").splitlines()[-1] == str(report)
        assert report.is_file() and stat.S_IMODE(report.stat().st_mode) == 0o600
        assert stat.S_IMODE(diag.stat().st_mode) == 0o700
        assert "device report" in report.read_text()
        boot = diag / "report-boot.txt"
        assert run("report", "boot").splitlines()[-1] == str(boot)
        assert boot.is_file() and stat.S_IMODE(boot.stat().st_mode) == 0o600
        run("report", str(target), expected=1)
        assert target.read_text() == "untouched"
        assert not list(diag.glob(".report.*"))
        # Refuse a redirected diagnostics directory rather than writing through it.
        report.unlink()
        boot.unlink()
        diag.rmdir()
        diag.symlink_to(root, target_is_directory=True)
        run("report", expected=1)
        assert not (root / "report.txt").exists()
        diag.unlink()

        out = run(script="bin/probe192.sh")
        assert "[1]" in out and "[7]" in out
        assert not list(state.glob(".probe.*")), "probe scratch not cleaned"
        assert not (state / "portmap.txt").exists(), "shared scratch survived"
        # Mixer names are untrusted data. A standard mono WSA prefix must
        # still be detected, while an unsafe name is rejected without eval.
        mixer = root / "mixer.txt"
        mixer.write_text("233\tWSA2_RX0 Digital Volume\t84\n"
                         f"999\tWSA$(touch '{sentinel}')_RX0 Digital Volume\t84\n")
        (stub / "tinymix").write_text(
            '#!/bin/sh\ncase "$#" in\n0) cat "$MIXER_FIXTURE";;\n'
            '1) awk -F "\\t" -v id="$1" \'$1==id\' "$MIXER_FIXTURE";;\n'
            '*) exit 99;;\nesac\n'
        )
        env["MIXER_FIXTURE"] = str(mixer)
        result = run("pa", "status")
        assert "Qualcomm" in result and "WSA2" in result, result
        assert not sentinel.exists(), "mixer data executed shell code"
    print("Hardening PASS: inert config/migration, CRLF, valid values, atomic mode-0600 config, symlink refusal, private reports, path rejection, probe cleanup, safe WSA detection.")

if __name__ == "__main__":
    main()
