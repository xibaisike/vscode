import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as esbuild from 'esbuild';
import { vscodeRoot } from './paths.ts';

export const productPlaceholder = '/*BUILD->INSERT_PRODUCT_CONFIGURATION*/';
export const builtinExtensionsPlaceholder = '/*BUILD->INSERT_BUILTIN_EXTENSIONS*/';

export interface ContentPatch {
	/** The file to patch, relative to the vendored source root. */
	readonly file: string;
	readonly find: string;
	readonly replace: string;
}

/**
 * Content patches applied while bundling, so that the vendored source stays clean. A patched file
 * must not contain `localize` calls: this plugin loads the file before the localization plugin
 * does, and a file it returns is not localized.
 */
export const contentPatches: readonly ContentPatch[] = [
	{
		file: 'src/server-main.ts',
		find: "if (parsedArgs['agent-host-ca'] !== undefined) {",
		replace: "if (!import.meta.main) {\n\t// Imported as a loader: the caller drives loadCodeWithNls().\n} else if (parsedArgs['agent-host-ca'] !== undefined) {",
	},
	{
		file: 'src/server-main.ts',
		find: 'function hasStdinWithoutTty(): boolean {',
		replace: `export async function loadCodeWithNls() {
	const nlsMetadataPath = import.meta.dirname;
	const nlsConfiguration = await resolveNLSConfiguration({ userLocale: 'en', osLocale: 'en', commit: product.commit, nlsMetadataHash: product.nlsMetadataHash, userDataPath: '', nlsMetadataPath });
	if (!fs.existsSync(path.join(nlsMetadataPath, 'nls.messages.json'))) {
		// Bundles without NLS metadata keep their inline English messages and must not read one.
		(nlsConfiguration as { defaultMessagesFile: string }).defaultMessagesFile = '';
	}
	return loadCode(nlsConfiguration);
}

function hasStdinWithoutTty(): boolean {`,
	},
	{
		file: 'src/vs/server/node/remoteLanguagePacks.ts',
		find: '\t\t\tdefaultMessagesFile,',
		replace: "\t\t\t// Bundles without NLS metadata keep their inline English messages and must not read one.\n\t\t\tdefaultMessagesFile: '',",
	},
];

export interface ContentPluginOptions {
	/** The body of the product configuration object literal. */
	readonly product: string;
	/** The body of the built-in extension array literal. */
	readonly builtinExtensions: string;
}

const localizeCall = /\blocalize2?\s*\(/;

export function contentPlugin(options: ContentPluginOptions): esbuild.Plugin {
	const patches = new Map<string, ContentPatch[]>();
	for (const patch of contentPatches) {
		const key = patch.file.split(path.sep).join('/');
		patches.set(key, [...patches.get(key) ?? [], patch]);
	}

	return {
		name: 'vscode-server-content',
		setup(build) {
			build.onLoad({ filter: /\.ts$/ }, async args => {
				if (args.path.endsWith('.d.ts')) {
					return undefined;
				}

				let contents = await fs.promises.readFile(args.path, 'utf8');
				let modified = false;

				if (contents.includes(productPlaceholder)) {
					contents = contents.replace(productPlaceholder, () => options.product);
					modified = true;
				}

				if (contents.includes(builtinExtensionsPlaceholder)) {
					contents = contents.replace(builtinExtensionsPlaceholder, () => options.builtinExtensions);
					modified = true;
				}

				const relativePath = path.relative(vscodeRoot, args.path).split(path.sep).join('/');
				for (const patch of patches.get(relativePath) ?? []) {
					if (!contents.includes(patch.find)) {
						throw new Error(`The content patch for ${relativePath} does not match: ${patch.find}`);
					}
					contents = contents.replace(patch.find, () => patch.replace);
					modified = true;
				}

				if (!modified) {
					return undefined;
				}

				if (localizeCall.test(contents)) {
					throw new Error(`${relativePath} is patched or carries a build placeholder and has localize calls, which would leave its messages out of the localization metadata.`);
				}

				return { contents, loader: 'ts' };
			});
		},
	};
}

/** Inlines `minimist` into the bootstrap bundles, which load it before the server resolves modules. */
export function inlineMinimistPlugin(): esbuild.Plugin {
	const minimist = path.join(vscodeRoot, 'node_modules', 'minimist', 'index.js');
	return {
		name: 'inline-minimist',
		setup(build) {
			build.onResolve({ filter: /^minimist$/ }, () => ({ path: minimist, external: false }));
		},
	};
}

/** Keeps stylesheet imports of bundles that do not bundle CSS, like upstream does. */
export function cssExternalPlugin(): esbuild.Plugin {
	return {
		name: 'css-external',
		setup(build) {
			build.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, external: true }));
		},
	};
}
