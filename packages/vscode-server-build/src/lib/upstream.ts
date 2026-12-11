import { pathToFileURL } from 'node:url';
import * as path from 'node:path';
import { upstreamBuildDir } from './paths.ts';

const pending = new Map<string, Promise<unknown>>();

/**
 * Imports a module of the vendored VS Code build by its path relative to `deps/vscode/build`.
 * The modules are plain TypeScript, which Node.js strips types from, and they resolve their own
 * dependencies from the vendored `build/node_modules`.
 */
export function importUpstream<T>(relativePath: string): Promise<T> {
	let module = pending.get(relativePath);
	if (!module) {
		module = import(pathToFileURL(path.join(upstreamBuildDir, relativePath)).href);
		pending.set(relativePath, module);
	}
	return module as Promise<T>;
}
