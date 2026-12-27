# Proposal

## Why

The build emits the vendored source's full server-and-web bundle set and copies its full server-and-web resource set, so the artifact carries a browser workbench: `vs/code/browser/workbench/workbench`, the five web workers only that bundle loads, the three keyboard layout contributions, the workbench document, the webview preload scripts and the browser media. This project publishes and runs a server (`@rustty/vscode-server-worker-<target>`), and nothing it ships loads those assets from the artifact - the browser workbench they serve is a client this project does not ship. They are the largest part of the bundle output, they are the only output that needs a web client to mean anything, and every one of them has to be kept building across a submodule bump.

## What Changes

- **BREAKING**: the artifact no longer serves a web UI. The server answers `/` with 404, exactly as the vendored source's server-only target does.
- The entry set drops the browser workbench, the five web worker entries only that bundle loads and the three keyboard layout entries. Entry parity with the vendored server-and-web target keeps its teeth: the dropped entries are declared in `src/lib/exclusions.ts`, so a submodule bump that changes the target still fails the bundle by name.
- The bundle step copies the vendored server resource set instead of the server-and-web one: the terminal shell integration scripts, the process monitoring scripts and the external terminal scripts stay, while the workbench document, the webview preload scripts, the tree-sitter queries and the browser media no longer reach the output.
- The bundle output holds no workbench bundle or stylesheet, and `package` no longer requires `out/vs/code/browser/workbench/workbench.js`; it fails instead when the artifact holds the workbench document or its bundle, so the prune cannot silently regress.
- The smoke tests of `build.yml` and of `npm-publish` verify a headless server: the artifact holds no workbench document or bundle, `/version` reports the commit of the bundles, and `/` answers 404.
- Documentation: the README states that the artifact is the server alone, what the server serves, and how to roll the prune back.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

The capability specs exist only inside the unarchived `build-vscode-server`, `exclude-agent-and-sessions` and `npm-publish-workflow` changes, so these deltas target the same capability paths.

- `vscode-source-bundle`: the entry set is the server processes plus the declared worker entries, the entry parity check reconciles against the entries this product does not ship, the output is filled from the server resource set, and the workbench stylesheet requirement goes with the workbench entry.
- `server-artifact-packaging`: the artifact holds no browser workbench, and the packaged server reports the commit of its bundles at `/version` while answering `/` with 404.
- `npm-package-publishing`: pre-publish verification requires the installed server to report its commit and serve no workbench, instead of requiring the workbench document and its bundle.

## Impact

- `packages/vscode-server-build/src/lib/entries.ts` and `src/lib/exclusions.ts` (the pruned entries), `src/bundle.ts` (the server resource set), `src/package.ts` (the workbench requirement becomes an absence assertion), the package README, and the smoke tests of `.github/workflows/build.yml` and `.github/workflows/npm-publish.yaml`.
- The vendored source stays unmodified and no dependency changes.
- A consumer that pointed a browser at the artifact now gets 404; the HTTP API (`/version`, the extension host websocket, `/vscode-remote-resource`) is unchanged.
- Rollback: re-add the entries to `src/lib/entries.ts` and drop them from `src/lib/exclusions.ts`, call `copyResources` with `server-web`, restore the workbench requirement in `src/package.ts` and the workbench assertions in the two smoke tests.
