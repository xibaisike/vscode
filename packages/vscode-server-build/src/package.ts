import { builtinModules } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { minimatch } from 'minimatch';
import { buildRoot, extensionsBuildDir, remoteDir, upstreamBuildDir, vscodeRoot } from './lib/paths.ts';
import { isExcludedBuiltinExtension } from './lib/builtinExtensions.ts';
import { findExcludedOutputPaths } from './lib/exclusions.ts';
import { findPackageFolder, packageNameOf } from './lib/externals.ts';
import { readBootstrapEntryPoints } from './lib/entries.ts';
import { readBuildIdentity } from './lib/identity.ts';
import { renderLaunchers } from './lib/launchers.ts';
import { readLocalExtensions } from './lib/localExtensions.ts';
import { assertNoGalleryOrTelemetry, assertNoMarketplaceBuiltInExtensions, buildProductConfiguration } from './lib/product.ts';
import { parseProfile, profiles } from './lib/profiles.ts';
import { assertTargetMatchesHost, formatTarget, parseTarget, type Target } from './lib/target.ts';
import { importUpstream } from './lib/upstream.ts';

const packageJsonMarker = /"?BUILD_INSERT_PACKAGE_CONFIGURATION"?\s*:\s*"BUILD_INSERT_PACKAGE_CONFIGURATION"/;

interface ProductionDependency {
	readonly folder: string;
	readonly source: string;
}

interface BundleManifest {
	readonly profile: string;
	readonly outDir: string;
	readonly externals: Record<string, string[]>;
}

/** Packages that exist for the agent host and the copilot runtime. */
const agentOnlyPackages = [
	'@devcontainers/cli',
	'@hpke/core',
	'@microsoft/copilot-sdk',
	'@vscode/copilot-api',
	'libsodium-wrappers',
	'zod',
];

/** Packages a running server loads by name, which no bundle import makes the artifact keep. */
const runtimePackages = [
	'@vscode/native-watchdog',
];

interface PackageManifest {
	readonly name?: string;
	readonly dependencies?: Record<string, string>;
	readonly optionalDependencies?: Record<string, string>;
}

function readPackageManifest(folder: string): PackageManifest {
	try {
		return JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as PackageManifest;
	} catch {
		return {};
	}
}

/** The production dependencies the bundles import, with everything those depend on in turn. */
function selectDependencies(dependencies: readonly ProductionDependency[], externals: Record<string, string[]>): Map<string, ProductionDependency> {
	const byName = new Map<string, ProductionDependency>();
	for (const dependency of dependencies) {
		const name = readPackageManifest(dependency.source).name ?? readPackageManifest(dependency.folder).name;
		if (name) {
			byName.set(name, dependency);
		}
	}

	const queue: string[] = [...runtimePackages];
	for (const specifiers of Object.values(externals)) {
		for (const specifier of specifiers) {
			const name = packageNameOf(specifier);
			if (name && !builtinModules.includes(specifier)) {
				queue.push(name);
			}
		}
	}

	const selected = new Map<string, ProductionDependency>();
	while (queue.length > 0) {
		const name = queue.pop()!;
		const dependency = byName.get(name);
		if (!dependency || selected.has(name)) {
			continue;
		}
		selected.set(name, dependency);
		const manifest = readPackageManifest(dependency.source);
		queue.push(...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.optionalDependencies ?? {}));
	}
	return selected;
}

