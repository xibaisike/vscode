# Spec Delta

## MODIFIED Requirements

### Requirement: Runtime dependencies are present and pruned
The artifact SHALL contain the server's production dependencies so that every external import resolves at runtime, SHALL exclude files the vendored source's module-ignore rules exclude, and SHALL NOT ship agent-only dependencies or the copilot runtime.

#### Scenario: External imports resolve
- **WHEN** the packaged server starts
- **THEN** every external import in the bundles resolves from the artifact's own dependency set

#### Scenario: Ignored files are absent
- **WHEN** packaging completes
- **THEN** files matched by the vendored source's module-ignore rules for the target platform are not in the artifact

#### Scenario: Unresolvable external import
- **WHEN** an external import has no matching package in the artifact's dependency set
- **THEN** packaging fails and reports which package is missing

#### Scenario: Agent-only dependencies absent
- **WHEN** packaging completes
- **THEN** no agent-only dependency and no copilot runtime file is present in the artifact

## ADDED Requirements

### Requirement: The artifact runs no agent host
The packaged server SHALL start without an agent host process and SHALL expose no agent host channel.

#### Scenario: Server starts without an agent host
- **WHEN** the packaged server is started
- **THEN** it serves the workbench and no agent host process is running
