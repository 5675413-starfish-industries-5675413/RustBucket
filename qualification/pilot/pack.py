"""Build a private offline pilot from an already verified RustBucket release."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / 'qualification/pilot'
BINDING = ROOT / 'distribution/binding'
EXCLUDED = {
    'libloading-0.8.9/tests/nagisa32.dll': '5c69b2bd9c8a6ad04165c221075fc9fade1dd66ca697399ace528a5a62328e36',
    'libloading-0.8.9/tests/nagisa64.dll': 'e20b95e3036f3289421abd100760874d4f455afd33c3b5b64fec56b191f7d477',
}


def require(value, reason):
    if not value:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return (json.dumps(obj, sort_keys=True, indent=2) + '\n').encode()


def read(path):
    return json.loads(path.read_bytes())


def packages(release):
    pins = read(ROOT / 'docs/evidence/migration-sequence-v1-gate.json')['artifacts']
    package = read(ROOT / 'distribution/package.json')
    version = package['version']
    name = f'rustbucket-migration-{version}'
    regular = name + '.tgz'
    offline = name + '-offline.tgz'
    for f, metadata in [(regular, 'pack.json'), (offline, 'offline.json')]:
        archive = (release / f).read_bytes()
        require(sha(archive) == pins[f], f + ' differs from the reviewed release')
        info = read(release / metadata)
        integrity = 'sha512-' + base64.b64encode(hashlib.sha512(archive).digest()).decode()
        require(info['filename'] == f and info['integrity'] == integrity, 'release metadata drift')
    install = read(release / 'verified/install.json')
    q = install['qualification']
    check = read(release / 'offline-check.json')
    require(install['name'] == package['name'] and install['version'] == check['version'] == version
            and install['schema'] == 'rustbucket/install-v1' and package['private'] is True
            and install['integrity'] == read(release / 'pack.json')['integrity']
            and all(check[k] is True for k in ('offline', 'doctor', 'driftRejected'))
            and install['unified']['restored'] is True and q['gate'] == 'checked'
            and q['baseline']['official'] == q['candidate']['official'] == 127
            and q['candidate']['comparison']['checked'] == q['candidate']['comparison']['nativeCalls'] == 10206
            and q['adoption']['rollback'] == 'passed', 'release qualification incomplete')
    trial = check['sequence']
    require(trial['builds'] == [238, 238] and trial['good']['status'] == 'passed'
            and trial['good']['observations'] == 4
            and trial['good']['restored'] == trial['mismatch']['restored'] == ['client/right.ts', 'core/left.ts']
            and trial['mismatch']['status'] == trial['uncovered']['status'] == 'failed'
            and trial['uncovered']['restored'] == ['core/left.ts'], 'sequence qualification incomplete')
    blob = (release / offline).read_bytes()
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tgz:
        def member(path):
            return tgz.extractfile('package/' + path).read()
        for file in ('Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'):
            require(member('distribution/binding/' + file) == (BINDING / file).read_bytes(),
                    'packaged binding drift')
        lock = member('npm-shrinkwrap.json')
        require(lock == (ROOT / 'distribution/package-lock.json').read_bytes(), 'npm lock drift')
        inventory = []
        for path, record in sorted(json.loads(lock)['packages'].items()):
            if path:
                meta = json.loads(member(path + '/package.json'))
                require(meta['version'] == record['version'] and path == 'node_modules/' + meta['name'],
                        'bundled dependency drift')
                inventory.append(dict(name=meta['name'], version=meta['version'], license=record['license'],
                                      integrity=record['integrity'], licenseSha256=sha(member(path + '/LICENSE'))))
        require(len(inventory) == check['bundled'] == 5, 'npm dependency count')
    return offline, blob, inventory


def verify_crate(cache, key, checksum, files):
    # Cargo can generate a new file list from an already unpacked cache.
    # Independently compare that list with the actual lock-pinned registry archive.
    for path in cache.glob('*/' + key + '.crate'):
        raw = path.read_bytes()
        if sha(raw) != checksum:
            continue
        expected = {}
        with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as archive:
            for item in archive:
                if item.isdir():
                    continue
                require(item.isfile() and item.name.startswith(key + '/'), 'unexpected crate entry')
                rel = item.name[len(key) + 1:]
                if Path(rel).name in ('.gitignore', '.gitattributes'):
                    continue  # Cargo vendor omits these files.
                expected[rel] = sha(archive.extractfile(item).read())
        require(expected == files, 'vendor differs from locked archive ' + key)
        return
    raise ValueError('missing or changed locked archive ' + key)


def vendored(temp, offline):
    # Cargo needs a library target to parse the template. No crate code is run here.
    (temp / 'src').mkdir()
    (temp / 'src/lib.rs').touch()
    for name in ('Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'):
        shutil.copyfile(BINDING / name, temp / name)
    subprocess.run(['cargo', 'vendor', '--locked', '--versioned-dirs',
                    *(['--offline'] if offline else []), 'vendor'],
                   cwd=temp, check=True, timeout=240, stdout=subprocess.DEVNULL)
    lock = tomllib.loads((temp / 'Cargo.lock').read_text())
    crates = {p['name'] + '-' + p['version']: p for p in lock['package'] if 'source' in p}
    vendor = temp / 'vendor'
    cache = Path(os.environ.get('CARGO_HOME', Path.home() / '.cargo')) / 'registry/cache'
    require({d.name for d in vendor.iterdir()} == set(crates), 'unexpected vendor contents')
    inventory, files, excluded = [], {}, {}
    for key, crate in sorted(crates.items()):
        path = vendor / key
        meta = tomllib.loads((path / 'Cargo.toml').read_text())['package']
        checks = read(path / '.cargo-checksum.json')
        require(meta['name'] == crate['name'] and meta['version'] == crate['version']
                and checks['package'] == crate['checksum'], 'crate identity drift')
        verify_crate(cache, key, crate['checksum'], checks['files'])
        entries = list(path.rglob('*'))
        require(not any(p.is_symlink() for p in entries), 'linked vendor input')
        require({p.relative_to(path).as_posix() for p in entries if p.is_file()}
                == set(checks['files']) | {'.cargo-checksum.json'}, 'crate file inventory drift')
        for rel, expected in list(checks['files'].items()):
            data = (path / rel).read_bytes()
            require(sha(data) == expected, 'crate file drift')
            name = key + '/' + rel
            if name in EXCLUDED:
                # Only omit the upstream Windows test binaries from this source distribution.
                excluded[name] = checks['files'].pop(rel)
                continue
            require(not name.lower().endswith(('.dll', '.node', '.so', '.exe', '.dylib')), name)
            files['vendor/' + name] = data
        files['vendor/' + key + '/.cargo-checksum.json'] = encode(checks)
        licenses = sorted(f for f in checks['files'] if f.lower().startswith('license'))
        if key == 'neon-1.1.1':
            # The neon archive refers to license files shipped in its sibling crate.
            sibling = vendor / 'neon-macros-1.1.1'
            require(read(path / '.cargo_vcs_info.json')['git'] == read(sibling / '.cargo_vcs_info.json')['git'],
                    'Neon source revision mismatch')
            licenses = ['../neon-macros-1.1.1/LICENSE-APACHE', '../neon-macros-1.1.1/LICENSE-MIT']
        require(licenses and all((path / f).stat().st_size for f in licenses), 'missing license ' + key)
        inventory.append(dict(name=meta['name'], version=meta['version'], license=meta['license'],
                              upstreamSha256=crate['checksum'], licenseFiles=licenses))
    require(excluded == EXCLUDED, 'unexpected omitted files')
    return files, inventory


def build(release, out, offline):
    require(not out.exists(), 'choose a new kit directory')
    filename, archive, js = packages(release)
    with tempfile.TemporaryDirectory() as scratch:
        files, rust = vendored(Path(scratch), offline)
    files.update({filename: archive, 'pilot.mjs': (HERE / 'pilot.mjs').read_bytes(),
                  'README.md': (HERE / 'README.md').read_bytes(), 'LICENSE': (ROOT / 'LICENSE').read_bytes(),
                  'inventory.json': encode(dict(npm=js, cargo=rust, omittedWindowsTestFixtures=EXCLUDED))})
    files['manifest.json'] = encode(dict(schema='rustbucket/pilot-v1', package=filename,
                                        files={k: sha(v) for k, v in files.items()}))
    out.mkdir(parents=True)
    destination = out / 'rustbucket-pilot-v1.zip'
    with zipfile.ZipFile(destination, 'x') as z:
        for path, data in sorted(files.items()):
            entry = zipfile.ZipInfo(path)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    receipt = dict(schema='rustbucket/pilot-build-v1', archive=destination.name,
                   sha256=sha(destination.read_bytes()), manifest=sha(files['manifest.json']),
                   rust=len(rust), npm=len(js), files=len(files))
    (out / 'receipt.json').write_bytes(encode(receipt))
    print(json.dumps(receipt))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('release', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--offline', action='store_true', help='Require cached Cargo sources during assembly')
    args = parser.parse_args()
    build(args.release, args.output, args.offline)