/** Fails when the artifact carries the excluded surface or an agent-only package nothing in it needs. */
function assertNoAgentContent(destination: string, externals: Record<string, string[]>): void {
	const excludedPaths = findExcludedOutputPaths(path.join(destination, 'out'));
	if (excludedPaths.length > 0) {
		throw new Error(`The artifact holds excluded paths:\n  ${excludedPaths.sort().join('\n  ')}`);
	}

	const imported = new Set<string>();
	for (const specifiers of Object.values(externals)) {
		for (const specifier of specifiers) {
			const name = packageNameOf(specifier);
			if (name) {
				imported.add(name);
			}
		}
	}

	const present = new Set<string>();
	const required = new Set<string>();
	walk(path.join(destination, 'node_modules'), (filePath, relativePath) => {
		if (path.posix.basename(relativePath) !== 'package.json') {
			return;
		}
		const manifest = readPackageManifest(path.dirname(filePath));
		if (manifest.name) {
			present.add(manifest.name);
		}
		for (const name of Object.keys(manifest.dependencies ?? {})) {
			required.add(name);
		}
		for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
			required.add(name);
		}
	});

	const offenders = agentOnlyPackages.filter(name => present.has(name) && !imported.has(name) && !required.has(name));
	if (offenders.length > 0) {
		throw new Error(`The artifact ships agent-only packages that no bundle imports:\n  ${offenders.sort().join('\n  ')}`);
	}
}

function argValue(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index !== -1 && index + 1 < process.argv.length ? process.argv[index + 1] : undefined;
}

function readTarget(): Target {
	const target = parseTarget(argValue('--platform'), argValue('--arch'));
	assertTargetMatchesHost(target);
	return target;
}

type Visitor = (filePath: string, relativePath: string) => void;

function walk(folder: string, visit: Visitor, prefix = '', ancestors: ReadonlySet<string> = new Set()): void {
	let real: string;
	try {
		real = fs.realpathSync(folder);
	} catch {
		return;
	}
	if (ancestors.has(real)) {
		return;
	}
	const nextAncestors = new Set([...ancestors, real]);

	for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
		const entryPath = path.join(folder, entry.name);
		const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
		let stats: fs.Stats | fs.Dirent = entry;
		if (entry.isSymbolicLink()) {
			try {
				stats = fs.statSync(entryPath);
			} catch {
				continue;
			}
		}
		if (stats.isDirectory()) {
			walk(entryPath, visit, relativePath, nextAncestors);
		} else if (stats.isFile()) {
			visit(entryPath, relativePath);
		}
	}
}

function copyFile(source: string, destination: string): void {
	fs.mkdirSync(path.dirname(destination), { recursive: true });
	fs.copyFileSync(source, destination);
	if (process.platform !== 'win32') {
		fs.chmodSync(destination, fs.statSync(source).mode & 0o777);
	}
}

function isSourceMap(relativePath: string): boolean {
	return /\.(js|css)\.map$/.test(relativePath);
}

function createGlobFilter(patterns: readonly string[]): (relativePath: string) => boolean {
	const includes = patterns.filter(pattern => !pattern.startsWith('!'));
	const excludes = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => pattern.slice(1));
	return relativePath => includes.some(pattern => minimatch(relativePath, pattern, { dot: true }))
		&& !excludes.some(pattern => minimatch(relativePath, pattern, { dot: true }));
}

function createModuleIgnoreFilter(rulePath: string): (relativePath: string) => boolean {
	const rules = fs.readFileSync(rulePath, 'utf8')
		.split(/\r?\n/)
		.map(line => line.trim())
		.filter(line => line && !line.startsWith('#'));
	const excludes = rules.filter(line => !line.startsWith('!')).map(line => `**/node_modules/${line}`);
	const includes = rules.filter(line => line.startsWith('!')).map(line => `**/node_modules/${line.slice(1)}`);
	return relativePath => includes.some(pattern => minimatch(relativePath, pattern, { dot: true }))
		|| !excludes.some(pattern => minimatch(relativePath, pattern, { dot: true }));
}

