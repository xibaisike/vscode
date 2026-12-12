# vscode-server-build

Builds a self-contained VS Code server for linux-x64 from the vendored VS Code sources in
`deps/vscode`, and serves the browser workbench from it.

## Prerequisites

- Node.js 24. The vendored source pins an exact version in `deps/vscode/.nvmrc`; the install
  refuses to run on another version unless `VSCODE_SERVER_BUILD_ALLOW_NODE_MISMATCH=1` is set.
- pnpm. The vendored workspace pins its own version through `packageManager`, which pnpm switches
  to on its own.
- Network access, for the vendored install.
- A C/C++ toolchain and the system libraries the vendored native modules compile against. On
  Debian and Ubuntu the install fails without `pkg-config`, `libx11-dev`, `libxkbfile-dev` and
  `libkrb5-dev`:

  ```sh
  sudo apt-get install -y pkg-config libx11-dev libxkbfile-dev libkrb5-dev
  ```

## Commands

Run from the repository root:

```sh
pnpm install                                                  # this build package
pnpm --filter vscode-server-build run install-vendored        # installs deps/vscode
pnpm --filter vscode-server-build run build-extensions        # fills deps/vscode/.build/extensions
pnpm --filter vscode-server-build run bundle --profile production
pnpm --filter vscode-server-build run package                 # assembles the artifact
```

`pnpm --filter vscode-server-build run build` runs all four steps in order.

## Bundling profiles

| Profile       | Bundles    | Messages                    | Output                                          |
| ------------- | ---------- | --------------------------- | ----------------------------------------------- |
| `development` | unminified | inline, with source maps    | `.build/out-vscode-server-web`                  |
| `production`  | minified   | localization metadata files | `.build/out-vscode-server-web-min`              |

```sh
pnpm --filter vscode-server-build run bundle --profile development
pnpm --filter vscode-server-build run bundle --profile production
```

`package` consumes the production bundles, because the artifact stamps the localization metadata
hash of their `nls.keys.json` and `nls.messages.json`.

## Packaging

The artifact is written to `.build/vscode-server-linux-x64` and holds the bundles under `out/`, the
built-in extensions under `extensions/`, the runtime dependencies under `node_modules/`, the
metadata, and the launchers under `bin/`. Packaging only supports linux-x64: passing another
`--platform` or `--arch` reports the supported target.

The build packages every local built-in extension of the vendored source except the test-only ones
and `copilot`, and downloads no marketplace built-in extension, so the artifact ships neither the
marketplace extensions nor copilot. Extensions can still be installed from files.

The launchers run on the Node.js of the system and refuse to start on another major version:

```sh
packages/vscode-server-build/.build/vscode-server-linux-x64/bin/vscode-server --port 8080
```

Set `VSCODE_SERVER_NODE` to run them with another Node.js binary.
