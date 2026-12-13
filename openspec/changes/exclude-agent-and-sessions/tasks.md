# Tasks

## 1. Triage of the excluded surface

- [x] 1.1 Enumerate every non-test module outside `vs/sessions` and `vs/platform/agentHost` that imports either tree and classify each as dropped, stubbed or kept; verify no importer is left unclassified and the totals match a `grep -rl` count over `deps/vscode/src`.
- [x] 1.2 Decide drop versus stub for the extension host API files (remote agent hosts, browser tunnel proxy) and for the kept modules that reference agent host symbols (`workspaceTrust.ts`, `developerActions.ts`, `serverServices.ts`, the workbench mains); verify every decision is reflected in the exclusion lists and that no kept module is expected to call a stubbed API for real behavior.

## 2. Exclusion plugin

- [x] 2.1 Add `src/lib/exclusions.ts` with the dropped and stubbed path sets and an esbuild resolve plugin; verify a workbench bundle no longer resolves any module from `vs/sessions` or `vs/platform/agentHost`.
- [x] 2.2 Generate stub modules whose exported names are derived from the import and re-export statements of the kept importers, each bound to one inert side-effect-free value; verify a kept module that imports a stubbed symbol bundles, and that a deliberately misspelled imported name fails the build naming the importer and the excluded module.
- [x] 2.3 Wire the plugin into `src/bundle.ts` for every entry (server, bootstrap, browser, workers, keyboard layouts); verify `pnpm --filter vscode-server-build run bundle --profile development` completes.
- [x] 2.4 Confirm the dynamic agent host import in `deps/vscode/src/server-main.ts` resolves through the plugin; verify the emitted `server-main.js` carries no agent host module code and the bootstrap bundle still loads.

## 3. Entries, crypto and resources

- [x] 3.1 Remove the three agent host entries from `src/lib/entries.ts` and make `assertEntryParity` exclusion-aware; verify re-adding an agent host entry fails the build and that dropping an unrelated entry still reports drift.
- [x] 3.2 Remove the `next/agentHostCrypto.ts` import and the `bundleAgentHostCrypto` call from `src/bundle.ts`; verify the bundle output holds no agent host crypto directory and the build still completes.
- [x] 3.3 Prune the excluded paths from the output after `copyResources` and fail when one remains; verify no file under `vs/sessions` or `vs/platform/agentHost` exists in the bundle output.
- [x] 3.4 Assert that no module of the excluded trees appears in any bundle's module graph; verify the assertion fails when a module from an excluded tree is deliberately allowed back in.

## 4. Packaging

- [x] 4.1 Derive the shipped dependency set from the bundle manifest externals plus their transitive closure in `remote/node_modules`, keeping the module-ignore and ripgrep filters; verify packaging completes and `assertExternalsResolve` still passes.
- [x] 4.2 Remove the vendored copilot handling from `src/package.ts` (platform package, runtime prebuilds, copilot exclude filters); verify the artifact contains no copilot runtime file.
- [x] 4.3 Check each agent-only dependency candidate (`@vscode/copilot-api`, `@microsoft/copilot-sdk`, `@devcontainers/cli`, `@hpke/core`, `libsodium-wrappers`, `zod`) against the kept module graph and keep the ones kept code still imports; verify the artifact ships none of the ones no bundle imports.
- [x] 4.4 Add an artifact assertion that no excluded path and no agent-only package is present; verify it fails when such a package is deliberately added back to the shipped set.

## 5. Documentation and end-to-end verification

- [x] 5.1 Document the exclusion in the build package README (what is excluded, that the artifact runs no agent host, how drift surfaces after a submodule upgrade); verify the documented commands run as written.
- [x] 5.2 Run `pnpm --filter vscode-server-build run build` end to end and verify bundles, artifact and every assertion pass.
- [x] 5.3 Smoke test the packaged server: start it, load the workbench, confirm no agent host process runs, no agent, session or agent-driven chat surface appears, and the extension host starts; verify the server serves the workbench document and its assets.
- [x] 5.4 Verify `git -C deps/vscode status --porcelain` is empty after a full build, so the vendored tree stays unmodified.
