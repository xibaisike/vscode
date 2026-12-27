import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildRoot, sourceDir } from './lib/paths.ts';
import { assertEntryParity, assertEntrySourcesExist, cssBundleEntryPoints, entryPoints, readBootstrapEntryPoints, serverEntryPoints } from './lib/entries.ts';
import { assertNoExcludedInputs, exclusionsPlugin, pruneExcludedOutput, reachesServiceRegistry, registrationsEntry } from './lib/exclusions.ts';
import { externalsPlugin, packageNameOf } from './lib/externals.ts';
import { readBuildIdentity } from './lib/identity.ts';
import { buildProductConfiguration } from './lib/product.ts';
import { contentPlugin, cssExternalPlugin, inlineMinimistPlugin } from './lib/plugins.ts';
import { assertScannedExtensionsMatchDirectory, scanBuiltinExtensions, toArrayLiteralBody } from './lib/builtinExtensions.ts';
import { assertVendoredTreeClean } from './lib/git.ts';
import { importUpstream } from './lib/upstream.ts';
import { parseProfile, profiles } from './lib/profiles.ts';

interface TextEdit {
	readonly start: number;
	readonly end: number;
	readonly newText: string;
}

interface NlsCollector {
	entries: Map<string, unknown>;
	add(entry: unknown): void;
}

interface BundleModule {
	getBundleOptions(minify: boolean, platform: 'neutral' | 'node'): esbuild.BuildOptions;
	bundleAssetLoaders: Record<string, esbuild.Loader>;
}

interface NlsModule {
	nlsPlugin(options: { baseDir: string; collector: NlsCollector }): esbuild.Plugin;
	createNLSCollector(): NlsCollector;
	finalizeNLS(collector: NlsCollector, outDir: string): Promise<{ indexMap: Map<string, number>; messageCount: number }>;
	postProcessNLS(content: string, indexMap: Map<string, number>, preserveEnglish: boolean): { code: string; edits: readonly TextEdit[] };
}

interface PrivateToPropertyModule {
	adjustSourceMap(sourceMap: unknown, originalCode: string, edits: readonly TextEdit[]): unknown;
}

interface ResourcesModule {
	copyResources(srcDir: string, outDir: string, target: string, minify: boolean): Promise<void>;
}

interface StandaloneModule {
	compileStandaloneFiles(srcDir: string, outDir: string, target: string, minify: boolean): Promise<void>;
}

interface SvgModule {
	optimizeSvgFiles(outDir: string, minify: boolean): Promise<void>;
}

function toObjectLiteralBody(value: unknown): string {
	const json = JSON.stringify(value);
	return json.substring(1, json.length - 1);
}

interface ExternalImport {
	readonly path: string;
	readonly kinds: readonly string[];
}

function collectExternals(result: esbuild.BuildResult): ExternalImport[] {
	const externals = new Map<string, Set<string>>();
	for (const output of Object.values(result.metafile?.outputs ?? {})) {
		for (const imported of output.imports) {
			if (imported.external) {
				externals.set(imported.path, new Set([...externals.get(imported.path) ?? [], imported.kind]));
			}
		}
	}
	return [...externals].map(([path, kinds]) => ({ path, kinds: [...kinds].sort() }))
		.sort((a, b) => a.path.localeCompare(b.path));
}

