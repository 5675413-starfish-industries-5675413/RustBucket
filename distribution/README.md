# RustBucket migration toolkit 0.1.0

This local npm tarball provides versioned command and HTTP verification, assessment,
incremental HTTP adoption and a reproducible JSON Server qualification. It ships
the Rust source for the example. No native binary or install hook is included.

Use Node 26.13.1 and npm 11.20.0 on macOS arm64 or Linux x64. In a new consumer
directory, install the local tarball. The qualification also uses pnpm 10.28.0,
rustup with Rust 1.100.0, a native linker, curl, tar and network access.

```sh
npm init -y
npm install --ignore-scripts /absolute/path/rustbucket-migration-0.1.0.tgz pnpm@10.28.0
export PATH="$PWD/node_modules/.bin:$PATH"
rustbucket-qualify evidence
rustbucket-assess audit evidence/checked
rustbucket-http audit evidence/candidate
rustbucket-adopt posts evidence/checked evidence/live
```

Use `status`, `enable`, `disable` and `quit` on stdin. Always use a fresh
qualification directory. Keep the installation and its generated application in
place for live audits. Use only trusted inputs and isolated state.

The v1 formats are documented in [command checks](docs/migration-toolkit-v1.md),
[HTTP checks](docs/migration-http-v1.md), [assessment](docs/migration-assessment-v1.md),
[adoption](docs/migration-adoption-v1.md) and [qualification](docs/migration-qualification-v1.md).
Replace the docs' checkout commands `node dist/scripts/migrate.js`,
`node dist/scripts/migrate-http.js`, `node dist/scripts/assess-migration.js` and
`node dist/scripts/adopt-migration.js` with `rustbucket-command`, `rustbucket-http`,
`rustbucket-assess` and `rustbucket-adopt`, respectively. The example migrates
one application's filter and leaves its HTTP and persistence stack in Node.
The package is private and intended for local installation.
