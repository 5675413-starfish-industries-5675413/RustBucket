"""Exercise the actual G4 CLI and independently reopen its synthetic database."""
import http.client
import json
import selectors
import sqlite3
import subprocess
import sys
import time
from pathlib import Path


def require(condition, detail):
    if not condition:
        raise RuntimeError(detail)


def exercise(status, output):
    output.mkdir(parents=True, exist_ok=False)
    state = output / "state"
    trace = []
    with (output / "events.jsonl").open("x") as log, subprocess.Popen(
        ["node", "dist/scripts/adopt-migration.js", "logs", str(status), str(state)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0,
    ) as child, selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)

        def wait(event):
            deadline = time.monotonic() + 60
            while selector.select(max(0, deadline - time.monotonic())):
                line = child.stdout.readline()
                require(line, "Bridge exited early")
                log.write(line.decode())
                log.flush()
                item = json.loads(line)
                trace.append(item)
                if item["event"] == event:
                    return item
            raise TimeoutError(event)

        def switch(command, expected):
            child.stdin.write((command + "\n").encode())
            item = wait("status")
            require(item["owner"] == expected and not item["fallback"], item)

        def request(owner, method, code, events=None):
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
            try:
                payload = json.dumps({"events": events}) if events else None
                connection.request(method, "/v1/logs", payload, {"Content-Type": "application/json"})
                response = connection.getresponse()
                body = json.loads(response.read())
                require(response.status == code, (response.status, body))
                require(response.getheader("x-rustbucket-owner") == owner, owner)
                require(response.getheader("x-rustbucket-fallback") == "false", owner)
                return body
            finally:
                connection.close()

        rows = [{"id": f"g4-{i}", "timestamp": f"1970-01-01T00:00:00.00{i}Z",
                 "service": "migration", "level": "info", "message": f"café {i}"}
                for i in range(4)]
        try:
            ready = wait("listening")
            port = ready["port"]
            require(ready["owner"] == "original", ready)
            for i, owner in enumerate(["original", "candidate", "original"]):
                if i:
                    switch("enable" if i == 1 else "disable", owner)
                    require(request(owner, "GET", 200)["events"] == rows[:i][::-1], "handoff")
                require(request(owner, "POST", 201, [rows[i]]) == {"accepted": 1}, "commit")
                if i == 1:
                    require(request(owner, "POST", 409, [rows[3], rows[0]])["error"]["code"]
                            == "duplicate_event_id", "atomic rejection")
            require(request("original", "GET", 200)["events"] == rows[:3][::-1], "rollback")
            child.stdin.write(b"quit\n")
            wait("closed")
            require(child.wait(timeout=10) == 0, "bridge shutdown")
        finally:
            child.stdin.close()
            if child.poll() is None:
                try:
                    child.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    child.terminate()
                    child.wait(timeout=10)
    require(not (state / ".rustbucket-owner").exists(), "lock was retained")
    with sqlite3.connect((state / "events.db").resolve().as_uri() + "?mode=ro", uri=True) as db:
        require(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "integrity")
        stored = db.execute("SELECT id, timestamp_ms, service, level, message FROM logs ORDER BY id").fetchall()
        require(stored == [(r["id"], i, r["service"], r["level"], r["message"])
                           for i, r in enumerate(rows[:3])], stored)
    dispatched = [e["id"] for e in trace if e["event"] == "dispatch"]
    require(dispatched == list(range(1, 8)), dispatched)
    require([e["id"] for e in trace if e["event"] == "response"] == dispatched, "responses")
    summary = {"adoption": "passed", "gate": ready["gate"], "requests": len(dispatched),
               "persisted": stored, "owners": ["original", "candidate", "original"]}
    (output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary))


if __name__ == "__main__":
    exercise(Path(sys.argv[1]), Path(sys.argv[2]))
