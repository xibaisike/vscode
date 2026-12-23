import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Stream } from 'node:stream';
import { extensionsBuildDir, vscodeRoot } from './lib/paths.ts';
import { readLocalExtensions } from './lib/localExtensions.ts';
import { assertScannedExtensionsMatchDirectory, isExcludedBuiltinExtension } from './lib/builtinExtensions.ts';
import { importUpstream } from './lib/upstream.ts';

interface ExtensionsModule {
	packageNonNativeLocalExtensionsStream(forWeb: boolean): Stream;
}

interface GulpFacade {
	gulp: { dest(folder: string): NodeJS.ReadWriteStream };
}

interface BuildStep {
	readonly name: string;
	readonly run: () => Promise<void>;
}

function run(command: string, args: string[], cwd: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
		child.on('error', reject);
		child.on('close', code => {
			if (code === 0) {
				resolve();
			} else {
				reject(new Error(`"${command} ${args.join(' ')}" failed with exit code ${code}`));
			}
		});
	});
}

function gulpStep(task: string): BuildStep {
	return { name: `gulp ${task}`, run: () => run('pnpm', ['run', 'gulp', task], vscodeRoot) };
}

/**
 * Packages the local built-in extensions without native dependencies with the vendored source's own
 * stream, in place of `compile-non-native-extensions-build`, which downloads the marketplace built-in
 * extensions first. The stream resolves its extension glob, the shared dependency folders and its
 * destination against the working directory.
 */
async function packageNonNativeLocalExtensions(): Promise<void> {
	const { packageNonNativeLocalExtensionsStream } = await importUpstream<ExtensionsModule>('lib/extensions.ts');
	const { gulp } = await importUpstream<GulpFacade>('lib/gulp/facade.ts');

	const previousCwd = process.cwd();
	process.chdir(vscodeRoot);
	try {
		await new Promise<void>((resolve, reject) => {
			const source = packageNonNativeLocalExtensionsStream(false);
			const destination = gulp.dest('.build');
			source.on('error', reject);
			destination.on('error', reject);
			destination.on('finish', resolve);
			source.pipe(destination);
		});
	} finally {
		process.chdir(previousCwd);
	}
}

/** The steps that fill the extension build directory, in the order the vendored source runs them. */
const buildSteps: readonly BuildStep[] = [
	gulpStep('copy-codicons'),
	gulpStep('compile-api-proposal-names'),
	gulpStep('compile-extension-point-names'),
	{ name: 'non-native local extensions', run: packageNonNativeLocalExtensions },
	gulpStep('compile-native-extensions-build'),
	gulpStep('compile-extension-media-build'),
];

function removeExcludedExtensions(): void {
	for (const entry of fs.readdirSync(extensionsBuildDir, { withFileTypes: true })) {
		if (entry.isDirectory() && isExcludedBuiltinExtension(entry.name)) {
			fs.rmSync(path.join(extensionsBuildDir, entry.name), { recursive: true, force: true });
		}
	}
}

function assertLocalExtensionsBuilt(): void {
	const local = readLocalExtensions().filter(name => !isExcludedBuiltinExtension(name));
	const missing = local.filter(name => !fs.existsSync(path.join(extensionsBuildDir, name, 'package.json')));
	if (missing.length > 0) {
		throw new Error(`Built-in extensions missing from ${extensionsBuildDir}:\n  ${missing.join('\n  ')}`);
	}
	console.log(`[extensions] ${local.length} local built-in extensions built`);
}

async function main(): Promise<void> {
	// Upstream defines `clean-extensions-build` but never registers it, so the build output is cleared here.
	fs.rmSync(extensionsBuildDir, { recursive: true, force: true });
	for (const step of buildSteps) {
		console.log(`[extensions] ${step.name}`);
		await step.run();
	}
	removeExcludedExtensions();
	assertLocalExtensionsBuilt();
	await assertScannedExtensionsMatchDirectory();
}

main().catch(error => {
	console.error(`[extensions] ${error instanceof Error ? error.message : error}`);
	process.exit(1);
});
