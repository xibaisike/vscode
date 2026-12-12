# Proposal

## Why

The extension build step runs upstream's `compile-non-native-extensions-build`, a gulp series that downloads three marketplace built-in extensions (`ms-vscode.js-debug`, `ms-vscode.js-debug-companion`, `ms-vscode.vscode-js-profile-table`) over the network and then packages every local built-in extension without native dependencies. This project ships no extension gallery, so the download buys nothing and is the slowest, most failure-prone part of the build. The in-tree copilot extension is built by a task of its own and is the largest part of the artifact, so this build drops it as well.

## What Changes

- The extension build step no longer runs the marketplace download: it packages the local built-in extensions without native dependencies itself, with the vendored source's own stream, and never downloads a marketplace extension.
- The extension build step no longer runs `compile-copilot-extension-build`, and the build no longer expects the copilot extension in the extension build directory or in the artifact.
- Every other local built-in extension the vendored source packages for a server build stays in the artifact, except the test-only ones; the three marketplace built-in extensions and copilot are gone.
- The product configuration this build embeds and packages no longer declares the marketplace `builtInExtensions` (or `webBuiltInExtensions`), so packaging neither downloads nor requires them.
- Bundles keep embedding exactly the built-in extensions present in the extension build directory.
- Documentation: the build no longer needs network access for marketplace built-in extensions, and the artifact's built-in extension set is stated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

The capability specs exist only inside the unarchived `build-vscode-server` change, so these deltas target the same capability paths.

- `vscode-source-bundle`: the embedded product configuration declares no marketplace built-in extensions, and the extension build step neither downloads marketplace extensions nor builds the copilot extension.
- `server-artifact-packaging`: the artifact includes every local built-in extension except the test-only ones and copilot, and no marketplace extension.

## Impact

- `packages/vscode-server-build/src/extensions.ts` (the non-native packaging step replaces the composite gulp task, and the copilot task is gone), `src/lib/localExtensions.ts` (the expected extension set), `src/lib/product.ts` (marketplace built-in extension declarations), `src/package.ts` (the extension set it copies), and the package README.
- The vendored source stays unmodified; no dependencies change. The build still needs network access for the vendored install, but no longer for marketplace extensions.
- The workbench loses the marketplace built-in extensions and the copilot extension, so JavaScript debugging and copilot chat are no longer built in; every other local built-in extension remains, and extensions can still be installed from files. The server's copilot SDK runtime dependencies are unaffected.