async function main(): Promise<void> {
	const profile = parseProfile();
	const { minify, nls, outDir: outDirName } = profiles[profile];
	const outDir = path.join(buildRoot, outDirName);
	const started = Date.now();

	assertEntryParity();
	assertEntrySourcesExist();
	const bootstrapEntryPoints = await readBootstrapEntryPoints();

	const identity = await readBuildIdentity();
	const product = buildProductConfiguration(identity);
	await assertScannedExtensionsMatchDirectory();
	const builtinExtensions = toArrayLiteralBody(await scanBuiltinExtensions());

	const bundle = await importUpstream<BundleModule>('next/bundle.ts');
	const nlsModule = nls ? await importUpstream<NlsModule>('next/nls-plugin.ts') : undefined;
	const { adjustSourceMap } = await importUpstream<PrivateToPropertyModule>('next/private-to-property.ts');
	const { copyResources } = await importUpstream<ResourcesModule>('next/resources.ts');
	const { compileStandaloneFiles } = await importUpstream<StandaloneModule>('next/standalone.ts');
	const { optimizeSvgFiles } = await importUpstream<SvgModule>('next/svg.ts');

	await fs.promises.rm(outDir, { recursive: true, force: true });
	await fs.promises.mkdir(outDir, { recursive: true });
	await fs.promises.writeFile(path.join(outDir, 'date'), identity.date, 'utf8');

	console.log(`[bundle] ${profile} profile → ${outDir}`);

	const content = contentPlugin({ product: toObjectLiteralBody(product), builtinExtensions });
	const collector = nlsModule?.createNLSCollector();
	const results: { entry: string; result: esbuild.BuildResult }[] = [];
	const externals: Record<string, ExternalImport[]> = {};

	const bundleEntry = async (entry: string, platform: 'neutral' | 'node') => {
		const entryPath = path.join(sourceDir, `${entry}.ts`);
		const bundlesCss = cssBundleEntryPoints.has(entry);
		const plugins: esbuild.Plugin[] = [
			exclusionsPlugin(platform),
			...(platform === 'node' ? [inlineMinimistPlugin()] : []),
			externalsPlugin(),
			...(bundlesCss ? [] : [cssExternalPlugin()]),
			content,
		];
		if (nlsModule && collector) {
			plugins.push(nlsModule.nlsPlugin({ baseDir: sourceDir, collector }));
		}

		const result = await esbuild.build({
			...bundle.getBundleOptions(minify, platform),
			packages: 'bundle',
			metafile: true,
			entryPoints: bundlesCss ? [{ in: entryPath, out: entry }] : [entryPath],
			...(bundlesCss ? { outdir: outDir } : { outfile: path.join(outDir, `${entry}.js`) }),
			loader: bundle.bundleAssetLoaders,
			assetNames: 'media/[name]',
			// A bundle that builds its services from the global registries needs the registrations
			// of the excluded modules that never enter it.
			...(reachesServiceRegistry(entry) ? { inject: [registrationsEntry] } : {}),
			plugins,
		});

		results.push({ entry, result });
		externals[entry] = collectExternals(result);
	};

	await Promise.all(entryPoints.map(entry => bundleEntry(entry, serverEntryPoints.includes(entry) ? 'node' : 'neutral')));
	for (const entry of bootstrapEntryPoints) {
		await bundleEntry(entry, 'node');
	}

	assertNoExcludedInputs(results.map(({ entry, result }) => ({ entry, inputs: Object.keys(result.metafile?.inputs ?? {}) })));

	let indexMap = new Map<string, number>();
	if (nlsModule && collector) {
		const finalized = await nlsModule.finalizeNLS(collector, outDir);
		indexMap = finalized.indexMap;
		console.log(`[bundle] ${finalized.messageCount} localized messages`);
	}

	const nlsEdits = new Map<string, { preNLSCode: string; edits: readonly TextEdit[] }>();
	const deferredMaps: { path: string; text: string; contents: Uint8Array }[] = [];
	for (const { result } of results) {
		for (const file of result.outputFiles ?? []) {
			await fs.promises.mkdir(path.dirname(file.path), { recursive: true });
			if (file.path.endsWith('.js') || file.path.endsWith('.css')) {
				let contents = file.text;
				if (file.path.endsWith('.js') && indexMap.size > 0 && nlsModule) {
					const preNLSCode = contents;
					const processed = nlsModule.postProcessNLS(contents, indexMap, false);
					contents = processed.code;
					if (processed.edits.length > 0) {
						nlsEdits.set(file.path, { preNLSCode, edits: processed.edits });
					}
				}
				await fs.promises.writeFile(file.path, contents);
			} else if (file.path.endsWith('.map')) {
				deferredMaps.push({ path: file.path, text: file.text, contents: file.contents });
			} else {
				await fs.promises.writeFile(file.path, file.contents);
			}
		}
	}

	for (const map of deferredMaps) {
		const edits = nlsEdits.get(map.path.replace(/\.map$/, ''));
		if (edits) {
			await fs.promises.writeFile(map.path, JSON.stringify(adjustSourceMap(JSON.parse(map.text), edits.preNLSCode, edits.edits)));
		} else {
			await fs.promises.writeFile(map.path, map.contents);
		}
	}

	if (nlsEdits.size > 0) {
		const errors: string[] = [];
		for (const jsPath of [...nlsEdits.keys()].sort()) {
			try {
				await esbuild.transform(await fs.promises.readFile(jsPath, 'utf8'), { loader: 'js', format: 'esm' });
			} catch (error) {
				errors.push(`${path.relative(outDir, jsPath)}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		if (errors.length > 0) {
			throw new Error(`Syntax errors in post-processed bundles:\n  ${errors.join('\n  ')}`);
		}
		console.log(`[bundle] Syntax check passed for ${nlsEdits.size} localized bundles`);
	}

	// The server resource set, not the server-and-web one: it holds the scripts a running server
	// loads and no workbench document, webview preload script, query or browser media.
	await copyResources(sourceDir, outDir, 'server', minify);
	await compileStandaloneFiles(sourceDir, outDir, 'server', minify);
	pruneExcludedOutput(outDir);
	await optimizeSvgFiles(outDir, minify);

	// The browser loads the bundles without an import map, so a bundle it runs must not import a
	// package by name when it loads: only the node bundles can resolve packages from the shipped
	// node_modules. Dynamic imports of packages stay in code paths that only Node runs.
	const browserEntries = entryPoints.filter(entry => !serverEntryPoints.includes(entry));
	const browserImports = browserEntries.flatMap(entry => externals[entry]
		.filter(imported => imported.kinds.includes('import-statement') && packageNameOf(imported.path) !== undefined)
		.map(imported => imported.path));
	if (browserImports.length > 0) {
		throw new Error(`Browser bundles import packages by name, which the browser cannot resolve:\n  ${[...new Set(browserImports)].sort().join('\n  ')}`);
	}

	await fs.promises.writeFile(
		path.join(buildRoot, `${outDirName}.json`),
		JSON.stringify({
			profile,
			outDir: outDirName,
			identity,
			externals: Object.fromEntries(Object.entries(externals)
				.map(([entry, imports]) => [entry, imports.map(imported => imported.path)])),
		}, undefined, '\t'));

	assertVendoredTreeClean();

	console.log(`[bundle] ${results.length} bundles in ${Date.now() - started}ms`);
}

main().catch(error => {
	console.error(`[bundle] ${error instanceof Error ? error.message : error}`);
	process.exit(1);
});
