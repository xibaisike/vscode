# Design

## Context

See proposal.md - Why for motivation.

What the repository and the toolchain look like today:

- `.github/workflows/build.yml` builds on pull requests: checkout with submodules, pnpm 11.22.0, Node.js from `deps/vscode/.nvmrc`, the native build libraries, `pnpm install --frozen-lockfile`, then `install-vendored`, `build-extensions`, `bundle --profile production` and `package`. It archives `packages/vscode-server-build/.build/vscode-server-linux-x64`, smoke tests the server and uploads the archive for 7 days. The job allows 180 minutes.
- `.build` is ignored by git, so the distribution exists only on a runner.
- The distribution is about 430 MB unpacked. Without its dependency trees it is about 132 MB in 1466 files: `out/` 77 MB, `extensions/` 56 MB, plus `bin/`, `resources/`, `product.json` and `package.json`. The runtime `node_modules` is 283 MB and `extensions/node_modules` is 18 MB.
- The runtime `node_modules` holds 119 packages; `extensions/node_modules` holds one, `typescript@6.0.3`. Three packages exist only inside another package's `node_modules`: `zod@3.25.76` under `@vscode/sandbox-runtime`, `commander@8.3.0` under `katex` and `chownr@1.1.4` under `tar-fs`. Packaging refuses to leave symbolic links in the tree.
- The distribution's `package.json` is `{"name": "VS Code Server", "version": "1.151.0", "packageManager": "pnpm@12.26.0", "nativeBuild": {...}, "private": true, "copilotRuntimeVersion": "...", "type": "module"}`. That name is not a valid npm name and `private` blocks publishing.
- Nothing reads that file at runtime. The only `../package.json` reads in `out/` are in `server-main.js`, `server-cli.js` and `bootstrap-fork.js`, each guarded by `BUILD_INSERT_PACKAGE_CONFIGURATION`, which `src/package.ts` replaces with the manifest inlined into the bundle. Rewriting the file therefore cannot change server behaviour.
- The server launcher refuses any Node.js that is not `v24.*`.

Measured with npm 11.12.1 against the public registry:

- Declaring all 120 packages at their exact versions resolves: `npm install --package-lock-only` succeeded with no missing package. npm adds 45 transitive packages, almost all of them platform-specific optional packages (`@koromix/koffi-*`, `@microsoft/copilot-sdk-*`, `@parcel/watcher-*`), and nests the same three conflicting packages the distribution nests.
- The production bundle manifest declares 56 externals. Against the resolved tree, everything resolves except Node.js builtins and `@vscode/windows-process-tree` and `@vscode/windows-registry`, which the vendored module-ignore rules already exclude from the distribution.
- `npm pack` in the distribution directory is not emptied by the repository's root `.gitignore`, and an `.npmignore` holding `**/node_modules` removes the shared extension dependency tree, which npm otherwise keeps.
- Eight packages carry compiled `.node` binaries. `@vscode/spdlog`, `@vscode/sqlite3`, `@vscode/native-watchdog` and `@vscode/fs-copyfile` run `node-gyp rebuild` on install. `kerberos` and `node-pty` try a prebuilt binary first and fall back to node-gyp, and `@parcel/watcher` runs its build-from-source script. `@microsoft/copilot-sdk-linux-x64` and `@vscode/deviceid` ship binaries and run no script.
- npm refuses to publish over an existing version, and refuses an implicit `latest` tag for a prerelease.

## Goals / Non-Goals

**Goals:**

- Publish a package that carries the distribution's own files and no dependency tree, with a manifest that installs the tested dependency set.
- Prove, before an irreversible publish, that a clean install of that exact tarball resolves its dependencies and starts the server.
- Fail in seconds, not after a three-hour build, on a bad version, a version that already exists, a prerelease paired with `latest`, a missing token or an untrusted ref.
- Leave `build.yml` and `packages/vscode-server-build` unchanged.

**Non-Goals:**

- Changing what packaging produces; the distribution keeps its dependency trees.
- Making the published package self-contained, or avoiding the consumer's toolchain.
- Publishing another platform, splitting the package, or trimming the distribution's own files.
- Sharing one build between the two workflows.
- Provenance, tag or release triggers, and private registries.

## Decisions

**Ship no dependency tree, and declare the whole tested one.** The publish manifest declares every package of the distribution's top-level `node_modules` and of `extensions/node_modules` at its exact version: 119 runtime packages plus `typescript`. The tree was pruned and validated by the build, and the exact pins keep the installed set equal to it. *Alternative:* declaring only the 50 direct dependencies of the vendored `remote/package.json` with their ranges — rejected, the installed tree can drift from the tree the build tested. *Alternative:* `bundleDependencies` — rejected, the package is not to carry dependencies.

**Leave the nested trees to npm.** The three packages that exist only inside another package's `node_modules` are not declared; npm nests them from their parents' ranges, which is what the resolved lock file shows. Pinning them from the root manifest is not possible, because a published package's `overrides` are ignored.

