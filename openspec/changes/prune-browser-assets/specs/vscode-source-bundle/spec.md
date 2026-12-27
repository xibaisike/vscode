# Spec Delta

## MODIFIED Requirements

### Requirement: Server and web workbench coverage
The build SHALL emit bundles for the server processes and the worker entries this product declares, and SHALL NOT emit a bundle for the browser workbench, for a web worker entry only the browser workbench loads, or for a keyboard layout entry.

#### Scenario: Server entry set emitted
- **WHEN** the bundle step completes
- **THEN** the output contains a bundle for each declared server process entry and each declared worker entry, and no bundle for the browser workbench, for a web worker only the browser workbench loads or for a keyboard layout

#### Scenario: Unknown entry point
- **WHEN** an entry point the build names does not exist in the vendored source
- **THEN** the build fails and reports which entry point is missing

### Requirement: Entry set parity with the vendored source
The emitted entry set SHALL match the entry set the vendored source's own server-and-web build target declares for the checked-out commit, except for the entries this product does not ship.

#### Scenario: Parity holds
- **WHEN** the bundle step completes
- **THEN** the set of emitted entry bundles equals the vendored source's server-and-web entry set without the entries this product does not ship

#### Scenario: Parity breaks after a source upgrade
- **WHEN** the vendored source changes its server-and-web entry set, or adds a browser-only entry, and the build's entry list is not updated
- **THEN** the build reports the difference instead of silently emitting a different set

#### Scenario: Declared entry is not shipped
- **WHEN** the build's entry list declares an entry this product does not ship
- **THEN** the build fails and reports that the entry is excluded

### Requirement: Runtime resources are copied
Non-code resources the bundles need at runtime SHALL be copied into the bundle output at the paths those bundles reference, taken from the vendored server resource set so that the output holds no resource only a browser client loads.

#### Scenario: Server resources present in the output
- **WHEN** the bundle step completes
- **THEN** the terminal shell integration scripts, the process monitoring scripts and the external terminal scripts exist in the output at the paths the bundles reference

#### Scenario: Browser resources absent from the output
- **WHEN** the bundle step completes
- **THEN** the workbench document, the webview preload scripts, the tree-sitter queries and the browser media are not in the output

## REMOVED Requirements

### Requirement: Workbench stylesheet is bundled
**Reason**: the build emits no browser workbench entry, so a workbench-only stylesheet rule would describe an entry that does not exist.

**Migration**: none; the stylesheet rule goes with the entry, and every remaining entry keeps its stylesheets external as before.
