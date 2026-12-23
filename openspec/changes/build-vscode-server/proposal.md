# Proposal

## Why

This repository vendors the VS Code source as a submodule but has no way to turn it into a runnable product. We need a server-based VS Code — a Node server that also serves the browser workbench — produced from `deps/vscode` by a build this project owns, instead of depending on upstream's release packaging.

## What Changes

- Add a pnpm workspace at the repository root that excludes `deps/vscode`, with a package that owns the build.
- Install dependencies inside `deps/vscode` using upstream's own workspaces and lockfiles (root, `build/`, `remote/`), so versions and native builds match upstream.
- Produce the built-in extension set in `deps/vscode/.build/extensions` using upstream's gulp tasks.
- Bundle the server and web workbench entry points directly from `deps/vscode/src` with our own esbuild layer: our entry list, our externals, our product and built-in-extension injection, and content patches applied at load time so the vendored source is never modified.
- Reuse upstream's `build/next` modules for NLS, resource copying, standalone files and base bundle options, keeping those behaviours in parity with upstream.
- Assemble a runnable artifact equivalent to upstream's `reh-web` distribution: bundles, local built-in extensions, pruned runtime dependencies, node runtime, bin scripts and package/product metadata.
- Mirror upstream's `server-web` scope exactly, including the agent host entry points and the copilot SDK dependency chain.

## Capabilities

### New Capabilities

- `vscode-source-bundle`: Bundling the vendored VS Code source into server and web workbench bundles — entry points, externals, product and built-in-extension injection, NLS, resources, and load-time patches.
- `server-artifact-packaging`: Assembling bundled output into a runnable server distribution — built-in extensions, runtime dependencies, node runtime, bin scripts and metadata.

### Modified Capabilities

None. The project has no existing specs.

## Impact

- New: root `pnpm-workspace.yaml`, a build package, and its scripts. Nothing outside the new package and `openspec/` is modified.
- `deps/vscode` gains installed `node_modules` in three workspaces and a generated `.build/` directory. The submodule source itself stays unmodified.
- The build imports modules from `deps/vscode/build/next`, which couples it to upstream's build internals and makes submodule upgrades a reviewable event.
- Native modules are built for upstream's node target (24.22.3), which constrains the runtime the artifact can use.

## Open Questions

- **Node runtime**: run on a system node 24?
- **Platform matrix**: linux-x64, darwin-x64, darwin-arm64 and win32-x64, packaged on the target host
- **`product.json`**: our own name, ignore gallery and telemetry settings
- **Externals list**: derived from `remote/package.json` plus packages shipping wasm or binaries, with everything else bundled?
- **Minify and sourcemaps**: separate development and production profiles like upstream's `-min` variants
