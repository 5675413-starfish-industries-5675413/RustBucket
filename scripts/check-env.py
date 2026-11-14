"""Print actual prerequisites; fail instead of silently skipping missing tools."""
import json
import platform
import subprocess
from pathlib import Path

pins = {"node": "v26.13.1", "npm": "11.20.0", "rustc": "1.100.0", "cargo": "1.100.0", "k6": "v2.4.0"}
report = {"platform": platform.platform(), "machine": platform.machine(), "tools": {}}
failed = False
for tool, args in {"node": ["--version"], "npm": ["--version"], "rustc": ["--version", "--verbose"], "cargo": ["--version"], "k6": ["version"], "python3": ["--version"], "sqlite3": ["--version"]}.items():
    try:
        result = subprocess.run([tool, *args], capture_output=True, text=True, timeout=20)
        value = (result.stdout + result.stderr).strip()
        ok = result.returncode == 0 and (tool not in pins or pins[tool] in value.splitlines()[0])
    except (OSError, subprocess.TimeoutExpired) as exc:
        value, ok = str(exc), False
    failed |= not ok
    report["tools"][tool] = {"output": value, "ok": ok, "expected": pins.get(tool)}
print(json.dumps(report, indent=2))
raise SystemExit(1 if failed else 0)
