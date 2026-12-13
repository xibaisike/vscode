import * as fs from 'node:fs';
import * as path from 'node:path';
import { isExcludedEntry } from './exclusions.ts';
import { sourceDir, upstreamBuildDir } from './paths.ts';
import { importUpstream } from './upstream.ts';

/**
 * The entry points of the server-and-web build: the bundles the server serves to the browser and
 * the bundles the server itself loads. Kept in sync with the vendored source by
 * {@link assertEntryParity}.
 */
export const serverEntryPoints = [
	'vs/workbench/api/node/extensionHostProcess',
	'vs/platform/files/node/watcher/watcherMain',
	'vs/platform/terminal/node/ptyHostMain',
];

export const workerEntryPoints = [
	'vs/editor/common/services/editorWebWorkerMain',
	'vs/workbench/api/worker/extensionHostWorkerMain',
	'vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain',
	'vs/workbench/services/languageDetection/browser/languageDetectionWebWorkerMain',
	'vs/workbench/services/search/worker/localFileSearchMain',
	'vs/workbench/contrib/output/common/outputLinkComputerMain',
	'vs/workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain',
	'vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain',
];

export const keyboardMapEntryPoints = [
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.linux',
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.darwin',
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.win',
];

export const workbenchEntryPoint = 'vs/code/browser/workbench/workbench';

export const entryPoints = [
	...serverEntryPoints,
	...workerEntryPoints,
	workbenchEntryPoint,
	...keyboardMapEntryPoints,
];

/** Entry points whose stylesheets are bundled next to the script, like upstream does. */
export const cssBundleEntryPoints = new Set([workbenchEntryPoint]);

const upstreamBundleIndex = path.join(upstreamBuildDir, 'next', 'index.ts');

type ArrayItem = { readonly kind: 'entry'; readonly value: string } | { readonly kind: 'spread'; readonly name: string };

function fail(message: string): never {
	throw new Error(`${message} (reading ${path.relative(path.dirname(upstreamBuildDir), upstreamBundleIndex)}). Update src/lib/entries.ts if the vendored source changed how it declares its entry points.`);
}

function skipString(source: string, start: number): number {
	const quote = source[start];
	for (let index = start + 1; index < source.length; index++) {
		if (source[index] === '\\') {
			index++;
			continue;
		}
		if (source[index] === quote) {
			return index;
		}
	}
	return fail(`Unterminated string at offset ${start}`);
}

function readArrayBody(source: string, openIndex: number): string {
	let depth = 0;
	for (let index = openIndex; index < source.length; index++) {
		const character = source[index];
		if (character === '\'' || character === '"' || character === '`') {
			index = skipString(source, index);
			continue;
		}
		if (character === '/' && source[index + 1] === '/') {
			const newline = source.indexOf('\n', index);
			index = newline === -1 ? source.length : newline;
			continue;
		}
		if (character === '/' && source[index + 1] === '*') {
			const end = source.indexOf('*/', index);
			index = end === -1 ? source.length : end + 1;
			continue;
		}
		if (character === '[') {
			depth++;
			continue;
		}
		if (character === ']') {
			depth--;
			if (depth === 0) {
				return source.slice(openIndex + 1, index);
			}
		}
	}
	return fail(`Unterminated array at offset ${openIndex}`);
}

function readItems(body: string): ArrayItem[] {
	const items: ArrayItem[] = [];
	for (let index = 0; index < body.length; index++) {
		const character = body[index];
		if (/\s/.test(character) || character === ',') {
			continue;
		}
		if (character === '/' && body[index + 1] === '/') {
			const newline = body.indexOf('\n', index);
			index = newline === -1 ? body.length : newline;
			continue;
		}
		if (character === '/' && body[index + 1] === '*') {
			const end = body.indexOf('*/', index);
			index = end === -1 ? body.length : end + 1;
			continue;
		}
		if (body.startsWith('...', index)) {
			const spread = /^\.\.\.([A-Za-z_$][\w$]*)/.exec(body.slice(index));
			if (!spread) {
				return fail(`Unsupported spread at offset ${index} of an entry array`);
			}
			items.push({ kind: 'spread', name: spread[1] });
			index += spread[0].length - 1;
			continue;
		}
		if (character === '\'' || character === '"' || character === '`') {
			const end = skipString(body, index);
			items.push({ kind: 'entry', value: body.slice(index + 1, end) });
			index = end;
			continue;
		}
		return fail(`Unsupported token "${body.slice(index, index + 40)}" in an entry array`);
	}
	return items;
}

