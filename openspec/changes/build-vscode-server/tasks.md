# Tasks

## 1. Workspace scaffolding

- [x] 1.1 Create the root `pnpm-workspace.yaml` that excludes `deps/vscode` and a build package skeleton under `packages/`; verify `pnpm ls -r` lists the build package and no member under `deps/vscode`.
- [x] 1.2 Declare the build package's dependencies and verify a root `pnpm install` succeeds without creating `node_modules` inside `deps/vscode`.

## 2. Vendored source install

- [x] 2.1 Implement the install script that runs the root install inside `deps/vscode` and reports the Node version it used; verify `deps/vscode/node_modules`, `deps/vscode/build/node_modules` and `deps/vscode/remote/node_modules` all exist afterwards.
- [x] 2.2 Honour `.nvmrc` by default and allow an explicit override for hosts that cannot provide that exact version; verify the script refuses to run on a mismatched Node version unless the override is set.
- [x] 2.3 Report install failures with the failing step and a non-zero exit, and retry network-bound steps; verify a deliberately failing install command names the failing step in its output.
- [x] 2.4 Document the install prerequisites and commands in the build package README; verify the documented command runs as written.

## 3. Built-in extensions

- [x] 3.1 Run upstream's extension build tasks to populate `deps/vscode/.build/extensions`; verify every local built-in extension except the test-only ones is present.
- [x] 3.2 Confirm the extension set the bundler will inject matches that directory; verify the scanned list and the directory listing agree.

## 4. Bundling

- [x] 4.1 Declare the entry list (server processes, bootstrap entries, browser workbench, web workers, keyboard layouts); verify the emitted entry set matches the vendored source's server-and-web target for the checked-out commit.
- [x] 4.2 Add a parity check that fails when the two entry sets differ; verify removing one entry from our list makes the build report the difference.
- [x] 4.3 Build server and bootstrap entries for Node and web entries for the browser with the asset loaders; verify one bundle exists per entry point in the output.
- [x] 4.4 Bundle the browser workbench stylesheet and keep other entries' stylesheets external; verify the workbench entry has an emitted stylesheet next to its script.
- [x] 4.5 Derive externals from `deps/vscode/remote/package.json` plus packages that ship WebAssembly or platform binaries; verify a native import stays external and an ordinary package is inlined.
- [x] 4.6 Copy runtime resources and compile standalone files through the vendored source's modules; verify the HTML entry documents, webview preload scripts, media assets and terminal shell integration scripts exist at the paths the bundles reference.
- [x] 4.7 Document the bundler commands and profiles in the build package README; verify the documented command runs as written.

## 5. Metadata, patches and profiles

- [x] 5.1 Inject this project's product configuration and the built-in extension list through an esbuild load plugin; verify the embedded configuration carries our product name, no extension gallery, no telemetry endpoint, and an extension list matching `.build/extensions`.
- [x] 5.2 Stamp version, commit and build date into the embedded product configuration; verify the values match the checked-out vendored source.
- [x] 5.3 Apply content patches in the same load plugin; verify a patched build leaves the `deps/vscode` working tree clean.
- [x] 5.4 Implement the development profile (unminified, source maps, inline messages) and the production profile (minified, localization metadata); verify each profile's output matches its contract.

## 6. Packaging

- [x] 6.1 Assemble the artifact directory from bundles, built-in extensions and metadata; verify the layout matches the packaging spec and contains no test-only extensions.
- [x] 6.2 Copy `remote/` production dependencies filtered by the vendored module-ignore rules and fail when an external import has no runtime package; verify a deliberately missing external makes packaging report the package name.
- [x] 6.3 Generate launcher scripts with product name, version and commit substituted, executable permissions and a Node 24 guard; verify a launcher exits with the required-version error on another major version and starts under Node 24.
- [x] 6.4 Stamp product metadata and inline package metadata into the bootstrap entries; verify the stamped values and that the bootstrap entries read metadata from the bundle.
- [x] 6.5 Restrict packaging to the supported linux-x64, darwin-x64, darwin-arm64 and win32-x64 targets and require the target to match the host; verify invoking it for an unsupported target exits with the supported-target error and invoking it for another supported platform exits with the host-mismatch error.
- [x] 6.6 Document the packaging and launch commands in the build package README; verify the documented commands run as written.

## 7. Integration

- [x] 7.1 Run the full pipeline end to end and start the packaged server; verify the workbench URL returns the workbench document and the assets it references.
- [x] 7.2 Start the artifact from a location that cannot read `deps/vscode`; verify the server still starts and serves the workbench.

## Workflow follow-up

- Archive the change once the project's review requirements are satisfied.
