# Tasks

## 1. Entry set

- [x] 1.1 Drop the browser workbench, the five web worker entries only the workbench loads and the three keyboard layout entries from `src/lib/entries.ts`, and declare them in `src/lib/exclusions.ts` so `assertEntryParity` reconciles the emitted set against the vendored server-and-web target; verify `pnpm --filter vscode-server-build run bundle --profile production` reports an entry count that matches the vendored server-and-web target minus the unshipped entries.
- [x] 1.2 Confirm the kept worker entries still have a source file, so `assertEntrySourcesExist` passes, and that the removed entries are only named by `excludedModules` and by the vendored target.

## 2. Output and artifact

- [x] 2.1 Call `copyResources` with the `server` target in `src/bundle.ts` instead of the `server-web` target; verify the output holds the terminal shell integration scripts and no workbench document, webview preload script or browser media.
- [x] 2.2 Replace the required `out/vs/code/browser/workbench/workbench.js` in `src/package.ts` with an assertion that the artifact holds neither the workbench document nor the workbench bundle; verify packaging fails when either file is copied into the artifact by hand.

## 3. Smoke tests

- [x] 3.1 Rewrite the POSIX smoke test of `.github/workflows/build.yml` to verify the artifact holds no workbench document or bundle, that `/version` reports a 40 character commit, and that `/` answers 404.
- [x] 3.2 Rewrite the Windows smoke test of the same workflow with the same three checks, using `-SkipHttpErrorCheck` for the expected 404.
- [x] 3.3 Rewrite both smoke tests of `.github/workflows/npm-publish.yaml` so the installed package is verified the same way.

## 4. Documentation and specs

- [x] 4.1 State in the package README that the artifact is the server alone, what it serves, and that packaging fails when a workbench document or bundle reappears.
- [x] 4.2 Record the changed behaviour as this change's spec deltas for `vscode-source-bundle`, `server-artifact-packaging` and `npm-package-publishing`.

## 5. Verification

- [x] 5.1 Run the `build` workflow on linux-x64, darwin-x64, darwin-arm64 and win32-x64; verify every job reaches the upload step with the headless smoke test green (run `51952820179` of `build` on the change's branch).
- [ ] 5.2 Put a workbench document into the artifact by hand; verify packaging fails on it and the smoke test fails on it as well, and repeat for the workbench bundle.
- [ ] 5.3 Start the packaged artifact from a location that cannot read `deps/vscode`; verify `/version` reports the commit of the bundles and `/` answers 404.

## Workflow follow-up

- Archive `build-vscode-server`, `exclude-agent-and-sessions` and `npm-publish-workflow` first, so `openspec/specs/` holds the capabilities these deltas modify; archiving this change before that is refused.
- Archive this change once the build workflow is green and the review requirements are satisfied.
