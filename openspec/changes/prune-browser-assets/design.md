# Design

## Context

See proposal.md - Why for motivation.

Facts of the current build and of the vendored source (`deps/vscode` at the checked-out commit) that shape the change:

- `src/lib/entries.ts` declares the server processes, the worker entries, `workbenchEntryPoint` and the three keyboard layout entries; `entryPoints` is what the bundle step runs, and `assertEntryParity` compares it against the entry list of the vendored `build/next/index.ts` `server-web` case.
- `assertEntryParity` filters both sides through `isExcludedEntry`, so an entry only stays out of the emitted set when `src/lib/exclusions.ts` names its source file. Declaring it nowhere fails the bundle as "missing from src/lib/entries.ts"; declaring it in `entries.ts` alone fails it as "excluded by src/lib/exclusions.ts".
- `copyResources(srcDir, outDir, target, minify)` in `build/next/resources.ts` has three resource sets. The `server` set holds the process monitoring scripts, the terminal shell integration scripts and the external terminal scripts. The `server-web` set adds the common patterns (tree-sitter queries, icons, letterpress art, media) and the web HTML, which is where `vs/code/browser/workbench/workbench.html` comes from.
- `compileStandaloneFiles` returns immediately for every target except `desktop`, so it copies nothing either way.
- `vs/server/node/remoteExtensionHostAgentServer.ts` decides `hasWebClient` with `fs.existsSync(FileAccess.asFileUri('vs/code/browser/workbench/workbench.html').fsPath)`, creates `WebClientServer` only then, and answers every path that is not `/version`, `/delay-shutdown` or `/vscode-remote-resource` with 404 when it has no `WebClientServer`. `/version` answers with the commit of the product configuration and is served before the connection token check.
- `src/package.ts` requires `out/vs/code/browser/workbench/workbench.js` in `assertArtifactIsComplete`, and `src/lib/product.ts` already drops `webEndpointUrlTemplate` with the comment that the build serves the workbench itself.
- Both smoke tests start the packaged (or installed) server with `--host 127.0.0.1 --port 8080 --without-connection-token`, fetch `/`, and require the document to reference a loadable `workbench.js`.

## Goals / Non-Goals

**Goals:**

- The bundle, package and both workflow smoke tests describe one product: a server that ships no browser workbench and starts without one.
- The browser assets leave the artifact through the vendored resource and entry sets, not through a delete list, so a submodule bump keeps failing loudly instead of silently changing the artifact.
- The smoke tests keep verifying something the server really does: it starts from the artifact, serves its HTTP API, and serves no web UI.

**Non-Goals:**

- Pruning further server-side surface, such as the three worker entries the build keeps or the extension host bundles.
- Changing the launchers, the profiles, the target matrix, the built-in extension set or the agent and sessions exclusions.
- Removing `vs/server/node/webClientServer.ts` from the bundles; the vendored server imports it unconditionally, and it costs nothing when the artifact holds no workbench document.

## Decisions

**Reconcile the pruned entries through `src/lib/exclusions.ts`.** The dropped entry points are removed from `src/lib/entries.ts` and listed in `excludedModules`, which is the same set `assertEntryParity` reads to know which vendored entries this product does not ship. *Alternative:* a second "unshipped entries" list next to the exclusion set - rejected, the parity check would then have two sources for the same question, and the exclusion set is already the answer to "which paths does this build not ship".

**Copy the vendored server resource set instead of dropping the resource step.** `copyResources(sourceDir, outDir, 'server', minify)` keeps what a running server loads (the terminal shell integration scripts in particular, without which the shell integration of a server-side terminal silently stops working) and leaves out the workbench document, the webview preload scripts, the tree-sitter queries and the browser media. *Alternative:* skip `copyResources` entirely - rejected, it also drops the server's own scripts. *Alternative:* copy `server-web` and prune the workbench document afterwards - rejected, it copies the browser media only to have `pruneExcludedOutput` walk it.

**Assert the workbench is absent, and stop requiring it.** `assertArtifactIsComplete` no longer lists `out/vs/code/browser/workbench/workbench.js` among the required files; a new `assertNoBrowserWorkbench` fails packaging when the artifact holds the workbench document or the workbench bundle. The two files are the whole web client as far as the server is concerned - the document is what makes `hasWebClient` true, and the bundle is what the document loads. *Alternative:* assert the whole `out/vs/code/browser` tree is absent - rejected, the server bundles of other entry points live under `out/vs/code`, and the pair is what decides whether a web UI is served.

**Verify with `/version` and with `/` answering 404.** `/version` is served before the connection token check and reports the commit stamped into `product.json`, so it proves both that the server started from the artifact and that it serves the API. `/` answering 404 proves no `WebClientServer` was created, which is exactly the state this change intends, and the artifact check proves the files are not shipped in the first place. The poll moves from `/` to `/version`, because `/` is expected to fail from the first second. *Alternative:* keep fetching `/` and require a 200 - rejected, that is the behaviour this change removes. *Alternative:* only start the server and check the log line - rejected, the log carries no line when the server has no web client.

**Use `-SkipHttpErrorCheck` on Windows.** The PowerShell smoke test now requests a URL that is expected to answer 404; without `-SkipHttpErrorCheck` `Invoke-WebRequest` throws on 404, and catching the exception would hide a real start-up failure behind the same code path. PowerShell 7 on the `windows-2022` runners supports it.

## Risks / Trade-offs

- **A consumer that pointed a browser at the artifact gets 404** → accepted and documented; the HTTP and websocket API is unchanged, and this is the state the vendored server-only target ships in.
- **A server-side feature that reads one of the dropped resources breaks** → the dropped resources are the workbench document, the webview preload scripts, the tree-sitter queries and the browser media; the first two are loaded by a browser client, the queries by the editor's tree-sitter support in the client, and the media by the workbench stylesheet. The smoke tests start the packaged server on all four targets, so a server-side reader of them fails there.
- **A submodule bump moves a browser asset into the server resource set or adds a browser-only entry** → parity fails by entry name, and packaging fails on a workbench document or bundle that reappears.
- **The Windows smoke test depends on PowerShell 7** → the workflow already uses `shell: pwsh` with `Invoke-WebRequest`, and the runner image ships PowerShell 7.
- **The spec deltas modify capabilities that only exist inside unarchived changes** → archiving this change before `build-vscode-server`, `exclude-agent-and-sessions` and `npm-publish-workflow` reach `openspec/specs/` is refused, as with `skip-non-native-extensions`.

## Migration Plan

Rebuild and repackage: the bundle output loses the workbench bundle and stylesheet, the artifact loses the workbench document and the browser media, and the server starts without a web client. Since the change reaches the artifact through `entries.ts`, `exclusions.ts` and the vendored resource sets, a rollback is the reverse edit listed in the proposal's Impact section.

## Open Questions

None.
