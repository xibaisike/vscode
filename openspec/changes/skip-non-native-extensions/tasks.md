# Tasks

## 1. Local built-in extensions without the marketplace and copilot

- [x] 1.1 Replace `compile-non-native-extensions-build` in `src/extensions.ts` with a step that packages non-native local extensions through the vendored `packageNonNativeLocalExtensionsStream` and gulp facade into `deps/vscode/.build`, with the vendored root as working directory, and keep `compile-copilot-extension-build` out of the task list; verify `pnpm --filter vscode-server-build run build-extensions` completes, its output contains no marketplace download, and `.build/extensions` holds every local built-in extension except the test-only ones and copilot, and no marketplace extension.
- [x] 1.2 Stop expecting the copilot extension in `src/lib/localExtensions.ts`; verify the extension step's assertion passes on the reduced set and reports the local extension count, and `pnpm --filter vscode-server-build run bundle --profile production` reports a scanned list that matches `.build/extensions`.
- [x] 1.3 Update the build package README to drop the marketplace network prerequisite and state which built-in extensions the artifact ships; verify the documented commands still run as written.

## 2. Product configuration and packaging

- [x] 2.1 Remove `builtInExtensions` and `webBuiltInExtensions` from the product configuration in `src/lib/product.ts` and assert their absence for both the embedded and the packaged configuration; verify the production bundle and the artifact's `product.json` carry neither key.
- [x] 2.2 Remove the marketplace branch from `copyExtensions` in `src/package.ts` so it copies the local extension set only, keeping the missing-extension failure; verify packaging reports the extension name when an expected extension is removed from `.build/extensions`.

## 3. Integration

- [x] 3.1 Run the full pipeline with `pnpm --filter vscode-server-build run build` and start the packaged server; verify the workbench URL returns the workbench document and the assets it references, and the artifact's `extensions/` holds every local built-in extension except the test-only ones and copilot, and no marketplace extension.
- [x] 3.2 Start the artifact from a location that cannot read `deps/vscode`; verify the server starts and serves the workbench.

## Workflow follow-up

- Archive or sync `build-vscode-server` first, so `openspec/specs/` holds the capabilities this change's deltas modify; archiving this change before that is refused.
- Archive this change once the project's review requirements are satisfied.
