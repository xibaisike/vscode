# Proposal

## Why

This project does not accept VS Code's agent and sessions features, yet the build still mirrors upstream's full server-and-web scope. It bundles three agent host server processes (`vs/platform/agentHost/node/agentHostMain`, `diffWorkerMain`, `containerWrapper/containerWrapperMain`), the agent host crypto bundle, the workbench code that registers agent host services and agent-driven chat contributions, and `vs/sessions` media assets — and packaging still ships the copilot runtime. The product we ship should not carry a feature we do not accept.

## What Changes

- **BREAKING**: the built server no longer runs an agent host process, and the browser workbench exposes no agent host, no agent sessions and no agent-driven chat surfaces.
- Exclude `vs/sessions/**` and `vs/platform/agentHost/**` from every bundle, together with the agent and sessions surface that exists only to serve them (`vs/workbench/contrib/sessions/**`, `vs/workbench/services/agentHost/**`, and the workbench contributions that import the agent host).
- Add an esbuild exclusion plugin to the bundler: modules in the dropped set resolve to an empty module, modules in the stubbed set resolve to generated inert stubs, and kept code that imports a symbol a stub does not provide fails the build instead of silently degrading.
- Drop the three agent host server entry points and make the entry parity check aware of the exclusion, so a submodule upgrade still reports real drift.
- Stop bundling the agent host crypto assets and keep the excluded trees out of the copied runtime resources.
- Packaging stops shipping agent-only runtime dependencies and the copilot runtime prebuilds, and still fails when a bundle's external import has no package in the artifact.
- `deps/vscode` stays unmodified: the exclusion happens in the bundler and the packager, not in the vendored tree.

## Capabilities

### New Capabilities

None. The exclusion is a change to how the existing build produces bundles and assembles the artifact.

### Modified Capabilities

- `vscode-source-bundle`: bundling must exclude the agent and sessions source, keep the entry set and its parity check correct without the agent host entries, and leave excluded resources out of the output.
- `server-artifact-packaging`: the artifact must not carry agent-only runtime dependencies or the copilot runtime, and must still resolve every external import the bundles make.

## Impact

- Build package: `src/lib/entries.ts` (entry list and parity check), a new exclusion module, `src/bundle.ts` (plugin wiring, agent host crypto removal, resource pruning), `src/package.ts` (dependency pruning, copilot runtime removal) and the package README.
- Product behavior: no agent host process, no agent sessions, no agent-driven chat UI; the extension host API surface that exposes remote agent hosts is affected.
- Artifact: smaller bundles and a smaller dependency set; the copilot SDK and agent-only packages are no longer shipped.
- Risk: about 500 non-test files outside `vs/platform/agentHost` import it, so the exclusion needs a triage of what is dropped, what is stubbed and what stays; a runtime smoke test of the packaged server is required.
- `deps/vscode` is not modified, so submodule upgrades stay a reviewable event.

## Open Questions

- Whether the extension host API files that reference remote agent hosts should be dropped or stubbed; the answer depends on whether any kept extension API factory depends on them.
- Which agent-only runtime packages can be pruned safely, given that some (for example `@microsoft/copilot-sdk`) are also referenced outside the agent host tree.
