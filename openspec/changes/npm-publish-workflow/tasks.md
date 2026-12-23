# Tasks

## 1. Workflow scaffold and preflight

- [x] 1.1 Create `.github/workflows/npm-publish.yaml` with `workflow_dispatch` inputs for the version (required) and the dist-tag (default `latest`), `permissions: contents: read`, a concurrency group without `cancel-in-progress`, `timeout-minutes: 180`, and a first step that fails unless the ref is the default branch; verify the file parses as YAML and that a dispatch from another branch fails in that first step with no build step started.
- [x] 1.2 Add the preflight step that rejects a version that is not valid semver, a prerelease version paired with the `latest` dist-tag, a missing `NPM_TOKEN` secret, and a version that already exists on the registry; verify each of the four cases fails before the build step and reports its reason.

## 2. Build

- [ ] 2.1 Repeat the build steps of `.github/workflows/build.yml` in a per-target publish matrix: checkout with submodules, pnpm 11.22.0, Node.js from `deps/vscode/.nvmrc`, the native build libraries on Linux, `pnpm install --frozen-lockfile`, `install-vendored`, `build-extensions`, `bundle --profile production` and `package` for the target; verify each run ends with `packages/vscode-server-build/.build/vscode-server-${platform}-${arch}` holding `bin/`, `out/`, `extensions/`, `node_modules/`, `resources/`, `package.json` and `product.json`.

## 3. Publish manifest and tarball

- [x] 3.1 Write the publish manifest into each distribution's root `package.json`: `name` `@rustty/vscode-server-worker-${platform}-${arch}`, `version` from the dispatch input, no `private`, no `packageManager`, `os` and `cpu` matching the target, `engines.node` accepting Node.js 24 only, and a `bin` entry for `bin/vscode-server` on POSIX targets or `bin/vscode-server.cmd` on Windows; verify with a Node one-liner that those fields hold, that `type` is still `module`, that there are no `optionalDependencies`, `peerDependencies` or `bundleDependencies`, and that every other packaged field is unchanged.
- [x] 3.2 Generate `dependencies` from the distribution's top-level `node_modules` and `extensions/node_modules` at each package's exact version, skipping packages that exist only inside another package's `node_modules`, and fail when a package declares no version or the two trees disagree; verify the declared set equals the distribution's package set (119 runtime packages plus `typescript@6.0.3`) and that `zod@3.25.76`, `commander@8.3.0` and `chownr@1.1.4` are not declared.
- [x] 3.3 Write an `.npmignore` that excludes every `node_modules` into each distribution and pack it with `npm pack`; verify `tar -tzf` lists `package/out/server-main.js`, the platform's server launcher with its executable bit on POSIX targets, `package/product.json`, `package/package.json`, `package/resources` and every built-in extension, and lists no `node_modules` directory at any depth.

## 4. Verification before publishing

- [x] 4.1 Install the tarball into a throwaway project with registry access, in a directory that cannot read `deps/vscode`; verify every declared dependency is present in the installed tree at its declared version, and that removing one entry from `dependencies` makes the step fail.
- [x] 4.2 Assert that every external import of `.build/out-vscode-server-web-min.json` resolves in the installed tree, treating Node.js builtins and the packages the vendored module-ignore rules exclude as resolved; verify the step passes on a real build and fails when a declared dependency is removed from the manifest.
- [x] 4.3 Start each target's installed launcher with `--host 127.0.0.1 --port <port> --without-connection-token` and require the workbench document and the workbench bundle that document references, as `build.yml` does; verify the step passes on a good tarball and fails without publishing when the tarball is missing `out/server-main.js`.

## 5. Publish and confirm

- [ ] 5.1 Write a runner-local `.npmrc` in `$RUNNER_TEMP` from the `NPM_TOKEN` secret, pass it as `NODE_AUTH_TOKEN`, and publish every target tarball with `npm stage publish <tarball> --access public --tag <tag>`; verify the step reports each published package and that the token value never appears in the logs.
- [ ] 5.2 Confirm on the registry that every target package's version exists and that each dist-tag resolves to it; verify the run succeeds after a real publish and that the step fails when it is pointed at a dist-tag that was not published.

## Workflow follow-up

- This change adds the new capability `npm-package-publishing` only, so it does not depend on `build-vscode-server` or `skip-non-native-extensions` being archived first.
- Decide where the consumer prerequisites — Node.js 24, registry access, the native build toolchain and pnpm's build-script allowlist — are documented, then document them.
- Archive this change once the project's review requirements are satisfied.
