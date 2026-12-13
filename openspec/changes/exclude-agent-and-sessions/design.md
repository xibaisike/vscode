# Design

## Context

See proposal.md - Why for motivation. The build package at `packages/vscode-server-build` bundles `deps/vscode/src` with esbuild (`format: 'esm'`, `packages: 'bundle'`, one `outfile` per entry) and assembles the artifact. The parts this change touches:

- `src/lib/entries.ts` declares the entry list, including three agent host server entries (`vs/platform/agentHost/node/agentHostMain`, `diffWorkerMain`, `containerWrapper/containerWrapperMain`), and `assertEntryParity` fails when the declared set differs from the vendored source's `getEntryPointsForTarget('server-web')` in any way.
- `src/bundle.ts` imports the vendored `build/next/agentHostCrypto.ts` and calls `bundleAgentHostCrypto` into the bundle output.
- `src/lib/plugins.ts` applies `contentPatches` (currently empty) in a load plugin that refuses to patch a file containing `localize` calls.
- `src/lib/externals.ts` keeps every dependency of `deps/vscode/remote/package.json` external, and `src/package.ts` copies every production dependency of `remote/`, adds the copilot platform package and copilot runtime prebuilds through the vendored `build/lib/copilot.ts`, and validates the result with `assertExternalsResolve` against the externals recorded in the bundle manifest.
- The vendored `build/next/resources.ts` server-web patterns copy `vs/sessions` media and `vs/platform/agentHost/node/containerWrapper/*.sh` into every build.

Coupling observed in the vendored source (checked-out `main`, 1.151.0):

- `vs/sessions` is a layer above `vs/workbench`, has its own entry points, and is never part of the server-web entry set. Exactly one production file outside it imports it (`vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.ts`).
- `vs/platform/agentHost` is about 2080 non-test files with roughly 500 non-test importers elsewhere: 312 of the 1158 non-test files in `vs/workbench/contrib/chat`, all of `vs/workbench/contrib/sessions` (460 files) and `vs/workbench/services/agentHost` (12 files), plus `workbench.common.main.ts`, `workbench.web.main.ts` (which also calls `registerSingleton` on agent host interfaces), `vs/server/node/serverServices.ts`, `src/server-main.ts` (a dynamic import), the extension host API files for remote agent hosts and the browser tunnel proxy, and `vs/workbench/services/workspaces/common/workspaceTrust.ts`.

## Goals / Non-Goals

**Goals:**

- No agent host, agent session or agent-driven chat code in any bundle, in the copied resources, or in the artifact's dependencies.
- An exclusion that survives submodule upgrades: drift shows up as a build failure, not as a silently different product.
- `deps/vscode` stays unmodified.

**Non-Goals:**

- Keeping any part of the chat or agent UI working.
- Reimplementing upstream's resource copying or dependency listing.
- Changing what the artifact does for the features that stay.

## Decisions

**One exclusion plugin with two tiers, in a new `src/lib/exclusions.ts`.** Modules in the *dropped* set resolve to an empty module; modules in the *stubbed* set resolve to a generated stub. The dropped set holds the excluded trees (`vs/sessions/**`, `vs/platform/agentHost/**`) and the agent surface that exists only for them (`vs/workbench/contrib/sessions/**`, `vs/workbench/services/agentHost/**`, the agent-driven chat contribution modules). The stubbed set holds the modules that kept code still imports for a symbol or two, such as the agent host interfaces used by `workspaceTrust.ts` and the extension host API files. *Alternative:* content patches in `plugins.ts` — rejected, the content plugin throws on files containing `localize` calls and several of the mains that must change contain them, and exact-string patches break on every submodule bump. *Alternative:* aliasing every excluded module to one CommonJS proxy — rejected, esbuild's ESM/CJS interop copies own property names, so named imports from a proxy namespace come out undefined in an ESM bundle.

**Stub export names are derived from the kept importers, not hand-written.** The plugin scans the import and re-export statements of kept modules that reference a stubbed module and emits a stub module exporting exactly those names. A name the scan misses makes esbuild fail with a missing export, which names the importer and the excluded module. *Alternative:* a hand-maintained export list per stubbed module — rejected, it is hundreds of names that drift silently.

