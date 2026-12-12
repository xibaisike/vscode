# Spec Delta

## MODIFIED Requirements

### Requirement: Built-in extensions are included
The artifact SHALL include every local built-in extension of the vendored source except test-only extensions and the copilot extension, and SHALL NOT include any marketplace built-in extension.

#### Scenario: Local extensions included
- **WHEN** packaging completes
- **THEN** every local built-in extension except the test-only ones and copilot is present in the artifact

#### Scenario: No marketplace or copilot extensions
- **WHEN** packaging completes
- **THEN** no marketplace built-in extension and no copilot extension is present in the artifact

#### Scenario: Expected extension missing
- **WHEN** an extension the artifact is expected to include is absent from the extension build directory
- **THEN** packaging fails and reports which extension is missing
