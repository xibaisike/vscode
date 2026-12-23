# Spec Delta

## Purpose

Defines how the packaged server distributions become the published npm packages `@rustty/vscode-server-worker-${platform}-${arch}`: the publish manifest and its declared dependencies, the tarball and its contents, what installing the package requires, when publishing may run, the checks before and after publishing, and how the workflow authenticates.

## ADDED Requirements

### Requirement: Published package identity
The workflow SHALL publish one public package per supported target, named `@rustty/vscode-server-worker-${platform}-${arch}` for linux-x64, darwin-x64, darwin-arm64 and win32-x64, all at the version its dispatch input names and under the dist-tag that input names.

#### Scenario: A new version is published
- **WHEN** the workflow is dispatched with a version and a dist-tag, and every target build and verification succeeds
- **THEN** the registry holds `@rustty/vscode-server-worker-linux-x64`, `@rustty/vscode-server-worker-darwin-x64`, `@rustty/vscode-server-worker-darwin-arm64` and `@rustty/vscode-server-worker-win32-x64` at that version under that dist-tag

#### Scenario: No version is given
- **WHEN** the workflow is dispatched without a version
- **THEN** the workflow fails and publishes nothing

#### Scenario: One target fails to build
- **WHEN** any target build or its verification fails
- **THEN** the workflow fails and publishes no target package

### Requirement: Publish manifest identity
The manifest in each published package SHALL name its platform-specific package, SHALL carry the dispatched version, and SHALL omit `private` and `packageManager`.

#### Scenario: Manifest fields
- **WHEN** a publish manifest is written for a target
- **THEN** its `name` is `@rustty/vscode-server-worker-${platform}-${arch}`, its `version` equals the dispatched version, and it declares neither `private` nor `packageManager`

#### Scenario: Installing does not switch the consumer's package manager
- **WHEN** a consumer installs the published package
- **THEN** the install does not change the package manager the consumer's project uses

### Requirement: Publish manifest platform and entry point
The published manifest SHALL declare `os` as the target platform, `cpu` as the target architecture, `engines.node` as Node.js 24, and a `bin` entry that runs the packaged server launcher for that platform.

#### Scenario: Platform and runtime are declared
- **WHEN** the publish manifest is inspected
- **THEN** `os` matches the target platform, `cpu` matches the target architecture, and `engines.node` accepts Node.js 24 and no other major version

#### Scenario: Server launcher is exposed
- **WHEN** a consumer installs the published package
- **THEN** the package exposes the server launcher as the `vscode-server` command, backed by an executable `bin/vscode-server` on POSIX targets and by `bin/vscode-server.cmd` on Windows

#### Scenario: Install on another platform
- **WHEN** the published package is installed on a platform or architecture other than the one it targets
- **THEN** the install is refused because the package declares another platform or architecture

### Requirement: Declared dependencies
The published manifest SHALL declare one `dependencies` entry for every package the distribution holds in its top-level `node_modules` and in `extensions/node_modules`, at the exact version the distribution holds.

#### Scenario: Every runtime package is declared
- **WHEN** the publish manifest is written
- **THEN** `dependencies` holds one entry for every package in the distribution's top-level `node_modules`, each at that package's version

#### Scenario: The shared extension dependencies are declared
- **WHEN** the publish manifest is written
- **THEN** `dependencies` holds one entry for every package in `extensions/node_modules`, each at that package's version

#### Scenario: A package has no version
- **WHEN** a package in those directories declares no version
- **THEN** the workflow fails and publishes nothing

### Requirement: Nested dependency trees are left to npm
The published manifest SHALL NOT declare a package that the distribution holds only inside another package's `node_modules`, and npm SHALL resolve those packages from the package that requires them.

#### Scenario: Nested copies are not declared
- **WHEN** the publish manifest is written
- **THEN** no package that appears only inside another package's `node_modules` is declared

#### Scenario: npm installs the nested copies
- **WHEN** the published package is installed
- **THEN** every package that requires a version conflicting with the root gets its own nested copy

### Requirement: Publish manifest keeps the packaged fields
The published manifest SHALL keep every packaged field that the publish manifest does not set, including `type: module`, and SHALL declare no `optionalDependencies`, `peerDependencies` or `bundleDependencies`.

#### Scenario: Unrelated fields are unchanged
- **WHEN** the publish manifest is written
- **THEN** every packaged field other than `name`, `version`, `private`, `packageManager` and the added platform, runtime, `bin` and `dependencies` fields is unchanged

#### Scenario: Still an ES module
- **WHEN** the published manifest is inspected
- **THEN** it declares `type: module` and declares no `optionalDependencies`, `peerDependencies` or `bundleDependencies`

### Requirement: The tarball holds no dependency tree
The published tarball SHALL NOT contain a `node_modules` directory at any depth.

#### Scenario: No runtime dependency tree
- **WHEN** the tarball is inspected
- **THEN** it holds no `package/node_modules` directory

#### Scenario: No shared extension dependency tree
- **WHEN** the tarball is inspected
- **THEN** it holds no `package/extensions/node_modules` directory

### Requirement: The tarball carries the distribution's own files
The published tarball SHALL contain the bundles, the built-in extensions, the launchers, `product.json`, the publish manifest and the resources.

