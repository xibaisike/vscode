# vscode-server-build

Builds a self-contained VS Code server for linux-x64, darwin-x64, darwin-arm64 and win32-x64
from the vendored VS Code sources in `deps/vscode`. The artifact is the server alone: it holds no
browser workbench.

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

  On macOS the Xcode command line tools provide the toolchain. On Windows the Visual Studio C++
  build tools and Python are required. Packaging runs on the target platform and architecture,
  because the installed dependencies and built-in extensions contain native binaries for the host.

## Commands

Run from the repository root:

```sh
pnpm install                                                  # this build package
pnpm --filter vscode-server-build run install-vendored        # installs deps/vscode
pnpm --filter vscode-server-build run build-extensions        # fills deps/vscode/.build/extensions
pnpm --filter vscode-server-build run bundle --profile production
pnpm --filter vscode-server-build run package --profile production   # assembles the artifact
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

`package` takes the same `--profile` and consumes the bundles of that profile. Only the production
bundles get a localization metadata hash in `product.json`, because they are the only ones holding
`nls.keys.json` and `nls.messages.json`.

## Packaging

The artifact is written to `.build/vscode-server-${platform}-${arch}` and holds the bundles under
`out/`, the built-in extensions under `extensions/`, the runtime dependencies under `node_modules/`,
the metadata, and the launchers under `bin/`.

Supported targets are linux-x64, darwin-x64, darwin-arm64 and win32-x64. `package` defaults to the
host platform and architecture, and fails when `--platform` or `--arch` names an unsupported target
or a target other than the host:

```sh
pnpm --filter vscode-server-build run package --profile production --platform linux --arch x64
```

The build packages every local built-in extension of the vendored source except the test-only ones,
`copilot` and the extensions `src/lib/builtinExtensions.ts` excludes (`git`, `git-base`, `github`,
`github-authentication`, `microsoft-authentication` and `theme-*`), and downloads no marketplace
built-in extension, so the artifact ships neither the marketplace extensions nor copilot. Extensions
can still be installed from files.

The launchers run on the Node.js of the system and refuse to start on another major version. POSIX
targets use sh on Linux and bash on macOS, where they resolve their location through a symlink-safe
`realdir` helper; Windows targets use `.cmd` launchers that start the server through a Node helper:

```sh
packages/vscode-server-build/.build/vscode-server-linux-x64/bin/vscode-server --port 8080
```

```powershell
packages\vscode-server-build\.build\vscode-server-win32-x64\bin\vscode-server.cmd --port 8080
```

Set `VSCODE_SERVER_NODE` to run them with another Node.js binary.

## Server without the browser workbench

The artifact is a server, not a web client. The bundle step copies the vendored server resource set
rather than the server-and-web one, so the terminal shell integration scripts stay in the output
while the workbench document, the webview preload scripts and the browser media do not, and the entry
set holds the server processes and the worker entries without the browser workbench, the browser web
workers it loads or the keyboard layouts.

A server serves a web UI only when it finds `out/vs/code/browser/workbench/workbench.html`, so the
artifact answers `/` with 404 and exposes its HTTP API only: `/version` reports the commit of the
bundles and the extension host endpoints answer over the websocket connection. Started with `--host`
and `--port`, it therefore prints no web UI address. `package` fails when the artifact holds the
workbench document or its bundle, so the prune cannot silently regress.

## Excluded agent and sessions surface

This product does not accept the VS Code agent and sessions features, so the build leaves them out.
`src/lib/exclusions.ts` holds the excluded source:

- the agent host and sessions layers: `vs/sessions`, `vs/platform/agentHost`,
  `vs/workbench/contrib/sessions` and `vs/workbench/services/agentHost`;
- the chat contributions that exist for agents: `vs/workbench/contrib/chat` and the agent-only chat
  contributions, plus the extension host API files for remote agent hosts, chat agents and the
  browser tunnel proxy;
- the agent host server entry points, so the artifact starts no agent host process.

An excluded module resolves to an empty module, or - when kept code still imports a symbol from it -
to a generated stub that exports exactly the names those importers use and binds them to one inert,
side-effect-free value. A stub also carries the module's own service identifiers and extension host
customers: it binds the real identifiers the excluded module declared and registers an inert
implementation for each, so kept code that injects one still resolves it. A bundle that builds its
services from the global registries gets the registrations of the excluded modules that never enter
it, which is why the workbench still starts. The artifact therefore runs no agent host and exposes no
agent, session or agent-driven chat surface. Packaging ships only the dependencies the bundles
import, plus the packages a running server loads by name (`@vscode/native-watchdog`), so the
agent-only packages and the copilot runtime stay out of `node_modules/`. `deps/vscode` is never
modified.

A submodule upgrade surfaces drift as a build failure instead of a silently different product:

- a kept module importing a name the stub does not export fails the bundle and names the importer
  and the excluded module;
- an entry list that differs from the vendored server-and-web entries minus the excluded ones fails
  the bundle;
- a module of an excluded tree in any bundle's module graph, an excluded path in the output or in
  the artifact, and an agent-only package that no bundle imports each fail the build.

```sh
pnpm --filter vscode-server-build run bundle --profile production
pnpm --filter vscode-server-build run package --profile production
```
