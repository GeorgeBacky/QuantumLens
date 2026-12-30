# Third-party notices

The [MIT License](LICENSE) covers original QuantumLens work. Third-party code, fonts, data and other materials retain their own notices. The [JavaScript lockfile](pnpm-lock.yaml) and [Rust lockfile](Cargo.lock) identify the versions used by the workspace. Separate wallet builds also use upstream lockfiles.

## SDK and native engine

The [SDK notice bundle](packages/core/THIRD_PARTY_NOTICES.txt) contains the selected license texts and copyright notices for the normal WebAssembly dependency graph and Zod. The [SDK build](packages/core/scripts/build.mjs) embeds the Rust engine and generated WebAssembly bindings in the main JavaScript entry. It leaves `zod/mini` as an external import. The upgrades entry needs neither dependency.

| Component | Source and attribution |
| --- | --- |
| Address decoding and protocol types | [librustzcash](https://github.com/zcash/librustzcash) provides `zcash_address` 0.15.1, `zcash_protocol` 0.12.1, `zcash_encoding` 0.6.0 and `f4jumble` 0.1.2. The crates offer MIT or Apache-2.0. Public `zcash_address` vectors supply [test cases](packages/core/tests/core.test.ts) and the [address example](apps/web/scripts/worker.mjs). |
| Serialization and bindings | Serde 1.0.230, serde_json 1.0.157 and wasm-bindgen 0.2.131 offer MIT or Apache-2.0. The bundle includes the MIT texts and the additional Unicode license from `unicode-ident`. |
| Input and output validation | [Zod](https://github.com/colinhacks/zod) 4.6.7, copyright 2025 Colin McDonnell, MIT. |

After a locked SDK build, run `node packages/core/scripts/notices.mjs --check`. The [generator](packages/core/scripts/notices.mjs) reads installed packages and Cargo’s source cache offline. If the cache is incomplete, populate it with `cargo fetch --locked --target wasm32-unknown-unknown` before checking. The generator traverses normal dependencies for that target and excludes host-only procedural macro branches.

The `blake2b_simd` 1.0.5 crate archive omits the license file. The generator checks the reproduced text against the digest of the [pinned upstream MIT license](https://raw.githubusercontent.com/oconnor663/blake2_simd/47714dc3c424e82213d7f2eb4a833e3843017be5/LICENSE).

After dependency changes, review the new inputs, regenerate with `--write` and inspect the diff. For native builds, compare the actual target and features with the [crate manifest](crates/quantum-core/Cargo.toml). A native dependency graph can differ from WebAssembly.

## Wallet integration sources

The [SDK package](packages/core/package.json) excludes the wallet integrations. The patches in this repository contain upstream code in their context and removed lines. Keep the corresponding notices with those excerpts.

| Included material | Source and notices |
| --- | --- |
| [Zkool wallet integration](integrations/zkool/README.md) | The Flutter and Rust patches, synthetic UI example and separate planner trial use [Zkool at `56c26ec3`](https://github.com/hhanh00/zkool2/tree/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d). Keep the [MIT notice](integrations/zkool/LICENSE.zkool), copyright 2026 Hanh Huynh Huu, with the patches and prepared files. Review the wallet dependency licenses separately before any binary distribution. |
| [Zingo CLI patch](integrations/zingo/cli.patch) | The [CLI manifest at `4f38ffdb`](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/bin/cli/Cargo.toml) declares MIT. The [Zingolib MIT notice](integrations/zingo/LICENSE.zingolabs) credits Zingolabs, 2022–present. |
| [Zingo PC patch](integrations/zingo-pc/desktop.patch) | The [repository license at `fd14d635`](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/LICENSE) and [JavaScript manifest](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/package.json) specify MIT. Keep the [Zingo PC MIT notice](integrations/zingo-pc/LICENSE.zingolabs), copyright 2026–present ZingoLabs, and the [native ISC terms](integrations/zingo-pc/LICENSE.native-ISC) together. |
| Desktop wallet fixtures | The [regtest harness](integrations/zingo-pc/regtest/README.md) uses public [Zingolib test vectors at `c75d5c0c`](https://github.com/zingolabs/zingolib/blob/c75d5c0c3073a929ac3b6a2cee57f2e6c78d1aff/crates/zingolib/src/testutils/test_vectors.rs). The [license at that revision](https://github.com/zingolabs/zingolib/blob/c75d5c0c3073a929ac3b6a2cee57f2e6c78d1aff/LICENSE) matches the [Zingolib MIT notice](integrations/zingo/LICENSE.zingolabs). |

The desktop patch includes excerpts from [`native/src/lib.rs`](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/native/src/lib.rs), `native/Cargo.toml` and `native/Cargo.lock`. The [native manifest](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/native/Cargo.toml#L1-L6) declares ISC for `zingolib-native`. At this revision the [native directory](https://github.com/zingolabs/zingo-pc/tree/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/native) has no separate license file and `lib.rs` has no copyright header. The accompanying ISC permission and disclaimer come from [SPDX](https://spdx.org/licenses/ISC.html). The repository copyright line comes from the upstream MIT notice. These sources leave the relationship between the two declarations unresolved.

The integrations run in separate checkouts. Review the [Windows package](integrations/zingo-pc/windows/README.md) independently, including Zingo's native module, Electron and Chromium notices, keytar, Visual C++ runtime files and bundled dependencies. The [regtest preparation script](integrations/zingo-pc/regtest/prepare.sh) downloads development tools including Go, Zebra and lightwalletd separately.

## Web app, fonts and illustrations

| Material | Credit and notice location |
| --- | --- |
| [Instrument Sans](apps/web/app/fonts/instrument-sans.woff2) | Copyright 2022 The Instrument Sans Project Authors. See the [bundled SIL Open Font License 1.1](apps/web/app/fonts/OFL.txt). |
| Geist and Geist Mono | Copyright 2024 The Geist Project Authors. The [Geist fonts](https://github.com/vercel/geist-font) ship through `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` 6.0.1. Each installed package includes its SIL Open Font License 1.1 in `LICENSE`. |
| [jsQR](https://github.com/cozmo/jsQR) 1.4.0 | The [local QR worker](apps/web/lib/analysis.worker.ts) uses jsQR under Apache-2.0. The web build copies the package’s `LICENSE` to `out/jsqr-license.txt`. |
| Three.js 0.188.0 | Copyright 2010–2026 three.js authors, MIT. The [poster script](apps/web/scripts/poster.mjs) renders [zcash.webp](apps/web/public/zcash.webp) from the project’s [Three.js scene](apps/web/lib/hero-scene.ts) and [Zcash symbol geometry](apps/web/lib/zcash-mark.ts). The [README cover script](scripts/readme-cover.mjs) combines the poster, Geist and the [project icon](apps/web/app/icon.svg). |
| Lucide React 1.96.0 | Copyright 2026 Lucide Icons and Contributors, ISC. The package’s `LICENSE` also lists Feather-derived icons under MIT, copyright 2013–present Cole Bemis. Preserve both notices. |

The [web manifest](apps/web/package.json) also lists Next.js, React, React DOM, Motion, Radix UI, Zustand, clsx and tailwind-merge under MIT, and class-variance-authority under Apache-2.0. The [offline builder](apps/web/scripts/offline.mjs) embeds all three font licenses and the jsQR license in `QuantumLens.html`.

## Public network data

The [network dashboard](apps/web/app/network/dashboard.tsx) adapts data from [ZecStats.org](https://zecstats.org/) under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). The [collector](apps/web/scripts/network.mjs) selects fields from the [public API](https://zecstats.org/api), removes identifiers and limits the history shown. QuantumLens calculates percentages and renders charts from those summaries. Keep the source, license link and description of changes with redistributed data or charts. The offline edition excludes this feed.

## Before distributing a build

- Inspect the packed SDK for `LICENSE`, `THIRD_PARTY_NOTICES.txt` and the expected version. Compare the packaged texts with the reviewed files.
- Check the hosted export and standalone HTML separately. Inventory bundled JavaScript, CSS, fonts, WebAssembly and generated bindings. The [worker build](apps/web/scripts/worker.mjs) strips legal comments. Check that the release carries the relevant texts, including notices for transitive dependencies, even when comments are absent.
- Review each desktop package and native library against its own build inputs. Preserve upstream notices and confirm the native ISC declaration and runtime redistribution terms before supplying binaries.

These are source and packaging notes. Each release needs a check of the actual files being distributed.
