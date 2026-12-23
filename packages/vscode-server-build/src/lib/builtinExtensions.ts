import * as fs from 'node:fs';
import * as path from 'node:path';
import { minimatch } from 'minimatch';
import { extensionsBuildDir } from './paths.ts';
import { importUpstream } from './upstream.ts';

/** Built-in extensions that the build leaves out of the bundles and the artifact. */
export const excludedBuiltinExtensionPatterns: readonly string[] = [
	'git',
	'git-base',
	'debug-server-ready',
	'debug-auto-launch',
	'merge-conflict',
	'notebook-renderers',
	'github',
	'github-authentication',
	'microsoft-authentication',
	'theme-*',
];

/** Whether a built-in extension folder name matches an exclusion pattern. */
export function isExcludedBuiltinExtension(extensionPath: string): boolean {
	return excludedBuiltinExtensionPatterns.some(pattern => minimatch(extensionPath, pattern));
}

export interface ScannedBuiltinExtension {
	readonly extensionPath: string;
	readonly packageJSON: unknown;
	readonly packageNLS: unknown;
	readonly readmePath?: string;
	readonly changelogPath?: string;
}

interface ExtensionsModule {
	scanBuiltinExtensions(extensionsRoot: string, exclude?: string[]): ScannedBuiltinExtension[];
	isWebExtension(manifest: never): boolean;
}

function extensionsModule(): Promise<ExtensionsModule> {
	return importUpstream<ExtensionsModule>('lib/extensions.ts');
}

/** The built-in extensions that the browser workbench bundles, as the vendored source scans them. */
export async function scanBuiltinExtensions(): Promise<ScannedBuiltinExtension[]> {
	if (!fs.existsSync(extensionsBuildDir)) {
		throw new Error(`Missing built-in extensions in ${extensionsBuildDir}. Run "pnpm --filter vscode-server-build run build-extensions" first.`);
	}
	const { scanBuiltinExtensions: scan } = await extensionsModule();
	const scanned = scan(extensionsBuildDir).filter(extension => !isExcludedBuiltinExtension(extension.extensionPath));
	if (scanned.length === 0) {
		throw new Error(`No built-in extensions in ${extensionsBuildDir}. Run "pnpm --filter vscode-server-build run build-extensions" first.`);
	}
	return scanned;
}

/** The scanned extensions as the body of an array literal, for the build placeholder. */
export function toArrayLiteralBody(extensions: readonly ScannedBuiltinExtension[]): string {
	const json = JSON.stringify(extensions);
	return json.substring(1, json.length - 1);
}

/** Fails when the extensions injected into the bundles and the built extension directory disagree. */
export async function assertScannedExtensionsMatchDirectory(): Promise<void> {
	const { isWebExtension } = await extensionsModule();
	const folders = fs.readdirSync(extensionsBuildDir, { withFileTypes: true })
		.filter(entry => entry.isDirectory() && fs.existsSync(path.join(extensionsBuildDir, entry.name, 'package.json')))
		.map(entry => entry.name);
	const webFolders = folders.filter(folder => !isExcludedBuiltinExtension(folder) && isWebExtension(JSON.parse(fs.readFileSync(path.join(extensionsBuildDir, folder, 'package.json'), 'utf8'))));
	const scanned = (await scanBuiltinExtensions()).map(extension => extension.extensionPath);

	const missing = webFolders.filter(folder => !scanned.includes(folder));
	const unexpected = scanned.filter(folder => !webFolders.includes(folder));
	if (missing.length > 0 || unexpected.length > 0) {
		throw new Error(`The injected built-in extension list does not match ${extensionsBuildDir}:\n  not injected: ${missing.join(', ') || 'none'}\n  not in the directory: ${unexpected.join(', ') || 'none'}`);
	}

	const excluded = folders.filter(isExcludedBuiltinExtension);
	const skipped = folders.filter(folder => !webFolders.includes(folder) && !isExcludedBuiltinExtension(folder));
	console.log(`[extensions] ${scanned.length} built-in extensions injected${excluded.length > 0 ? `; excluded: ${excluded.join(', ')}` : ''}${skipped.length > 0 ? `; not web extensions: ${skipped.join(', ')}` : ''}`);
}
