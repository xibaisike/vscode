# Spec Delta

## MODIFIED Requirements

### Requirement: Pre-publish verification
Before publishing, the workflow SHALL build, install and verify each target on a matching platform and architecture runner, install each tarball into a throwaway project with registry access, start the installed server, and require that the installed package holds no browser workbench document or bundle, that the installed server reports the commit of its bundles at `/version`, and that it answers `/` with 404.

#### Scenario: A verified package is published
- **WHEN** every target's installed package holds no workbench document or bundle and its installed server reports its commit and serves no workbench document
- **THEN** the workflow proceeds to publish the target packages

#### Scenario: Verification fails
- **WHEN** any target's installed package holds a workbench document or bundle, or its installed server does not report its commit or serves a workbench document
- **THEN** the workflow fails and nothing is published
