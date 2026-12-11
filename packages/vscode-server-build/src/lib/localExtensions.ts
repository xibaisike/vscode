import * as fs from 'node:fs';
import * as path from 'node:path';
import { upstreamBuildDir, vscodeRoot } from './paths.ts';

const upstreamExtensionsLib = path.join(upstreamBuildDir, 'lib', 'extensions.ts');

/**
 * The extensions that the vendored source leaves out of its local extension streams: the test-only
 * ones, and `copilot`, which it packages through a task of its own.
 */
export function readExcludedExtensions(): string[] {
	const source = fs.readFileSync(upstreamExtensionsLib, 'utf8');
	const declaration = /const\s+excludedExtensions\s*(?::[^=]*)?=\s*\[([^\]]*)\]/.exec(source);
	if (!declaration) {
		throw new Error(`Cannot find the excluded extensions in ${upstreamExtensionsLib}.`);
	}
	const names = [...declaration[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map(match => match[1] ?? match[2]);
	if (names.length === 0) {
		throw new Error(`The excluded extensions in ${upstreamExtensionsLib} are empty.`);
	}
	return names;
}

/** The local built-in extensions that the vendored source packages for a server build. */
export function readLocalExtensions(): string[] {
	const extensionsRoot = path.join(vscodeRoot, 'extensions');
	const excluded = new Set(readExcludedExtensions());
	// The copilot extension is built by `compile-copilot-extension-build`, which this build runs.
	excluded.delete('copilot');
	return fs.readdirSync(extensionsRoot, { withFileTypes: true })
		.filter(entry => entry.isDirectory() && fs.existsSync(path.join(extensionsRoot, entry.name, 'package.json')))
		.map(entry => entry.name)
		.filter(name => !excluded.has(name));
}
