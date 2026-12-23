# Spec Delta

## Purpose

Defines how the vendored VS Code source under `deps/vscode` is turned into server and web workbench bundles that this project owns: which entry bundles exist, what stays external, what metadata is injected, and how build profiles differ.

## ADDED Requirements

### Requirement: Server and web workbench coverage
The build SHALL emit bundles for the server processes, the browser workbench, the web workers and the keyboard layouts.

#### Scenario: Full entry set emitted
- **WHEN** the bundle step completes
- **THEN** the output contains a bundle for each server process entry, the browser workbench entry, each web worker entry and each keyboard layout entry

#### Scenario: Unknown entry point
- **WHEN** an entry point the build names does not exist in the vendored source
- **THEN** the build fails and reports which entry point is missing

### Requirement: Entry set parity with the vendored source
The emitted entry set SHALL match the entry set the vendored source's own server-and-web build target declares for the checked-out commit.

#### Scenario: Parity holds
- **WHEN** the bundle step completes
- **THEN** the set of emitted entry bundles equals the entry set declared by the vendored source's server-and-web target

#### Scenario: Parity breaks after a source upgrade
- **WHEN** the vendored source changes its server-and-web entry set and the build's entry list is not updated
- **THEN** the build reports the difference instead of silently emitting a different set

### Requirement: Workbench stylesheet is bundled
The browser workbench entry SHALL carry its stylesheet with it rather than depending on an unbundled stylesheet at runtime.

#### Scenario: Stylesheet emitted alongside the script
- **WHEN** the bundle step completes
- **THEN** the browser workbench entry has an emitted stylesheet next to its script

### Requirement: Native and binary packages stay external
Packages that ship native code, WebAssembly or platform binaries SHALL NOT be inlined into bundles and SHALL be left as external imports.

#### Scenario: External import preserved
- **WHEN** a bundle imports a package that ships native code, WebAssembly or a platform binary
- **THEN** the emitted bundle references that package as an external import and contains none of its code

#### Scenario: Everything else is inlined
- **WHEN** a bundle imports a package that ships neither native code, WebAssembly nor a platform binary
- **THEN** the emitted bundle contains that package's code

### Requirement: Product configuration injection
Bundles SHALL embed this project's product configuration under this project's own product name, and SHALL NOT embed an extension gallery or a telemetry endpoint.

#### Scenario: Project identity present, marketplace absent
- **WHEN** bundles are produced
- **THEN** the embedded product configuration carries this project's product name and contains no extension gallery and no telemetry endpoint

### Requirement: Build identity stamping
Bundles SHALL embed the version, commit and build date of the vendored source they were built from.

#### Scenario: Identity matches the checkout
- **WHEN** a build completes
- **THEN** the embedded product configuration reports the version, commit and date of the checked-out vendored source

### Requirement: Built-in extension list injection
The web-facing bundles SHALL embed the list of built-in extensions present in the extension build directory, except those excluded by `excludedBuiltinExtensionPatterns`.

#### Scenario: Extensions present
- **WHEN** the extension build directory contains built-in extensions
- **THEN** the embedded list contains exactly those extensions that are not excluded

#### Scenario: Extensions absent
- **WHEN** the extension build directory does not exist
- **THEN** the embedded list is empty and the build reports that no built-in extensions were found

### Requirement: Development and production profiles
The build SHALL offer a development profile that emits unminified bundles with source maps, and a production profile that emits minified bundles.

#### Scenario: Development profile
- **WHEN** the build runs in the development profile
- **THEN** the emitted bundles are unminified and accompanied by source maps

#### Scenario: Production profile
- **WHEN** the build runs in the production profile
- **THEN** the emitted bundles are minified

### Requirement: Localized messages in the production profile
The production profile SHALL externalize user-visible messages into localization metadata rather than inlining English text, while the development profile SHALL keep messages inline.

#### Scenario: Production profile externalizes messages
- **WHEN** the build runs in the production profile
- **THEN** localization metadata is emitted and the bundles reference it instead of carrying English message text

#### Scenario: Development profile inlines messages
- **WHEN** the build runs in the development profile
- **THEN** no localization metadata is emitted and messages stay inline

### Requirement: Patches leave the vendored source untouched
Content patches SHALL be applied while bundling, and the vendored source tree SHALL be unmodified after a build.

#### Scenario: Clean tree after a patched build
- **WHEN** a build that applies content patches completes
- **THEN** the vendored source's working tree reports no modifications

### Requirement: Runtime resources are copied
Non-code resources the bundles need at runtime SHALL be copied into the bundle output at the paths those bundles reference.

#### Scenario: Resources present in the output
- **WHEN** the bundle step completes
- **THEN** the HTML entry documents, webview preload scripts, media assets and terminal shell integration scripts exist in the output at the paths the bundles reference