**Pack with npm, not with `tar`.** Dropping the dependency trees is now the goal, so npm's own packer is the right tool: the workflow writes an `.npmignore` holding `**/node_modules` into the distribution, runs `npm pack`, verifies the tarball and publishes that file. *Alternative:* `tar --exclude` — rejected, npm validates and packs the manifest for us and the earlier reason for hand-building the tarball is gone.

**Write the publish manifest into the distribution's root `package.json` in place.** It sets `name`, `version`, `os`, `cpu`, `engines.node` for Node.js 24 and a `bin` entry for `bin/vscode-server`, removes `private` and `packageManager`, adds the generated `dependencies`, and keeps every other field. `packageManager` goes because a published package carrying it can make a consumer's corepack switch package managers. The manifest generation fails when a package declares no version or when the two trees disagree on a version. *Alternative:* staging a hard-linked copy — rejected, nothing reads the file at runtime, so an extra step buys nothing.

**Consumers need a toolchain; say so.** Four dependencies rebuild with node-gyp on install and three more can fall back to a source build, so installing the package requires Node.js 24, registry access, a C/C++ toolchain and Python. A pnpm 10 or newer consumer also has to allow the dependencies' build scripts, which pnpm blocks by default. The verification installs the tarball in an environment that has the toolchain and no vendored checkout. *Alternative:* keeping the compiled binaries in the package — rejected, that is a dependency tree again. *Alternative:* gating the workflow on a toolchain-free install — rejected, it would block on the four node-gyp packages.

**Verify the installed package, not the build directory.** After packing, the workflow asserts that the tarball holds no `node_modules` at any depth and holds the distribution's own files; installs the tarball into a throwaway project with registry access; asserts that every declared dependency is installed at its declared version; asserts that every external of `.build/out-vscode-server-web-min.json` resolves in the installed tree, treating Node.js builtins and the packages the vendored module-ignore rules exclude as resolved; then starts the installed launcher and reuses the smoke test of `build.yml`, requiring the workbench document and the workbench bundle it references.

**Dispatch only, on the default branch, with a preflight.** The workflow has `workflow_dispatch` inputs for the version (required) and the dist-tag (default `latest`), and a first step that fails unless the ref is the default branch. A preflight step then rejects a non-semver version, a prerelease paired with `latest`, a missing token and a version that already exists on the registry, before the build starts. *Alternative:* publishing on tags or on `workflow_run` of the build workflow — rejected for now, both widen when an irreversible publish happens, and `workflow_run` would publish artifacts built from untrusted pull requests.

**The workflow builds the distribution itself, repeating the steps of `build.yml`.** *Alternative:* `actions/download-artifact` from a previous run — rejected, an artifact produced by untrusted code must never be published. *Alternative:* turning `build.yml` into a reusable workflow — the right follow-up, but it edits a workflow this change leaves alone.

**Authenticate through a runner-local `.npmrc`, publish as a file, confirm on the registry.** The token is written to `$RUNNER_TEMP` as `//registry.npmjs.org/:_authToken=...` and passed as `NODE_AUTH_TOKEN`, never echoed; the package is published with `--access public` and `--tag <tag>`; the confirm step reads the version and the dist-tag back.

**One publish at a time.** The workflow uses a concurrency group without `cancel-in-progress`, so two runs cannot race on versions, and keeps the 180-minute timeout the build needs.

## Risks / Trade-offs

- **Installing needs a toolchain, and pnpm blocks dependency build scripts by default** → the requirement is stated in the spec and verified on a machine without the vendored checkout; where to document it for consumers is still open.
- **The installed tree is not the pruned tree the build tested** → npm installs each package in full, so tests, `.bin` entries, source maps and other platforms' files come back. The dependency and externals assertions and the server start run against the installed tree, not the artifact.
- **The three nested packages are resolved by range, not pinned** → a future release inside a parent's range can change them. The smoke test catches a break before publishing.
- **A declared package that is unpublished or removed from the registry breaks every install** → nothing to do beyond the verification, which installs from the registry before publishing.
- **The registry may still refuse a package of about 130 MB** → the publish step fails and reports the registry's error, and nothing has been published.
- **The two workflows can drift apart** → the build steps are repeated deliberately for now; extracting a reusable workflow is a follow-up.
- **The npm behaviour above was measured on npm 11.12.1** → the assertions run against the packed tarball and the installed tree, so a future npm that changes packing or install behaviour fails the workflow before publishing.

## Migration Plan

Add the repository secret `NPM_TOKEN` with publish rights on the `@rustty` scope, then dispatch the workflow with a version and a dist-tag. Nothing has been published yet, so there is no package to migrate. Rollback is deleting `.github/workflows/npm-publish.yaml`; a version that reached the registry stays there and has to be deprecated or unpublished through the registry, not through this repository.

## Open Questions

- Whether to add `--provenance` and `id-token: write`, which needs a public repository.
- Whether the registry accepts a package of this size as is.
- Which version scheme the dispatch input should follow, for example the upstream version with a suffix.
- Whether a tag or release event should also publish.
- Where the consumer prerequisites — Node.js 24, registry access, the toolchain, pnpm's build-script allowlist — should be documented.
- Whether to extract the build into a reusable workflow shared with `build.yml`.
