# Design

## Context

The repository currently contains only `.gitmodules`, `AGENTS.md` and `openspec/`. `deps/vscode` is checked out at `main` @ `60bef720` (1.151.0) with no `node_modules` installed anywhere. See proposal.md - Why for motivation.

Constraints observed in the vendored source:

- It is its own pnpm workspace (`pnpm@12.26.0`, `nodeLinker: isolated`, `strictDepBuilds`, `patchedDependencies`, `minimumReleaseAge`). It has three install roots: the root workspace (source plus built-in extensions and the in-tree copilot extension), `build/` (tooling) and `remote/` (server runtime).
- The root `postinstall` runs the `build/` and `remote/` installs itself, so one root install covers all three.
- `.nvmrc` pins 24.22.3 and `preinstall` refuses to run on any other version unless `VSCODE_SKIP_NODE_VERSION_CHECK` is set. Root natives build for Electron 43.8.13; `remote/` natives build for Node 24.22.3.
- The upstream bundler (`build/next/index.ts`) bundles straight from `src/**/*.ts` with esbuild and sets `packages: 'external'`. Its building blocks — `nls-plugin.ts`, `resources.ts`, `standalone.ts`, `bundle.ts`, `private-to-property.ts` — are plain importable modules, not gulp internals.
- Upstream's `reh-web` packaging (`build/gulpfile.reh.ts`) shows the artifact shape: bundles, local built-in extensions, `remote/` production dependencies cleaned by `.moduleignore` rules, a Node runtime, launcher scripts, and package metadata inlined into the bootstrap entries.

## Goals / Non-Goals

**Goals:**

- A bundler this project owns that reads `deps/vscode/src` and emits server plus web workbench bundles, with an entry set verified against upstream's server-and-web target.
- An artifact that runs on a system Node.js 24 on linux-x64, darwin-x64, darwin-arm64 or win32-x64 without the vendored checkout.
- Development and production profiles, with the vendored source tree left unmodified by every build.

**Non-Goals:**

- Desktop/Electron, web-only and mobile targets.
- Cross-compiling an artifact for a platform or architecture other than the host.
- Shipping a Node.js runtime inside the artifact.
- Extension gallery or telemetry configuration.
- Upstream release concerns: signing, artifact feeds, universal builds, CDN source maps.
- Editing files inside `deps/vscode`.

## Decisions

**Bundle from TypeScript source, not from a compiled output tree.** esbuild reads `deps/vscode/src` directly, matching what upstream now does. *Alternative:* compile with upstream's tsb first and bundle the output (the 1.103 hermes model) — rejected, it adds a full compile step that upstream no longer needs for bundling.

**Own the entry list, and check it against upstream.** The bundler declares its own entry list, and the build compares it with the entry set the vendored source's server-and-web target declares for the checked-out commit. *Alternative:* import upstream's entry helper — it is a non-exported function inside a CLI module with top-level side effects. *Alternative:* shell out to `build/next/index.ts bundle --target server-web` — rejected, that is upstream's bundler with `packages: 'external'`, not ours.

**Reuse upstream's `build/next` modules as libraries.** NLS, resource copying, standalone files and base bundle options come from the vendored source. *Alternative:* reimplement all of it — rejected, it would drift on every submodule bump for no behavioural gain.

**Inline packages except natives and binary shippers.** Externals are derived from `remote/package.json` plus packages that ship WebAssembly or platform binaries; everything else is inlined. *Alternative:* `packages: 'external'` like upstream — rejected by the hermes-style ownership decision. The cost is that the externals list is ours to keep correct; packaging fails loudly when an external import has no runtime package.

**Inject product and extension metadata in our own esbuild load plugin.** The plugin replaces the vendored source's product-configuration and built-in-extension placeholders with our product configuration (our product name, no gallery, no telemetry) and the scanned extension list. Content patches are applied in the same plugin, so `deps/vscode` stays clean.

**Build built-in extensions with upstream's gulp tasks.** `.build/extensions` is produced by upstream's extension build tasks; we do not reimplement extension packaging.

**Assemble the artifact ourselves, reusing upstream's dependency listing.** Packaging copies bundles, extensions, `remote/` production dependencies (filtered by the vendored `.moduleignore` rules for the target platform), launcher scripts and stamped metadata into one directory, and inlines package metadata into the bootstrap entries. *Alternative:* a hand-rolled dependency glob list — rejected, it would drift from the lockfile.

**Package on the target platform and architecture.** Native remote dependencies and native built-in extensions are built for the host, so packaging validates that the requested target matches the host instead of cross-compiling. Launch scripts are generated for each target: sh with `readlink -f` on Linux, bash with a `realdir` helper on macOS, and `.cmd` launchers backed by a Node helper on Windows.

**No Node.js runtime in the artifact.** Launchers run on a system Node.js 24 and exit with a clear error on any other major version. *Alternative:* download upstream's Node 24.22.3 into the artifact — rejected for this change.

**One install entry point.** A script runs the root install in `deps/vscode` (which triggers the `build/` and `remote/` installs through upstream's postinstall), honouring `.nvmrc` and allowing an explicit override for hosts that cannot provide that exact version.

**Two profiles.** Development: unminified with source maps and inline messages. Production: minified with localization metadata, mirroring upstream's `-min` variants.

**Workspace shape.** A root `pnpm-workspace.yaml` that excludes `deps/vscode`, with the build living in a package under `packages/`.

## Risks / Trade-offs

- **Inlining packages can break runtime file resolution** (WebAssembly, binaries, `__dirname`-relative assets) → keep such packages external, and fail packaging when an external import has no runtime package.
- **Coupling to upstream build internals** → submodule upgrades become a reviewable event; the entry-set parity check turns silent drift into a build failure.
- **Upstream install policy** (`strictDepBuilds`, `minimumReleaseAge`, patched dependencies, Electron and Node header downloads) can make installs slow or fail → surface install errors as-is, and retry network-bound steps.
- **Native ABI mismatch**: natives target Node 24.22.3 while the artifact accepts any Node 24 → the launcher checks the major version only; a patch-level mismatch is a known residual risk.
- **Artifact size**: mirroring upstream scope pulls in the in-tree copilot extension and its runtime prebuilds → accepted for this change.
- **No marketplace**: omitting gallery configuration means users cannot browse or install extensions from a gallery → accepted; extensions still install from files and from the built-in set.
- **Network flakiness observed on this host** (clone and tarball transfers failing intermittently) → clone and install steps need retries.

## Migration Plan

Nothing to migrate: there is no existing artifact or consumer. Rollback is deleting the build package; the repository has no other dependency on it. Installed `node_modules` and generated `.build/` directories inside `deps/vscode` are disposable.

## Open Questions

- Whether to cache `deps/vscode/node_modules` and `.build/extensions` between runs.
- Whether to pin the submodule commit in `.gitmodules`; this change leaves the pin alone and builds whatever is checked out.
