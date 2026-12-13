# Proposal

## Why

The build produces a runnable linux-x64 server distribution in `packages/vscode-server-build/.build/vscode-server-linux-x64`, but it only ever exists on a CI runner as a 7-day workflow artifact. Consumers cannot fetch a specific build, and there is no versioned place to get one from. Publishing it as the npm package `@rustty/vscode-server-worker` makes each build installable by version, and shipping it without a dependency tree keeps the package at a third of the distribution's size.

## What Changes

- Add `.github/workflows/npm-publish.yaml`, dispatched manually from a trusted ref, that runs the same build the `build` workflow runs and then publishes `packages/vscode-server-build/.build/vscode-server-linux-x64` as `@rustty/vscode-server-worker`.
- The published package carries no dependency tree: the tarball holds the bundles, the built-in extensions, the launchers, the metadata and the resources, and no `node_modules` at any depth.
- The publish manifest declares `dependencies` for every package the distribution holds in its top-level `node_modules` and in `extensions/node_modules` — 119 runtime packages and the shared extension dependency `typescript` — at the exact versions the build produced. Packages the distribution holds only inside another package's `node_modules` are left to npm.
- The publish manifest sets the package name to `@rustty/vscode-server-worker`, takes the version from a required dispatch input, removes `private` and `packageManager`, adds `os`, `cpu`, `engines.node` for Node.js 24 and a `bin` entry for the server launcher, and keeps every other packaged field.
- The tarball is produced with `npm pack` after an `.npmignore` excludes every `node_modules`, and is published as a file.
- Installing the package needs Node.js 24, registry access and a native build toolchain, because `@vscode/spdlog`, `@vscode/sqlite3`, `@vscode/native-watchdog` and `@vscode/fs-copyfile` rebuild with node-gyp on install, and `kerberos`, `node-pty` and `@parcel/watcher` fall back to a source build.
- Verify before publishing: the tarball holds no dependency tree and every file of the distribution itself; the installed package holds every declared dependency at its declared version; every external import of the production bundle resolves in the installed tree; and the installed server serves the browser workbench.
- Check the inputs and the registry before the long build, so a version that already exists or a missing token fails in seconds instead of after a three-hour build.
- Confirm after publishing that the version and the dist-tag resolve on the registry.
- The publish workflow never runs on pull requests, so a fork cannot reach the npm token.

## Capabilities

### New Capabilities

- `npm-package-publishing`: Turning the packaged server distribution into the published npm package `@rustty/vscode-server-worker` — the publish manifest and its declared dependencies, the tarball and its contents, what installing the package requires, the trigger and authentication, the pre-publish verification and the published result.

### Modified Capabilities

None. The artifact the build produces is unchanged; this change consumes it.

## Impact

- New: `.github/workflows/npm-publish.yaml`. Nothing else in the repository changes: `build.yml` and `packages/vscode-server-build` are untouched, and the build steps are repeated in the publish workflow rather than shared.
- The repository needs an `NPM_TOKEN` secret with publish rights on the `@rustty` scope, and the package is published publicly.
- The package is about 130 MB unpacked instead of the distribution's 430 MB, because the 283 MB runtime dependency tree and the 18 MB shared extension dependency tree are no longer shipped.
- The published package is no longer self-contained. A consumer needs Node.js 24, registry access and a C/C++ toolchain with Python, and a pnpm 10 or newer consumer has to allow the dependencies' build scripts.
- `deps/vscode` stays unmodified and `.build` stays ignored; the publish manifest is written on the runner only.

## Open Questions

- **Trigger**: manual dispatch only for now. Should a tag or a release also publish?
- **Registry**: the public npm registry, or a private one?
- **Version scheme**: the dispatch input is required and free-form. Should it be tied to the upstream VS Code version, for example `1.151.0-rustty.1`?
- **Provenance**: `npm publish --provenance` needs `id-token: write` and a public repository. Enable it?
- **Size**: is a ~130 MB unpacked package acceptable to the registry?
- **Prerequisites**: where should the consumer prerequisites — Node.js 24, registry access, the toolchain and pnpm's build-script allowlist — be documented?
- **Shared build**: should `build.yml` become a reusable workflow so the two workflows cannot drift apart?
