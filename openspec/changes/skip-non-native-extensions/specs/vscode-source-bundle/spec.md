# Spec Delta

## MODIFIED Requirements

### Requirement: Product configuration injection
Bundles SHALL embed this project's product configuration under this project's own product name, and SHALL NOT embed an extension gallery, a telemetry endpoint or marketplace built-in extension declarations.

#### Scenario: Project identity present, marketplace absent
- **WHEN** bundles are produced
- **THEN** the embedded product configuration carries this project's product name and contains no extension gallery, no telemetry endpoint and no marketplace built-in extension declarations

## ADDED Requirements

### Requirement: Marketplace extensions are not downloaded
The extension build step SHALL package every local built-in extension the vendored source packages for a server build, SHALL NOT download marketplace extensions, and SHALL NOT build the copilot extension.

#### Scenario: Local extensions packaged
- **WHEN** the extension build step completes
- **THEN** the extension build directory holds every local built-in extension the vendored source packages for a server build, except the test-only ones

#### Scenario: No marketplace download
- **WHEN** the extension build step runs
- **THEN** no marketplace built-in extension is downloaded

#### Scenario: No copilot extension
- **WHEN** the extension build step completes
- **THEN** the extension build directory holds no copilot extension