function readConstArray(source: string, name: string): ArrayItem[] {
	const declaration = new RegExp(`(?:const|let|var)\\s+${name}\\s*(?::[^=]*)?=\\s*\\[`).exec(source);
	if (!declaration) {
		return fail(`Cannot find the "${name}" entry array`);
	}
	return readItems(readArrayBody(source, declaration.index + declaration[0].length - 1));
}

function resolveItems(source: string, items: readonly ArrayItem[], seen: ReadonlySet<string>): string[] {
	const entries: string[] = [];
	for (const item of items) {
		if (item.kind === 'entry') {
			entries.push(item.value);
			continue;
		}
		if (seen.has(item.name)) {
			return fail(`The "${item.name}" entry array is spread more than once`);
		}
		entries.push(...resolveItems(source, readConstArray(source, item.name), new Set([...seen, item.name])));
	}
	return entries;
}

/**
 * Reads the entry points that the vendored source declares for the server-and-web target, without
 * importing its bundler (which runs its own command on import).
 */
export function readUpstreamEntryPoints(): string[] {
	const source = fs.readFileSync(upstreamBundleIndex, 'utf8');
	const declaration = source.indexOf('function getEntryPointsForTarget');
	if (declaration === -1) {
		return fail('Cannot find getEntryPointsForTarget');
	}
	const target = source.indexOf('case \'server-web\':', declaration);
	if (target === -1) {
		return fail('Cannot find the server-web case of getEntryPointsForTarget');
	}
	const returned = source.indexOf('return [', target);
	if (returned === -1) {
		return fail('Cannot find the entry array that getEntryPointsForTarget returns for server-web');
	}
	return resolveItems(source, readItems(readArrayBody(source, returned + 'return '.length)), new Set());
}

/** Fails when the declared entry points and the vendored source's server-and-web target differ. */
export function assertEntryParity(declared: readonly string[] = entryPoints): void {
	const upstream = readUpstreamEntryPoints();
	const expected = upstream.filter(entry => !isExcludedEntry(entry));
	const excluded = declared.filter(entry => isExcludedEntry(entry));
	const missing = expected.filter(entry => !declared.includes(entry));
	const unexpected = declared.filter(entry => !upstream.includes(entry) && !isExcludedEntry(entry));
	if (excluded.length > 0 || missing.length > 0 || unexpected.length > 0) {
		const details = [
			excluded.length > 0 ? `excluded by src/lib/exclusions.ts: ${excluded.join(', ')}` : undefined,
			missing.length > 0 ? `missing from src/lib/entries.ts: ${missing.join(', ')}` : undefined,
			unexpected.length > 0 ? `not declared by the vendored source: ${unexpected.join(', ')}` : undefined,
		].filter(Boolean).join('\n  ');
		throw new Error(`The declared server-and-web entry points do not match the vendored source:\n  ${details}`);
	}
	console.log(`[entries] ${entryPoints.length} entry points match the vendored server-and-web target without the excluded entries`);
}

/** Fails when a declared entry point has no source file in the vendored source. */
export function assertEntrySourcesExist(declared: readonly string[] = entryPoints): void {
	const missing = declared.filter(entry => !fs.existsSync(path.join(sourceDir, `${entry}.ts`)));
	if (missing.length > 0) {
		throw new Error(`Entry points without a source file in ${sourceDir}:\n  ${missing.join('\n  ')}`);
	}
}

/** The bootstrap bundles of the server-and-web target, as declared by the vendored source. */
export async function readBootstrapEntryPoints(): Promise<string[]> {
	const { getBootstrapEntryPointsForTarget } = await importUpstream<{ getBootstrapEntryPointsForTarget(target: string): string[] }>('lib/esbuild.ts');
	const entries = getBootstrapEntryPointsForTarget('server-web');
	const missing = entries.filter(entry => !fs.existsSync(path.join(sourceDir, `${entry}.ts`)));
	if (missing.length > 0) {
		throw new Error(`Bootstrap entry points without a source file in ${sourceDir}:\n  ${missing.join('\n  ')}`);
	}
	return entries;
}
