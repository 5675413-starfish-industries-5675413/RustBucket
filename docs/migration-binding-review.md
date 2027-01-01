# G5 integration choices

The links below pin the project descriptions and examples reviewed on December
14, 2026. Only Neon was integrated and tested. The review of the other projects
was a scope comparison of their published repositories, without executing them.

| Project | Decision for the JSON Server matcher |
| --- | --- |
| [Neon](https://github.com/neon-bindings/neon/tree/bb9d4615891d36b2d5c23213718ebfee936bcf0f) | Selected. Its Node-API handles permit direct reads of JS objects, strict equality, callbacks and UTF-16 strings. Built the released crate 1.1.1 with the separate Cargo lockfile. |
| [napi-rs](https://github.com/napi-rs/napi-rs/tree/3d3711b212a3408fca6857237dce8831e3d26af1) | Also fits a synchronous Node-API addon. A useful candidate if distribution expands to prebuilt platform packages. One binding stack is sufficient for this experiment. |
| [wasm-bindgen](https://github.com/wasm-bindgen/wasm-bindgen/tree/eefe4b9952ee709afa8d14076c31204ddff67ed0) | Consider for browser or WASM targets. This application runs in Node and its filter operates on live V8 values. |
| [ts2rs](https://github.com/mcmah309/ts2rs/tree/45301eb5137f99ccf0836ea90668c9fc8657b1fc) | Type conversion can help with stable JSON interfaces. This predicate accepts dynamically keyed objects, and JavaScript reference equality must survive the boundary. |
| [ts-rs](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636a6c212ff7c815c0de4faddbe331630a08) | Appropriate when Rust owns a schema that needs TypeScript declarations. The existing JS host owns this contract. |
| [dts2rs](https://github.com/ahaoboy/dts2rs/tree/e335e49ffae4eac8e2a830171e7a783f90a61e19) | Declaration conversion does not implement the predicate. Its documented number mapping to f32 would also need review for JS number compatibility. |
| [ts-rust](https://github.com/pingdotgg/ts-rust/tree/91f3d021c4f1f102cebee704ac285e85ae0c8ff5) | A compiler port is relevant as an example of a large migration. This qualification keeps the original TypeScript compiler and test runner as controls. |
| [Oxc](https://github.com/oxc-project/oxc/tree/2cab12df384a244a7cf5dfa0ee2f2b629c38c289) | Candidate for richer source analysis. G3's existing parser can inventory this application without a parser migration. |
| [Imbue Rust Bucket](https://github.com/imbue-ai/rust-bucket/tree/98f6fa13cce923608b7423bc1352195600bdaa76) | A separate project for bootstrapping Rust repository conventions. Applying its templates would change the existing workspace without helping the selected runtime boundary. |

[JSON Server's predicate](https://github.com/typicode/json-server/blob/89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea/src/matches-where.ts)
is called by the [collection service](https://github.com/typicode/json-server/blob/89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea/src/service.ts).
The original application provides an independently maintained executable oracle
and a meaningful path from HTTP queries to filtering, sort, pagination and
persisted updates. See the [qualification procedure](migration-qualification-v1.md)
for what was measured and what remains in TypeScript.

## Subsequent toolkit work

G6.3 added an [Oxc cross-check](migration-scope.md) for discovery. G6.4
uses Neon 1.1.1 with an explicit [TypeScript-owned interface](migration-binding-v1.md).
It keeps binary64 numbers and distinguishes missing fields from null. The
generator is intentionally limited to ordinary value trees. JSON Server's
dynamic predicate still needs its separately verified handwritten adapter.
G6.5 keeps Neon and adds [local platform packages](migration-native-v1.md)
with explicit installation and a verified fallback. G6.6 separately qualifies a
[LosslessCut Electron component](migration-electron-v1.md) with a runtime-specific build.
