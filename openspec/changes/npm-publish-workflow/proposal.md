# Proposal

## Why

The build produces runnable server distributions for linux-x64, darwin-x64, darwin-arm64 and win32-x64 in `packages/vscode-server-build/.build/vscode-server-${platform}-${arch}`, but they only exist on CI runners as 7-day workflow artifacts. Consumers cannot fetch a specific build, and there is no versioned place to get one from. Publishing each target as its own npm package, `@rustty/vscode-server-worker-${platform}-${arch}`, makes every build installable by version, and shipping it without a dependency tree keeps the package at a third of the distribution's size.

## What Changes

- Add `.github/workflows/npm-publish.yaml`, dispatched manually from the default branch, that builds each supported target on a matching runner and publishes `packages/vscode-server-build/.build/vscode-server-${platform}-${arch}` as `@rustty/vscode-server-worker-${platform}-${arch}` only after every target verifies.
- The published package carries no dependency tree: the tarball holds the bundles, the built-in extensions, the launchers, the metadata and the resources, and no `node_modules` at any depth.
- The publish manifest of each target declares `dependencies` for every package its distribution holds in its top-level `node_modules` and in `extensions/node_modules` — 119 runtime packages and the shared extension dependency `typescript` — at the exact versions the build produced. Packages the distribution holds only inside another package's `node_modules` are left to npm.
- The publish manifest sets the package name to `@rustty/vscode-server-worker-${platform}-${arch}`, takes the version from a required dispatch input, removes `private` and `packageManager`, adds the target `os` and `cpu`, `engines.node` for Node.js 24 and a `bin` entry for the platform's server launcher, and keeps every other packaged field.
- The tarball is produced with `npm pack` after an `.npmignore` excludes every `node_modules`, and is published as a file.
- Installing a package needs Node.js 24, registry access and the native build toolchain of its target platform, because `@vscode/spdlog`, `@vscode/sqlite3`, `@vscode/native-watchdog` and `@vscode/fs-copyfile` rebuild with node-gyp on install, and `kerberos`, `node-pty` and `@parcel/watcher` fall back to a source build.
- Verify each target before publishing: the tarball holds no dependency tree and every file of the distribution itself; the installed package holds every declared dependency at its declared version; every external import of the production bundle resolves in the installed tree; and the installed server serves the browser workbench.
- Check the inputs and every target package on the registry before the long build, so a version that already exists or a missing token fails in seconds instead of after a three-hour build.
- Confirm after publishing that every target package's version and dist-tag resolve on the registry.
- The publish workflow never runs on pull requests, so a fork cannot reach the npm token.

## Capabilities

### New Capabilities

- `npm-package-publishing`: Turning each packaged server distribution into the published npm package `@rustty/vscode-server-worker-${platform}-${arch}` — the publish manifest and its declared dependencies, the tarball and its contents, what installing the package requires, the trigger and authentication, the pre-publish verification and the published result.

### Modified Capabilities

None. The artifact the build produces is unchanged; this change consumes it.

## Impact

- New: `.github/workflows/npm-publish.yaml`, with preflight, per-target build and verification, and publish jobs. The build workflow and packaging changes that make the four targets available live in the `build-vscode-server` change; the publish workflow repeats the build steps rather than sharing them.
- The repository needs an `NPM_TOKEN` secret with publish rights on the `@rustty` scope, and the four packages are published publicly.
- The package is about 130 MB unpacked instead of the distribution's 430 MB, because the 283 MB runtime dependency tree and the 18 MB shared extension dependency tree are no longer shipped.
- The published package is no longer self-contained. A consumer needs Node.js 24, registry access and the target platform's C/C++ toolchain with Python, and a pnpm 10 or newer consumer has to allow the dependencies' build scripts.
- `deps/vscode` stays unmodified and `.build` stays ignored; the publish manifest is written on the runner only.

## Open Questions

- **Trigger**: manual dispatch only for now. Should a tag or a release also publish?
- **Registry**: the public npm registry, or a private one?
- **Version scheme**: the dispatch input is required and free-form. Should it be tied to the upstream VS Code version, for example `1.151.0-rustty.1`?
- **Provenance**: `npm publish --provenance` needs `id-token: write` and a public repository. Enable it?
- **Size**: is a ~130 MB unpacked package acceptable to the registry?
- **Prerequisites**: where should the consumer prerequisites — Node.js 24, registry access, the toolchain and pnpm's build-script allowlist — be documented?
- **Shared build**: should `build.yml` become a reusable workflow so the two workflows cannot drift apart?
