import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as esbuild from 'esbuild';
import { remoteDir } from './paths.ts';

const nativeExtensions = new Set(['.node', '.wasm']);

const binaryMagics = [
	Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
	Buffer.from([0x4d, 0x5a]), // PE
	Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), // Mach-O 64
	Buffer.from([0xfe, 0xed, 0xfa, 0xcf]), // Mach-O 64, big endian
	Buffer.from([0xca, 0xfe, 0xba, 0xbe]), // Mach-O universal
];

const maxDepth = 8;

const externalPackages = new Map<string, boolean>();

/** The packages that the server loads from its own `node_modules` at runtime. */
export function readRemoteDependencies(): Set<string> {
	const packageJson = JSON.parse(fs.readFileSync(path.join(remoteDir, 'package.json'), 'utf8')) as {
		dependencies?: Record<string, string>;
		optionalDependencies?: Record<string, string>;
	};
	return new Set([...Object.keys(packageJson.dependencies ?? {}), ...Object.keys(packageJson.optionalDependencies ?? {})]);
}

/** The package name of a bare import specifier, or `undefined` when it is not one. */
export function packageNameOf(specifier: string): string | undefined {
	if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.includes(':')) {
		return undefined;
	}
	const segments = specifier.split('/');
	if (specifier.startsWith('@')) {
		return segments.length >= 2 ? `${segments[0]}/${segments[1]}` : undefined;
	}
	return segments[0] || undefined;
}

/** The folder of the package `name` as Node.js resolves it from `fromFolder`. */
export function findPackageFolder(name: string, fromFolder: string): string | undefined {
	for (let current = fromFolder; ; current = path.dirname(current)) {
		const candidate = path.join(current, 'node_modules', name);
		if (fs.existsSync(path.join(candidate, 'package.json'))) {
			return fs.realpathSync(candidate);
		}
		if (path.dirname(current) === current) {
			return undefined;
		}
	}
}

function isBinary(filePath: string): boolean {
	let handle: number | undefined;
	try {
		handle = fs.openSync(filePath, 'r');
		const header = Buffer.alloc(4);
		const read = fs.readSync(handle, header, 0, header.length, 0);
		return binaryMagics.some(magic => read >= magic.length && header.subarray(0, magic.length).equals(magic));
	} catch {
		return false;
	} finally {
		if (handle !== undefined) {
			fs.closeSync(handle);
		}
	}
}

function containsNativeOrBinary(folder: string, depth: number): boolean {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(folder, { withFileTypes: true });
	} catch {
		return false;
	}
	for (const entry of entries) {
		const entryPath = path.join(folder, entry.name);
		if (entry.isDirectory()) {
			if (depth < maxDepth && containsNativeOrBinary(entryPath, depth + 1)) {
				return true;
			}
			continue;
		}
		if (!entry.isFile()) {
			continue;
		}
		if (nativeExtensions.has(path.extname(entry.name).toLowerCase()) || isBinary(entryPath)) {
			return true;
		}
	}
	return false;
}

/**
 * Whether the package in `folder` ships native code, WebAssembly or platform binaries, which the
 * product has to load at runtime instead of bundling.
 */
export function shipsNativeOrBinary(folder: string): boolean {
	let result = externalPackages.get(folder);
	if (result === undefined) {
		result = fs.existsSync(path.join(folder, 'binding.gyp'))
			|| fs.existsSync(path.join(folder, 'prebuilds'))
			|| containsNativeOrBinary(folder, 0);
		externalPackages.set(folder, result);
	}
	return result;
}

/**
 * Keeps the packages that the server loads at runtime external — the production dependencies of
 * `remote/package.json` and every package that ships native code, WebAssembly or platform
 * binaries — and lets esbuild inline every other package.
 */
export function externalsPlugin(): esbuild.Plugin {
	const remoteDependencies = readRemoteDependencies();

	return {
		name: 'native-externals',
		setup(build) {
			build.onResolve({ filter: /^[^./]/ }, args => {
				if (args.kind === 'entry-point') {
					return undefined;
				}
				const name = packageNameOf(args.path);
				if (!name) {
					return undefined;
				}
				if (!remoteDependencies.has(name)) {
					const folder = findPackageFolder(name, args.resolveDir);
					if (!folder || !shipsNativeOrBinary(folder)) {
						return undefined;
					}
				}
				return { path: args.path, external: true };
			});
		},
	};
}