function stripSourceMappingURL(filePath: string): void {
	const contents = fs.readFileSync(filePath, 'utf8');
	const stripped = contents.replace(/\n\/\/# sourceMappingURL=(.*)$/gm, '');
	if (stripped !== contents) {
		fs.writeFileSync(filePath, stripped);
	}
}

function copyBundles(bundleDir: string, destination: string, target: Target): void {
	walk(bundleDir, (filePath, relativePath) => {
		if (isSourceMap(relativePath)) {
			return;
		}
		const destinationPath = path.join(destination, 'out', relativePath);
		copyFile(filePath, destinationPath);
		if (target.platform !== 'win32' && relativePath.endsWith('.sh')) {
			fs.chmodSync(destinationPath, 0o755);
		}
	});
}

function copyExtensions(destination: string): void {
	const localExtensions = readLocalExtensions().filter(name => !isExcludedBuiltinExtension(name));
	for (const name of localExtensions) {
		const source = path.join(extensionsBuildDir, name);
		if (!fs.existsSync(path.join(source, 'package.json'))) {
			throw new Error(`Missing built-in extension ${name} in ${extensionsBuildDir}. Run "pnpm --filter vscode-server-build run build-extensions" first.`);
		}
		walk(source, (filePath, relativePath) => {
			if (!isSourceMap(relativePath)) {
				copyFile(filePath, path.join(destination, 'extensions', name, relativePath));
			}
		});
	}

	const sharedDependencies = path.join(extensionsBuildDir, 'node_modules');
	if (fs.existsSync(sharedDependencies)) {
		walk(sharedDependencies, (filePath, relativePath) => {
			if (!isSourceMap(relativePath)) {
				copyFile(filePath, path.join(destination, 'extensions', 'node_modules', relativePath));
			}
		});
	}

	console.log(`[package] ${localExtensions.length} local built-in extensions`);
}

async function copyDependencies(destination: string, platform: string, arch: string, externals: Record<string, string[]>): Promise<{ keeps: (artifactPath: string) => boolean }> {
	const { getProductionDependencies } = await importUpstream<{ getProductionDependencies(folder: string): ProductionDependency[] }>('lib/dependencies.ts');
	const { getRipgrepExcludeFilter } = await importUpstream<{ getRipgrepExcludeFilter(platform: string, arch: string): string[] }>('lib/copilot.ts');

	const moduleIgnore = [path.join(upstreamBuildDir, '.moduleignore'), path.join(upstreamBuildDir, `.moduleignore.${platform}`)]
		.filter(rulePath => fs.existsSync(rulePath))
		.map(createModuleIgnoreFilter);
	const platformFilters = [getRipgrepExcludeFilter(platform, arch)].map(createGlobFilter);

	const keeps = (artifactPath: string): boolean => {
		const segments = artifactPath.split('/');
		const directories = segments.slice(0, -1);
		if (directories.includes('.bin') || directories.includes('test') || directories.includes('tests')) {
			return false;
		}
		if (path.posix.basename(artifactPath) === 'package-lock.json' || isSourceMap(artifactPath)) {
			return false;
		}
		if (!platformFilters.every(filter => filter(artifactPath))) {
			return false;
		}
		return moduleIgnore.every(filter => filter(artifactPath));
	};

	const dependencies = selectDependencies(await getProductionDependencies(remoteDir), externals);
	let files = 0;
	for (const dependency of dependencies.values()) {
		const folder = path.relative(remoteDir, dependency.folder).split(path.sep).join('/');
		if (folder.startsWith('..') || path.isAbsolute(folder)) {
			throw new Error(`Production dependency ${dependency.folder} is outside of ${remoteDir}.`);
		}
		walk(dependency.source, (filePath, relativePath) => {
			const artifactPath = `${folder}/${relativePath}`;
			if (!keeps(artifactPath)) {
				return;
			}
			const target = path.join(destination, artifactPath);
			copyFile(filePath, target);
			if (artifactPath.endsWith('.js')) {
				stripSourceMappingURL(target);
			}
			files++;
		});
	}
	console.log(`[package] ${dependencies.size} production dependencies, ${files} files`);
	return { keeps };
}

function writeLaunchers(destination: string, target: Target, product: Record<string, unknown>, version: string, commit: string): string[] {
	const launchers = renderLaunchers(target, {
		applicationName: product['applicationName'] as string,
		serverApplicationName: product['serverApplicationName'] as string,
		version,
		commit,
	});

	for (const launcher of launchers) {
		const launcherPath = path.join(destination, launcher.relativePath);
		fs.mkdirSync(path.dirname(launcherPath), { recursive: true });
		fs.writeFileSync(launcherPath, launcher.contents);
		if (launcher.executable) {
			fs.chmodSync(launcherPath, 0o755);
		}
	}

	return launchers.map(launcher => launcher.relativePath);
}

function inlinePackageMetadata(destination: string, entries: readonly string[], packageJson: string): void {
	const body = JSON.stringify(JSON.parse(packageJson)).slice(1, -1);
	let inlined = 0;
	for (const entry of entries) {
		const target = path.join(destination, 'out', `${entry}.js`);
		const contents = fs.readFileSync(target, 'utf8');
		if (!packageJsonMarker.test(contents)) {
			continue;
		}
		fs.writeFileSync(target, contents.replace(packageJsonMarker, () => body));
		inlined++;
	}
	if (inlined === 0) {
		throw new Error(`No bootstrap bundle carries the package configuration marker: ${entries.join(', ')}`);
	}
	console.log(`[package] package metadata inlined into ${inlined} bootstrap bundles`);
}

function assertExternalsResolve(destination: string, externals: Record<string, string[]>, keeps: (artifactPath: string) => boolean): void {
	const missing: string[] = [];
	for (const [entry, specifiers] of Object.entries(externals)) {
		for (const specifier of specifiers) {
			const name = packageNameOf(specifier);
			if (!name || specifier.startsWith('node:') || builtinModules.includes(specifier)) {
				continue;
			}
			if (findPackageFolder(name, path.join(destination, 'out'))) {
				continue;
			}
			// The vendored module-ignore rules strip the packages of other platforms from the artifact.
			if (findPackageFolder(name, remoteDir) && !keeps(`node_modules/${name}/package.json`)) {
				continue;
			}
			missing.push(`${entry}: ${specifier}`);
		}
	}
	if (missing.length > 0) {
		throw new Error(`External imports that the artifact cannot resolve:\n  ${missing.sort().join('\n  ')}`);
	}
}

/** The server serves a web UI exactly when it finds the workbench document, so this product ships neither. */
function assertNoBrowserWorkbench(destination: string): void {
	const present = [
		'out/vs/code/browser/workbench/workbench.html',
		'out/vs/code/browser/workbench/workbench.js',
	].filter(relativePath => fs.existsSync(path.join(destination, relativePath)));
	if (present.length > 0) {
		throw new Error(`The artifact holds the browser workbench:\n  ${present.join('\n  ')}`);
	}
}

function assertArtifactIsComplete(destination: string, target: Target, launchers: readonly string[], product: Record<string, unknown>, nls: boolean): void {
	const required = [
		'out/server-main.js',
		'out/server-cli.js',
		'out/bootstrap-fork.js',
		'package.json',
		'product.json',
		'resources/server/favicon.ico',
		'resources/server/code-192.png',
		'resources/server/code-512.png',
		'resources/server/manifest.json',
		...launchers,
	];
	const missing = required.filter(relativePath => !fs.existsSync(path.join(destination, relativePath)));
	if (missing.length > 0) {
		throw new Error(`The artifact is missing:\n  ${missing.join('\n  ')}`);
	}

	assertNoBrowserWorkbench(destination);

	const symlinks: string[] = [];
	walk(destination, (filePath, relativePath) => {
		if (fs.lstatSync(filePath).isSymbolicLink()) {
			symlinks.push(relativePath);
		}
	});
	if (symlinks.length > 0) {
		throw new Error(`The artifact holds symbolic links:\n  ${symlinks.join('\n  ')}`);
	}

	for (const relativePath of launchers) {
		const launcher = path.join(destination, relativePath);
		if (target.platform !== 'win32' && (fs.statSync(launcher).mode & 0o111) === 0) {
			throw new Error(`Launcher ${relativePath} is not executable.`);
		}
		if (fs.readFileSync(launcher, 'utf8').includes('@@')) {
			throw new Error(`Launcher ${relativePath} still holds a placeholder.`);
		}
	}

	const packagedProduct = JSON.parse(fs.readFileSync(path.join(destination, 'product.json'), 'utf8')) as Record<string, unknown>;
	assertNoGalleryOrTelemetry(packagedProduct);
	assertNoMarketplaceBuiltInExtensions(packagedProduct);
	for (const key of ['version', 'commit', 'date', ...(nls ? ['nlsMetadataHash'] : [])]) {
		if (!packagedProduct[key]) {
			throw new Error(`The packaged product configuration has no ${key}.`);
		}
	}
	if (packagedProduct['nameShort'] !== product['nameShort']) {
		throw new Error(`The packaged product configuration has the name ${packagedProduct['nameShort']}.`);
	}
}

async function main(): Promise<void> {
	const target = readTarget();
	const { platform, arch } = target;
	const profileName = parseProfile();
	const profile = profiles[profileName];
	const bundleDir = path.join(buildRoot, profile.outDir);
	const manifestPath = path.join(buildRoot, `${profile.outDir}.json`);
	if (!fs.existsSync(manifestPath)) {
		throw new Error(`Missing ${manifestPath}. Run "pnpm --filter vscode-server-build run bundle --profile ${profileName}" first.`);
	}
	const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BundleManifest;

	const destination = path.resolve(argValue('--out') ?? path.join(buildRoot, `vscode-server-${formatTarget(target)}`));
	await fs.promises.rm(destination, { recursive: true, force: true });
	fs.mkdirSync(destination, { recursive: true });

	const identity = await readBuildIdentity();
	const product = buildProductConfiguration(identity);
	const { computeNLSMetadataHash } = await importUpstream<{ computeNLSMetadataHash(nlsMetadataPath: string, commit: string | undefined): string }>('lib/nlsMetadata.ts');

	copyBundles(bundleDir, destination, target);
	copyExtensions(destination);
	const { keeps } = await copyDependencies(destination, platform, arch, manifest.externals);

	const remotePackageJson = JSON.parse(fs.readFileSync(path.join(remoteDir, 'package.json'), 'utf8')) as Record<string, unknown>;
	const packageJson = JSON.stringify({
		...remotePackageJson,
		name: product['nameShort'],
		version: identity.version,
		dependencies: undefined,
		optionalDependencies: undefined,
		type: 'module',
	}, undefined, '\t');
	fs.writeFileSync(path.join(destination, 'package.json'), packageJson);

	fs.writeFileSync(
		path.join(destination, 'product.json'),
		JSON.stringify({ ...product, ...(profile.nls ? { nlsMetadataHash: computeNLSMetadataHash(bundleDir, identity.commit) } : {}) }, undefined, '\t'));

	const license = path.join(remoteDir, 'LICENSE');
	if (fs.existsSync(license)) {
		copyFile(license, path.join(destination, 'LICENSE'));
	}

	for (const resource of ['favicon.ico', 'code-192.png', 'code-512.png', 'manifest.json']) {
		copyFile(path.join(vscodeRoot, 'resources', 'server', resource), path.join(destination, 'resources', 'server', resource));
	}

	const launchers = writeLaunchers(destination, target, product, identity.version, identity.commit);
	inlinePackageMetadata(destination, await readBootstrapEntryPoints(), packageJson);

	assertExternalsResolve(destination, manifest.externals, keeps);
	assertArtifactIsComplete(destination, target, launchers, product, profile.nls);
	assertNoAgentContent(destination, manifest.externals);

	console.log(`[package] ${destination}`);
}

main().catch(error => {
	console.error(`[package] ${error instanceof Error ? error.message : error}`);
	process.exit(1);
});
