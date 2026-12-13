# Spec Delta

## MODIFIED Requirements

### Requirement: Server and web workbench coverage
The build SHALL emit bundles for the server processes other than the agent host processes, the browser workbench, the web workers and the keyboard layouts, and SHALL NOT emit a bundle for an agent host process entry.

#### Scenario: Full entry set emitted
- **WHEN** the bundle step completes
- **THEN** the output contains a bundle for each declared server process entry, the browser workbench entry, each web worker entry and each keyboard layout entry

#### Scenario: No agent host bundle
- **WHEN** the bundle step completes
- **THEN** the output contains no bundle for an agent host process entry

#### Scenario: Unknown entry point
- **WHEN** an entry point the build names does not exist in the vendored source
- **THEN** the build fails and reports which entry point is missing

### Requirement: Entry set parity with the vendored source
The emitted entry set SHALL match the entry set the vendored source's own server-and-web build target declares for the checked-out commit, except for the agent host entries this project excludes.

#### Scenario: Parity holds
- **WHEN** the bundle step completes
- **THEN** the set of emitted entry bundles equals the vendored source's server-and-web entry set without the excluded agent host entries

#### Scenario: Parity breaks after a source upgrade
- **WHEN** the vendored source changes its server-and-web entry set and the build's entry list is not updated
- **THEN** the build reports the difference instead of silently emitting a different set

#### Scenario: Excluded entry is declared
- **WHEN** the build's entry list declares an agent host entry
- **THEN** the build fails and reports that the entry is excluded

## ADDED Requirements

### Requirement: Agent and sessions source is excluded from the bundles
No bundle SHALL contain code from the vendored source's agent host platform or its sessions application, nor the workbench agent and sessions surface that depends on them, nor the agent host crypto assets.

#### Scenario: Excluded module is absent
- **WHEN** the bundle step completes
- **THEN** no module of the excluded source trees appears in the bundle output or in the module graph of any bundle

#### Scenario: Kept code needs an excluded module
- **WHEN** a module that stays in the build imports something from an excluded tree that the build does not provide
- **THEN** the build fails and reports the importing module and the excluded module

### Requirement: The workbench exposes no agent surfaces
The built workbench SHALL register no agent host service, no agent session view or command, and no agent-driven chat contribution.

#### Scenario: Workbench loads without agent surfaces
- **WHEN** the built workbench is opened
- **THEN** it loads and shows no agent host, agent session or agent-driven chat surface

### Requirement: Excluded resources stay out of the output
The bundle output SHALL NOT contain assets that belong to the excluded source trees.

#### Scenario: Excluded assets absent
- **WHEN** the bundle step completes
- **THEN** no file of the excluded source trees exists in the bundle output
