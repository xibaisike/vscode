# Spec Delta

## Purpose

Defines what the packaged server distribution contains and how it is started: built-in extensions, runtime dependencies, launchers, metadata and the supported target platform.

## ADDED Requirements

### Requirement: Self-contained distribution directory
Packaging SHALL assemble the bundles, built-in extensions, runtime dependencies, launcher scripts and metadata into one directory that runs without the vendored source checkout.

#### Scenario: Artifact runs without the checkout
- **WHEN** the packaged artifact is started from a location that cannot read the vendored source
- **THEN** the server starts and serves the browser workbench

### Requirement: Built-in extensions are included
The artifact SHALL include every local built-in extension of the vendored source except test-only extensions, plus the marketplace extensions the product configuration declares for the target platform.

#### Scenario: Local extensions included
- **WHEN** packaging completes
- **THEN** every local built-in extension except the test-only ones is present in the artifact

#### Scenario: Marketplace extensions filtered by platform
- **WHEN** the product configuration declares a marketplace extension that is not available for the target platform
- **THEN** that extension is absent from the artifact

### Requirement: Runtime dependencies are present and pruned
The artifact SHALL contain the server's production dependencies so that every external import resolves at runtime, and SHALL exclude files the vendored source's module-ignore rules exclude.

#### Scenario: External imports resolve
- **WHEN** the packaged server starts
- **THEN** every external import in the bundles resolves from the artifact's own dependency set

#### Scenario: Ignored files are absent
- **WHEN** packaging completes
- **THEN** files matched by the vendored source's module-ignore rules for the target platform are not in the artifact

#### Scenario: Unresolvable external import
- **WHEN** an external import has no matching package in the artifact's dependency set
- **THEN** packaging fails and reports which package is missing

### Requirement: System Node.js runtime
The artifact SHALL NOT ship a Node.js runtime, and its launchers SHALL run on a system Node.js 24.

#### Scenario: Supported runtime
- **WHEN** the server launcher runs under Node.js major version 24
- **THEN** the server starts

#### Scenario: Unsupported runtime
- **WHEN** the server launcher runs under a Node.js major version other than 24
- **THEN** the launcher exits with an error stating that Node.js 24 is required

### Requirement: Launcher scripts
The artifact SHALL provide launchers for the server, the remote CLI, the browser helper and the requirements check, with executable permissions and with product name, version and commit substituted.

#### Scenario: Launchers present and executable
- **WHEN** packaging completes
- **THEN** each launcher exists in the artifact, is executable, and contains this project's product name, version and commit instead of placeholders

### Requirement: Metadata stamping and inlining
The artifact's package metadata SHALL declare an ES module package with no dependency entries, the product metadata SHALL be stamped with commit, build date, version and localization metadata hash, and the bootstrap entries SHALL carry the package metadata inline.

#### Scenario: Metadata stamped
- **WHEN** packaging completes
- **THEN** the product metadata in the artifact reports the commit, build date, version and localization metadata hash of the build

#### Scenario: Bootstrap entries carry package metadata
- **WHEN** the packaged server starts
- **THEN** the bootstrap entries read their package metadata from the bundle itself rather than from a file in the artifact

### Requirement: Supported target platform
Packaging SHALL target linux-x64.

#### Scenario: Supported target
- **WHEN** packaging runs for linux-x64
- **THEN** an artifact is produced

#### Scenario: Unsupported target
- **WHEN** packaging is invoked for another platform or architecture
- **THEN** it exits with an error naming linux-x64 as the supported target

### Requirement: Server serves the browser workbench
The packaged server SHALL serve the browser workbench over HTTP from the artifact.

#### Scenario: Workbench document served
- **WHEN** the packaged server is started and its workbench URL is requested
- **THEN** the server responds with the workbench document and the assets it references
