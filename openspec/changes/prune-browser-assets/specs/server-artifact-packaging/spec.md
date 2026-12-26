# Spec Delta

## MODIFIED Requirements

### Requirement: Self-contained distribution directory
Packaging SHALL assemble the bundles, built-in extensions, runtime dependencies, launcher scripts and metadata into one directory that runs without the vendored source checkout.

#### Scenario: Artifact runs without the checkout
- **WHEN** the packaged artifact is started from a location that cannot read the vendored source
- **THEN** the server starts and reports the commit of its bundles at `/version`

## ADDED Requirements

### Requirement: Server ships no browser workbench
The artifact SHALL NOT contain the workbench document or the workbench bundle, and packaging SHALL fail when the artifact holds either of them. A started server SHALL report the commit of its bundles at `/version` and SHALL answer `/` with 404.

#### Scenario: No web UI is served
- **WHEN** the packaged server is started and its root path is requested
- **THEN** the server answers 404 and serves no workbench document

#### Scenario: Server reports its identity
- **WHEN** the packaged server is started and `/version` is requested
- **THEN** the server answers with the commit stamped into the artifact's product metadata

#### Scenario: Workbench reappears in the artifact
- **WHEN** packaging finds a workbench document or a workbench bundle in the artifact
- **THEN** packaging fails and names the file

## REMOVED Requirements

### Requirement: Server serves the browser workbench
**Reason**: this product ships a server and no browser client, so the artifact holds no workbench document or bundle for the server to serve, and the server answers its HTTP and websocket API only.

**Migration**: a consumer that needs the browser workbench builds it from the entry set and the server-and-web resource set this change removes, which is a rollback of this change rather than a configuration of it.
