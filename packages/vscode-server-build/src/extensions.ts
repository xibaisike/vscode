import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { extensionsBuildDir, vscodeRoot } from './lib/paths.ts';
import { readLocalExtensions } from './lib/localExtensions.ts';
import { assertScannedExtensionsMatchDirectory } from './lib/builtinExtensions.ts';

/** The gulp tasks that the vendored source runs to build the extensions of a server build. */
const buildTasks = [
	'copy-codicons',
	'compile-api-proposal-names',
	'compile-extension-point-names',
	'compile-non-native-extensions-build',
	'compile-native-extensions-build',
	'compile-copilot-extension-build',
	'compile-extension-media-build',
];

function run(command: string, args: string[], cwd: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { cwd, stdio: 'inherit' });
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

function assertLocalExtensionsBuilt(): void {
	const local = readLocalExtensions();
	const missing = local.filter(name => !fs.existsSync(path.join(extensionsBuildDir, name, 'package.json')));
	if (missing.length > 0) {
		throw new Error(`Built-in extensions missing from ${extensionsBuildDir}:\n  ${missing.join('\n  ')}`);
	}
	console.log(`[extensions] ${local.length} local built-in extensions built`);
}

async function main(): Promise<void> {
	// Upstream defines `clean-extensions-build` but never registers it, so the build output is cleared here.
	fs.rmSync(extensionsBuildDir, { recursive: true, force: true });
	for (const task of buildTasks) {
		console.log(`[extensions] gulp ${task}`);
		await run('pnpm', ['run', 'gulp', task], vscodeRoot);
	}
	assertLocalExtensionsBuilt();
	await assertScannedExtensionsMatchDirectory();
}

main().catch(error => {
	console.error(`[extensions] ${error instanceof Error ? error.message : error}`);
	process.exit(1);
});