**Stubs are inert and side-effect free.** Every exported name binds to one callable, constructible value that returns itself for any property access, so DI tokens from `createDecorator`, classes used with `extends`, enum member reads and no-op calls all stay defined, and no stub registers anything. This is safe only because the agent and chat surfaces that would have used those values are dropped rather than stubbed — a stub is never expected to behave.

**Entry list and parity become exclusion-aware.** The three agent host entries leave `serverEntryPoints`; `assertEntryParity` compares our list against the vendored server-web entry set minus the excluded entries, fails when our list declares an excluded entry, and still fails on any other difference. Parity detection for submodule upgrades is preserved.

**No agent host crypto.** `src/bundle.ts` stops importing `next/agenthostCrypto.ts` and stops calling `bundleAgentHostCrypto`. Nothing else the build imports from `build/next` pulls that module in — only `build/next/index.ts` does, and the build never imports it.

**Excluded resources are pruned after the upstream copy.** `copyResources` keeps running, and the build then deletes every output path under the excluded prefixes and fails if one remains. *Alternative:* own resource patterns — rejected, it would drift from upstream on every bump.

**The dynamic import in `src/server-main.ts` is covered by the plugin.** `await import('./vs/platform/agentHost/node/copilot/copilotSandboxCertificateCli.js')` resolves through the same `onResolve` hook, so it never reaches the excluded source. This is a bootstrap entry bundled separately and has to be verified explicitly.

**Packaging ships what the bundles import.** The shipped package set is derived from the externals recorded in the bundle manifest plus their transitive closure inside `remote/node_modules`, instead of every production dependency of `remote/package.json`; the vendored copilot handling (`ensureCopilotPlatformPackage`, copilot runtime prebuilds, copilot exclude filters) is dropped while the ripgrep filter and the module-ignore rules stay. `assertExternalsResolve` keeps failing the build when a bundle's external import has no package in the artifact. *Alternative:* a hand-written deny-list of agent packages — rejected, it would miss packages that only agent code used and silently keep shipping them.

**Triage drives the drop/stub split.** The first implementation step classifies every importer of the excluded trees into dropped, stubbed or kept; the build's missing-export failures surface anything the classification missed. Two assertions make the result checkable: no excluded module appears in any bundle's module graph, and no excluded path exists in the bundle output or the artifact.

## Risks / Trade-offs

- **Kept code may register a stubbed service and instantiate it at runtime** → prefer dropping the registration over stubbing it; the smoke test starts the packaged server and loads the workbench.
- **The extension host API files for remote agent hosts and the browser tunnel proxy may be wired into the extension API factory** → triage them explicitly; if an API factory needs them, drop that registration instead of stubbing it, and verify the extension host still starts.
- **The importer scan parses TypeScript import statements with a regular expression** → a missed name fails the build loudly rather than producing an undefined export; keep the scan narrow and re-check it after a submodule bump.
- **Inert stubs can hide a code path that would have done something** → the excluded-module assertion on the bundle graph, plus keeping the dropped set as large as possible, so stubs only serve kept code that merely references a symbol.
- **Pruning dependencies from the manifest externals can miss packages loaded through a runtime `require`** → keep an explicit list for known dynamic loads, and let the packaged-server smoke test catch the rest.
- **`@microsoft/copilot-sdk` is referenced outside the agent host tree** (platform dialogs, product configuration) → verify per package before pruning; a package that kept code still imports stays.
- **A submodule upgrade can move an agent import into a module we keep** → that becomes a build failure to review, which is the intended behaviour.

## Migration Plan

There is no stored artifact to migrate: the build produces the artifact, and the npm publish workflow publishes it. Rebuilding and republishing replaces the previous package. Rollback is reverting this change in the build package; `deps/vscode` is never modified, so nothing has to be restored there.

## Open Questions

- Whether an explicit keep-list of dynamically required runtime packages is needed beyond the manifest externals; the smoke test decides it.
- Whether the extension host API files for remote agent hosts end up dropped or stubbed; the triage decides it, and both outcomes satisfy the specs.
