"""Run the README API flow and sequential TS -> Rust -> TS restart on a fresh DB."""
import json
import os
import signal
import sqlite3
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVENT = {'id': 'demo-001', 'timestamp': '2026-11-13T12:00:00Z',
         'service': 'checkout', 'level': 'info', 'message': 'Synthetic example'}


def request(port, route, body=None):
    req = urllib.request.Request(f'http://127.0.0.1:{port}{route}',
        data=None if body is None else json.dumps(body).encode(),
        headers={'Content-Type': 'application/json'})
    try:
        response = urllib.request.urlopen(req, timeout=5)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, json.load(response)


def main():
    with tempfile.TemporaryDirectory(prefix='rustbucket-demo-') as temp:
        root = Path(temp); database = root/'logs.db'
        for index, variant in enumerate(['typescript', 'rust', 'typescript']):
            command = ['node', str(ROOT/'services/typescript/dist/main.js')] if variant == 'typescript' else [str(ROOT/'target/release/rustbucket')]
            log = root/f'{index}-{variant}.log'
            with log.open('w') as output:
                child = subprocess.Popen(command, cwd=ROOT,
                    env={**os.environ, 'DB_PATH': str(database), 'PORT': '0'},
                    stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
                try:
                    deadline = time.monotonic()+15; port = None
                    while time.monotonic()<deadline:
                        if child.poll() is not None:
                            raise RuntimeError(f'{variant} startup failed: '+log.read_text())
                        for line in log.read_text().splitlines():
                            try:
                                event = json.loads(line)
                            except json.JSONDecodeError:
                                continue
                            if event.get('event') == 'ready':
                                port = event['port']; break
                        if port is not None:
                            break
                        time.sleep(0.02)
                    if port is None:
                        raise RuntimeError(f'{variant} readiness deadline exceeded')
                    assert request(port, '/health') == (200, {'status': 'ok'})
                    status, body = request(port, '/v1/logs', {'events': [EVENT]})
                    if index == 0:
                        assert (status, body) == (201, {'accepted': 1}), (status, body)
                    else:
                        assert status == 409 and body['error']['code'] == 'duplicate_event_id', (status, body)
                    expected = dict(EVENT, timestamp='2026-11-13T12:00:00.000Z')
                    assert request(port, '/v1/logs?service=checkout&limit=10') == (200, {'events': [expected]})
                    child.send_signal(signal.SIGTERM)
                    assert child.wait(timeout=15) == 0
                finally:
                    if child.poll() is None:
                        os.killpg(child.pid, signal.SIGKILL); child.wait(timeout=5)
            with sqlite3.connect(database.as_uri()+'?mode=ro', uri=True) as db:
                assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                assert db.execute('SELECT id,message FROM logs').fetchall() == [('demo-001', 'Synthetic example')]
            print(json.dumps({'variant': variant, 'step': index+1, 'health': 'pass',
                              'post': 'committed' if index == 0 else 'duplicate-rejected',
                              'read': 'exact', 'shutdown': 'clean', 'independentPersistence': 'pass'}))


if __name__ == '__main__':
    main()
