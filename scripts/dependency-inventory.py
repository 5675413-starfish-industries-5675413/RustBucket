"""Print locked dependency/license inventory and physical production-source lines."""
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    lock = json.loads((ROOT/'package-lock.json').read_text())
    npm = [{'path': path, 'name': item.get('name', path.rsplit('node_modules/', 1)[-1]),
            'version': item.get('version'), 'license': item.get('license'),
            'developmentOnly': item.get('dev', False), 'optional': item.get('optional', False)}
           for path, item in sorted(lock['packages'].items()) if 'node_modules/' in path and not item.get('link')]
    metadata = json.loads(subprocess.check_output(['cargo', 'metadata', '--locked', '--offline',
        '--format-version', '1'], cwd=ROOT, text=True))
    cargo = [{'name': p['name'], 'version': p['version'], 'license': p['license'], 'source': p['source']}
             for p in sorted(metadata['packages'], key=lambda p: (p['name'], p['version'])) if p['source']]
    sources = {}
    for variant, suffix in [('typescript', '*.ts'), ('rust', '*.rs')]:
        files = sorted((ROOT/'services'/variant/'src').rglob(suffix))
        sources[variant] = {'files': len(files), 'physicalLinesIncludingCommentsAndBlanks':
                           sum(len(p.read_text().splitlines()) for p in files)}
    output = {'scope': 'Lock-resolved packages, including build/dev/optional/platform dependencies; not deployed size',
        'projectLicense': 'Apache-2.0 (user selected; see LICENSE)',
        'npm': npm, 'cargo': cargo, 'counts': {'npmLockEntries': len(npm), 'cargoPackages': len(cargo)},
        'productionSource': sources,
        'lockSha256': {name: hashlib.sha256((ROOT/name).read_bytes()).hexdigest()
                       for name in ['package-lock.json', 'Cargo.lock']}}
    print(json.dumps(output, indent=2))


if __name__ == '__main__':
    main()
