# Design

## Context

See proposal.md - Why for motivation.

Constraints observed in the current build package and the vendored source:

- `src/extensions.ts` runs upstream gulp tasks through `pnpm run gulp <task>` with the vendored root as working directory, then asserts that every local built-in extension exists in `deps/vscode/.build/extensions`. Its task list no longer runs `compile-copilot-extension-build`.
- `compile-non-native-extensions-build` is a series of `bundle-marketplace-extensions-build` and `bundle-non-native-extensions-build`. Neither inner task is registered with gulp: `build/lib/gulp/task.ts` registers only through `task.task(...)`, and `pnpm run gulp --tasks-simple` lists the composite but neither `bundle-*` task.
- Upstream exports the stream behind the second task, `packageNonNativeLocalExtensionsStream` in `build/lib/extensions.ts`, and the gulp facade in `build/lib/gulp/facade.ts` exposes `src` and `dest`.
- Those modules resolve paths against the process working directory: the local extension stream globs `extensions/*/package.json`, `getProductionDependencies('extensions/')` resolves its argument, and the inner task writes with `gulp.dest('.build')`.
- Upstream's `excludedExtensions` lists `copilot` next to the test-only extensions, because it packages copilot through a task of its own. `src/lib/localExtensions.ts` currently removes `copilot` from that set, so the build expects an extension its task list no longer builds.
- `src/package.ts` copies the local extensions plus the marketplace extensions the product configuration declares.
- The vendored runtime reads `product.builtInExtensions` only when the build is not a built artifact, and the type declares it optional.

## Goals / Non-Goals

**Goals:**

- The extension build step produces the local built-in extensions without contacting the marketplace and without building the copilot extension.
- The expected extension set, its assertion and the injected list follow the vendored declaration instead of a build-specific exception.
- The product configuration this build embeds and packages carries no marketplace built-in extension declaration.

**Non-Goals:**

- Dropping any local built-in extension other than copilot, or making the marketplace and copilot skips optional.
- Changing the bundler entry set, externals, profiles, launchers or target platform.
- Removing the server's copilot SDK runtime dependencies, which belong to the agent host rather than to the built-in extension.
- Touching `builtInExtensionsEnabledWithAutoUpdates`, which is a different key; it keeps naming `GitHub.copilot-chat` and has no effect without a gallery.

## Decisions

**Package non-native local extensions with upstream's exported stream.** Replace `compile-non-native-extensions-build` in the task list with a step that imports `packageNonNativeLocalExtensionsStream` and the gulp facade from the vendored build, pipes the stream into `deps/vscode/.build`, and waits for it to finish. The step runs with the vendored root as working directory, because upstream resolves the extension glob, the shared dependency folders and the destination against it. *Alternative:* run `pnpm run gulp bundle-non-native-extensions-build` — rejected, the task is not registered. *Alternative:* reach into the exported composite's `_tasks` to drop the marketplace task — rejected, that is internal structure. *Alternative:* run the composite and neutralize the marketplace stream — rejected, there is no hook for it.

**Stop building and expecting the copilot extension.** `compile-copilot-extension-build` stays out of the task list, and `readLocalExtensions` no longer removes `copilot` from upstream's `excludedExtensions`, so the expected set is the vendored declaration as it stands. *Alternative:* keep copilot — rejected, it needs a task of its own and is the largest part of the artifact.

**Leave the rest of the expected extension set alone.** The built-extension assertion, the injected list scan and the parity check keep covering every other local built-in extension, so a missing extension still fails the build by name.

**Delete the marketplace keys from the product configuration, and assert their absence.** `buildProductConfiguration` removes `builtInExtensions` and `webBuiltInExtensions` alongside the gallery and telemetry keys, and the packaged product is checked for them. *Alternative:* keep the keys with empty arrays — rejected, an empty declaration still reads as a marketplace declaration and leaves packaging with a special case.

**Remove the marketplace branch in packaging instead of leaving it inert.** `copyExtensions` copies the local extension set only; the platform and client-only filtering of marketplace entries goes with it, while the missing-extension failure stays.

**Keep the rest of the extension task list.** `copy-codicons`, the two name-compilation tasks, `compile-native-extensions-build` and `compile-extension-media-build` stay. The native task and the new step both emit the shared extension dependency folder stream, as the two upstream streams did before.

**This change's spec deltas need the base specs to exist.** The deltas use `MODIFIED` against `vscode-source-bundle` and `server-artifact-packaging`, which today exist only inside the unarchived `build-vscode-server` change; `openspec validate` reports that archiving this change before those specs reach `openspec/specs/` would be refused. Archiving or syncing `build-vscode-server` is a prerequisite for archiving this change, not a code change of its own.

## Risks / Trade-offs

- **The new step depends on upstream's stream and on the process working directory** → it reuses the vendored modules the build already imports, and the built-extension assertion fails by name when the stream produces less than expected.
- **A submodule bump can change the exported stream or the path resolution it relies on** → submodule upgrades stay a reviewable event, and the assertion after the step turns a silent gap into a build failure.
- **The artifact loses the marketplace built-in extensions and copilot, so JavaScript debugging and copilot chat are not built in** → accepted; the README states the set, and extensions can still be installed from files.
- **The product configuration still names `GitHub.copilot-chat` in `builtInExtensionsEnabledWithAutoUpdates`** → left as is; without an extension gallery nothing acts on it.
- **The artifact is no longer comparable to upstream's `reh-web` extension scope** → accepted for this change.

## Migration Plan

Rebuild and repackage: the artifact's `extensions/` directory loses the three marketplace extensions and copilot, and keeps every other local built-in extension. Rollback is restoring `compile-non-native-extensions-build` and `compile-copilot-extension-build` in the task list, the copilot exception in `readLocalExtensions`, and the marketplace keys in the product configuration. The base change `build-vscode-server` must be archived or synced before this change is archived.

## Open Questions

None.