#### Scenario: Bundles, launchers and metadata are present
- **WHEN** the tarball is inspected
- **THEN** `package/out/server-main.js`, the launchers under `package/bin` for that platform, `package/product.json`, `package/package.json` and `package/resources` are present, and the POSIX server launcher carries its executable bit

#### Scenario: Built-in extensions are present
- **WHEN** the tarball is inspected
- **THEN** every built-in extension of the distribution is present under `package/extensions`

#### Scenario: A file of the distribution is missing
- **WHEN** any of those files or directories is absent from the tarball
- **THEN** the workflow fails and publishes nothing

### Requirement: What installing the package requires
Installing a published package SHALL need Node.js 24, access to the npm registry and the native build toolchain of its target platform, and SHALL NOT need the vendored source checkout.

#### Scenario: Install without the vendored source
- **WHEN** the published package is installed in a directory that cannot read the vendored source
- **THEN** npm fetches the declared dependencies, builds the native ones, and the package is installed

#### Scenario: Native modules are built on the consumer's machine
- **WHEN** the published package is installed
- **THEN** the dependencies that rebuild with node-gyp are compiled during that install

### Requirement: Pre-publish verification
Before publishing, the workflow SHALL build, install and verify each target on a matching platform and architecture runner, install each tarball into a throwaway project with registry access, start the installed server, and require that it serves the browser workbench document and the assets that document references.

#### Scenario: A verified package is published
- **WHEN** every target's installed server serves the workbench document and the workbench bundle that document references
- **THEN** the workflow proceeds to publish the target packages

#### Scenario: Verification fails
- **WHEN** any target's installed server does not serve the workbench document or its referenced bundle
- **THEN** the workflow fails and nothing is published

### Requirement: Declared dependencies are installed
Before publishing, the workflow SHALL confirm that the installed package holds every declared dependency at its declared version.

#### Scenario: Dependencies match the manifest
- **WHEN** the tarball is installed
- **THEN** every entry of `dependencies` is present in the installed tree at the declared version

#### Scenario: A dependency is missing or differs
- **WHEN** a declared dependency is absent from the installed tree or is installed at another version
- **THEN** the workflow fails and publishes nothing

### Requirement: Bundle externals resolve after install
Before publishing, the workflow SHALL confirm that every external import of the production bundle manifest resolves in the installed tree, treating Node.js builtins and the packages the vendored module-ignore rules exclude as resolved.

#### Scenario: Externals resolve
- **WHEN** the tarball is installed
- **THEN** every external import of the production bundle manifest resolves from the installed tree

#### Scenario: An external cannot be resolved
- **WHEN** an external import has no matching package in the installed tree and the vendored module-ignore rules do not exclude it
- **THEN** the workflow fails and publishes nothing

### Requirement: Inputs and registry are checked before the build
The workflow SHALL validate its inputs and the registry for every target package before it starts the build, and SHALL fail without building when the version is not valid semver, when that version already exists on the registry for any target package, when a prerelease version is paired with the `latest` dist-tag, or when the npm token is absent.

#### Scenario: The version already exists
- **WHEN** the dispatched version is already published for any target package
- **THEN** the workflow fails before it builds and reports that version exists

#### Scenario: The version is not valid semver
- **WHEN** the dispatched version is not a valid semantic version
- **THEN** the workflow fails before it builds

#### Scenario: A prerelease is paired with latest
- **WHEN** the dispatched version is a prerelease and the dispatched dist-tag is `latest`
- **THEN** the workflow fails before it builds

#### Scenario: The token is missing
- **WHEN** the repository has no npm token secret
- **THEN** the workflow fails before it builds

### Requirement: Publishing runs only from a trusted ref
The workflow SHALL run only when it is dispatched on the repository's default branch, and SHALL NOT run on pull requests or on any other event, so that no fork can reach the npm token.

#### Scenario: Dispatched on the default branch
- **WHEN** the workflow is dispatched on the default branch
- **THEN** it runs and may publish

#### Scenario: A pull request is opened
- **WHEN** a pull request is opened, synchronized or reopened
- **THEN** the publish workflow does not run

#### Scenario: Dispatched on another branch
- **WHEN** the workflow is dispatched on a branch other than the default branch
- **THEN** it fails without building and publishes nothing

### Requirement: Registry authentication
The workflow SHALL authenticate to the registry with the repository's npm token secret, and SHALL NOT write that token into the repository, the workflow logs or the published package.

#### Scenario: The token comes from the secret
- **WHEN** the workflow publishes
- **THEN** it authenticates to the registry with the repository's npm token secret

#### Scenario: The token is not exposed
- **WHEN** the workflow logs and the published tarball are inspected
- **THEN** neither contains the token value

### Requirement: The published result is confirmed
After publishing, the workflow SHALL confirm on the registry that each target package's version exists and that its dist-tag resolves to it, and SHALL fail when either does not hold.

#### Scenario: The registry confirms the release
- **WHEN** the registry resolves the dist-tag to the published version
- **THEN** the workflow succeeds

#### Scenario: The dist-tag does not resolve
- **WHEN** the registry does not resolve the dist-tag to the published version
- **THEN** the workflow fails
