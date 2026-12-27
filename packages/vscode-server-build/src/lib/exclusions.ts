import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as esbuild from 'esbuild';
import { sourceDir } from './paths.ts';

/** Source trees that never enter a bundle, because this product does not ship the agent and sessions features. */
export const excludedPrefixes: readonly string[] = [
	'vs/platform/agentHost/',
	'vs/sessions/',
	'vs/workbench/contrib/sessions/',
	'vs/workbench/services/agentHost/',
	'vs/workbench/contrib/chat/',
	'vs/workbench/contrib/sessionChanges/',
	'vs/workbench/contrib/agentsVoice/',
	'vs/workbench/contrib/canvases/',
	'vs/workbench/contrib/chatWindow/',
	'vs/workbench/contrib/remoteCodingAgents/',
	'vs/workbench/contrib/aiToolUsage/',
];

/** Single modules that never enter a bundle: the chat and agent host parts of the extension API and of the server, and the entry points this product does not ship. */
export const excludedModules: readonly string[] = [
	'vs/code/browser/workbench/workbench.ts',
	'vs/editor/common/services/editorWebWorkerMain.ts',
	'vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain.ts',
	'vs/workbench/services/languageDetection/browser/languageDetectionWebWorkerMain.ts',
	'vs/workbench/services/search/worker/localFileSearchMain.ts',
	'vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain.ts',
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.linux.ts',
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.darwin.ts',
	'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.win.ts',
	'vs/workbench/api/browser/mainThreadBrowserTunnelProxy.ts',
	'vs/workbench/api/browser/mainThreadChatAgents2.ts',
	'vs/workbench/api/browser/mainThreadChatCodeMapper.ts',
	'vs/workbench/api/browser/mainThreadChatContext.ts',
	'vs/workbench/api/browser/mainThreadChatDebug.ts',
	'vs/workbench/api/browser/mainThreadChatInputNotification.ts',
	'vs/workbench/api/browser/mainThreadChatOutputRenderer.ts',
	'vs/workbench/api/browser/mainThreadChatSessions.ts',
	'vs/workbench/api/browser/mainThreadChatStatus.ts',
	'vs/workbench/api/browser/mainThreadRemoteAgentHosts.ts',
	'vs/workbench/api/common/extHostChatAgents2.ts',
	'vs/workbench/api/common/extHostChatContext.ts',
	'vs/workbench/api/common/extHostChatSessions.ts',
	'vs/workbench/api/common/extHostCodeMapper.ts',
	'vs/workbench/api/common/extHostLanguageModelTools.ts',
	'vs/workbench/api/common/extHostLanguageModels.ts',
	'vs/workbench/api/common/extHostRemoteAgentHosts.ts',
	'vs/workbench/api/node/extHostBrowserTunnelProxy.ts',
	'vs/server/node/agentHostChannel.ts',
	'vs/server/node/serverAgentHostEnvironment.ts',
	'vs/server/node/serverAgentHostManager.ts',
];

const excludedModuleSet = new Set(excludedModules);

/** Whether a path relative to the vendored source root belongs to the excluded surface. */
export function isExcludedSource(relativePath: string): boolean {
	return excludedPrefixes.some(prefix => relativePath.startsWith(prefix) || relativePath === prefix.slice(0, -1))
		|| excludedModuleSet.has(relativePath);
}

/** Whether an entry point of the vendored source belongs to the excluded surface. */
export function isExcludedEntry(entry: string): boolean {
	return isExcludedSource(`${entry}.ts`);
}

/** Whether a module belongs to the browser layer, whose top level reads `window` and `document`. */
function isBrowserSource(relativePath: string): boolean {
	return /(^|\/)browser\//.test(relativePath);
}

/** Whether a module of the kept surface cannot enter a bundle that Node runs. */
function isUnloadableInNode(modulePath: string): boolean {
	return isBrowserSource(modulePath) && !isExcludedSource(modulePath);
}

function toSourceRelative(importerFolder: string, specifier: string): string | undefined {
	const absolute = path.resolve(importerFolder, specifier);
	const relative = path.relative(sourceDir, absolute);
	if (relative.startsWith('..') || path.isAbsolute(relative)) {
		return undefined;
	}
	return relative.split(path.sep).join('/');
}

function resolveSourceFile(relativePath: string): string | undefined {
	const withoutExtension = relativePath.replace(/\.js$/, '');
	const candidates = [`${withoutExtension}.ts`, `${relativePath}.ts`, `${relativePath}/index.ts`, relativePath];
	for (const candidate of candidates) {
		if (fs.existsSync(path.join(sourceDir, candidate))) {
			return candidate;
		}
	}
	return undefined;
}

function resolveImport(importer: string, specifier: string): string | undefined {
	if (!specifier.startsWith('.')) {
		return undefined;
	}
	const relative = toSourceRelative(path.dirname(path.join(sourceDir, importer)), specifier);
	return relative === undefined ? undefined : resolveSourceFile(relative);
}

const importFrom = /(?:^|[\n;])\s*(?:import|export)\s+([\s\S]*?)\s*from\s*['"]([^'"]+)['"]/g;
const importBare = /(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g;
const importDynamic = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const dynamicDestructuring = /\{\s*([^}]*)\}\s*=\s*await\s+import\s*\(/g;

const isTestPath = (relativePath: string): boolean => /(^|\/)(test|tests)\//.test(relativePath) || relativePath.endsWith('.test.ts');

function walkSource(folder: string, visit: (relativePath: string) => void, prefix = ''): void {
	for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
		const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isDirectory()) {
			walkSource(path.join(folder, entry.name), visit, relativePath);
		} else if (entry.isFile() && relativePath.endsWith('.ts') && !relativePath.endsWith('.d.ts')) {
			visit(relativePath);
		}
	}
}

interface StubExports {
	readonly names: Set<string>;
	hasDefault: boolean;
}

function parseClause(clause: string): { names: string[]; hasDefault: boolean; namespaces: string[] } {
	const names: string[] = [];
	const namespaces: string[] = [];
	let hasDefault = false;
	let rest = clause.trim();
	if (rest.startsWith('type ')) {
		rest = rest.slice(5).trim();
	}
	const braces = /\{([\s\S]*)\}/.exec(rest);
	if (braces) {
		for (const part of braces[1].split(',')) {
			const trimmed = part.trim().replace(/^type\s+/, '');
			if (trimmed) {
				names.push(trimmed.split(/\s+as\s+/)[0].trim());
			}
		}
		rest = rest.replace(braces[0], '').trim();
	}
	for (const piece of rest.split(',').map(piece => piece.trim()).filter(Boolean)) {
		const namespace = /^\*\s*as\s+([\w$]+)$/.exec(piece);
		if (namespace) {
			namespaces.push(namespace[1]);
		} else if (/^[\w$]+$/.test(piece)) {
			hasDefault = true;
		}
	}
	return { names, hasDefault, namespaces };
}

let cachedStubs: Map<string, StubExports> | undefined;

/**
 * The names that kept modules import from the excluded modules, so that the stubs the bundler
 * substitutes export exactly those names. A name the scan misses fails the build.
 */
export function collectStubExports(): ReadonlyMap<string, StubExports> {
	if (cachedStubs) {
		return cachedStubs;
	}
	const stubs = new Map<string, StubExports>();
	const stubFor = (target: string): StubExports => {
		let stub = stubs.get(target);
		if (!stub) {
			stub = { names: new Set(), hasDefault: false };
			stubs.set(target, stub);
		}
		return stub;
	};

	walkSource(sourceDir, relativePath => {
		if (isTestPath(relativePath) || isExcludedSource(relativePath)) {
			return;
		}
		const contents = fs.readFileSync(path.join(sourceDir, relativePath), 'utf8');
		for (const match of contents.matchAll(importFrom)) {
			const target = resolveImport(relativePath, match[2]);
			if (target === undefined || !isExcludedSource(target)) {
				continue;
			}
			const stub = stubFor(target);
			const clause = parseClause(match[1]);
			for (const name of clause.names) {
				stub.names.add(name);
			}
			stub.hasDefault ||= clause.hasDefault;
			for (const namespace of clause.namespaces) {
				for (const member of contents.matchAll(new RegExp(`\\b${namespace}\\.([A-Za-z_$][\\w$]*)`, 'g'))) {
					stub.names.add(member[1]);
				}
			}
		}
		for (const match of contents.matchAll(importBare)) {
			const target = resolveImport(relativePath, match[1]);
			if (target !== undefined && isExcludedSource(target)) {
				stubFor(target);
			}
		}
		for (const match of contents.matchAll(importDynamic)) {
			const target = resolveImport(relativePath, match[1]);
			if (target === undefined || !isExcludedSource(target)) {
				continue;
			}
			const stub = stubFor(target);
			for (const destructured of contents.matchAll(dynamicDestructuring)) {
				for (const part of destructured[1].split(',')) {
					const name = part.trim().split(/\s*:\s*/)[0].trim();
					if (/^[A-Za-z_$][\w$]*$/.test(name)) {
						stub.names.add(name);
					}
				}
			}
		}
	});

	cachedStubs = stubs;
	return stubs;
}

let cachedKeptImports: Set<string> | undefined;

/** Every name kept modules import, so that a token only gets registered when kept code can ask for it. */
function keptImportedNames(): ReadonlySet<string> {
	if (cachedKeptImports) {
		return cachedKeptImports;
	}
	const names = new Set<string>();
	walkSource(sourceDir, relativePath => {
		if (isTestPath(relativePath) || isExcludedSource(relativePath)) {
			return;
		}
		const contents = readSource(relativePath);
		for (const match of contents.matchAll(importFrom)) {
			for (const name of parseClause(match[1]).names) {
				names.add(name);
			}
		}
		for (const match of contents.matchAll(importDynamic)) {
			for (const destructured of contents.matchAll(dynamicDestructuring)) {
				for (const part of destructured[1].split(',')) {
					const name = part.trim().split(/\s*:\s*/)[0].trim();
					if (/^[A-Za-z_$][\w$]*$/.test(name)) {
						names.add(name);
					}
				}
			}
		}
	});
	cachedKeptImports = names;
	return names;
}

interface ImportBinding {
	readonly specifier: string;
	readonly imported: string;
}

interface ModuleFacts {
	/** `const IFoo = createDecorator('foo')` declarations, by name. */
	readonly decorators: Map<string, string>;
	/** Value imports and re-exports, by the name they are known under in the module. */
	readonly imports: Map<string, ImportBinding>;
	/** The service identifiers the module registers. */
	readonly tokens: string[];
	/** The extension host proxy identifiers the module registers a named customer for. */
	readonly namedCustomers: { namespace: string; member: string }[];
}

const importNamed = /import\s+(?!type\s)\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
const exportNamed = /export\s+(?!type\s)\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
const registerSingletonCall = /registerSingleton\(\s*(\w+)\s*,/g;
const namedCustomerDecorator = /@extHostNamedCustomer\(\s*(\w+)\.(\w+)\s*\)/g;
const decoratorDeclaration = /(?:^|[\n;])\s*(?:export\s+)?const\s+(\w+)\s*=\s*createDecorator/g;

function readDecoratorId(contents: string, from: number): string | undefined {
	const open = contents.indexOf('(', from);
	if (open === -1) {
		return undefined;
	}
	let depth = 0;
	for (let index = open; index < contents.length; index++) {
		if (contents[index] === '(') {
			depth++;
		} else if (contents[index] === ')') {
			depth--;
			if (depth === 0) {
				return /['"]([^'"]*)['"]/.exec(contents.slice(open + 1, index))?.[1];
			}
		}
	}
	return undefined;
}

function readBindingClause(clause: string): { local: string; imported: string }[] {
	const bindings: { local: string; imported: string }[] = [];
	for (const part of clause.split(',')) {
		const trimmed = part.trim();
		if (!trimmed || trimmed.startsWith('type ')) {
			continue;
		}
		const [imported, local] = trimmed.split(/\s+as\s+/).map(piece => piece.trim());
		if (/^[\w$]+$/.test(imported)) {
			bindings.push({ local: local || imported, imported });
		}
	}
	return bindings;
}

const factsCache = new Map<string, ModuleFacts>();

function readSource(modulePath: string): string {
	return fs.readFileSync(path.join(sourceDir, modulePath), 'utf8');
}

function moduleFacts(modulePath: string): ModuleFacts {
	const cached = factsCache.get(modulePath);
	if (cached) {
		return cached;
	}

	const contents = readSource(modulePath);
	const decorators = new Map<string, string>();
	for (const match of contents.matchAll(decoratorDeclaration)) {
		const id = readDecoratorId(contents, match.index + match[0].length);
		if (id !== undefined) {
			decorators.set(match[1], id);
		}
	}

	const imports = new Map<string, ImportBinding>();
	for (const match of contents.matchAll(importNamed)) {
		for (const binding of readBindingClause(match[1])) {
			imports.set(binding.local, { specifier: match[2], imported: binding.imported });
		}
	}
	for (const match of contents.matchAll(exportNamed)) {
		for (const binding of readBindingClause(match[1])) {
			imports.set(binding.local, { specifier: match[2], imported: binding.imported });
		}
	}

	const tokens = [...new Set([...contents.matchAll(registerSingletonCall)].map(match => match[1]))];
	const namedCustomers = [...contents.matchAll(namedCustomerDecorator)].map(match => ({ namespace: match[1], member: match[2] }));

	const facts: ModuleFacts = { decorators, imports, tokens, namedCustomers };
	factsCache.set(modulePath, facts);
	return facts;
}

type Binding =
	| { readonly kind: 'decorator'; readonly id: string }
	| { readonly kind: 'import'; readonly specifier: string; readonly imported: string }
	| { readonly kind: 'inert' };

function bindingOf(facts: ModuleFacts, name: string): Binding {
	const id = facts.decorators.get(name);
	if (id !== undefined) {
		return { kind: 'decorator', id };
	}
	const binding = facts.imports.get(name);
	if (binding) {
		return { kind: 'import', specifier: binding.specifier, imported: binding.imported };
	}
	return { kind: 'inert' };
}

interface StubPlan {
	/** Names the stub has to export, because kept code or another stub imports them. */
	readonly exported: ReadonlySet<string>;
	/** Names the stub only needs for its own registrations. */
	readonly bound: ReadonlySet<string>;
	readonly hasDefault: boolean;
}

interface Registration {
	readonly module: string;
	readonly name: string;
}

interface NamedCustomerRegistration extends Registration {
	readonly member: string;
}

interface Registrations {
	readonly tokens: readonly Registration[];
	readonly customers: readonly NamedCustomerRegistration[];
}

let cachedPlans: Map<string, StubPlan> | undefined;
let cachedRegistrations: Registrations | undefined;

/** The source module and name a binding finally resolves to, following imports and re-exports. */
function resolveDeclaration(modulePath: string, name: string): Registration | undefined {
	let current = modulePath;
	let currentName = name;
	for (let depth = 0; depth < 32; depth++) {
		const binding = bindingOf(moduleFacts(current), currentName);
		if (binding.kind === 'decorator') {
			return { module: current, name: currentName };
		}
		if (binding.kind !== 'import') {
			return undefined;
		}
		const next = resolveImport(current, binding.specifier);
		if (next === undefined) {
			return undefined;
		}
		current = next;
		currentName = binding.imported;
	}
	return undefined;
}

let cachedKeptRegistrations: Set<string> | undefined;

/** The service identifiers kept modules register themselves, which no stub may stand in for. */
function keptRegistrations(): ReadonlySet<string> {
	if (cachedKeptRegistrations) {
		return cachedKeptRegistrations;
	}
	const keys = new Set<string>();
	walkSource(sourceDir, relativePath => {
		if (isTestPath(relativePath) || isExcludedSource(relativePath)) {
			return;
		}
		for (const token of moduleFacts(relativePath).tokens) {
			const declaration = resolveDeclaration(relativePath, token);
			if (declaration) {
				keys.add(`${declaration.module}:${declaration.name}`);
			}
		}
	});
	cachedKeptRegistrations = keys;
	return keys;
}

/**
 * What every stub has to provide: the names kept modules import, the service identifiers and
 * extension host customers the excluded module registers, and everything those bindings reach
 * in turn, so that a token keeps the identity of the module that declares it.
 */
function planStubs(): ReadonlyMap<string, StubPlan> {
	if (cachedPlans) {
		return cachedPlans;
	}

	const exported = new Map<string, Set<string>>();
	const bound = new Map<string, Set<string>>();
	const defaults = new Set<string>();
	const add = (map: Map<string, Set<string>>, modulePath: string, name: string): boolean => {
		let names = map.get(modulePath);
		if (!names) {
			names = new Set();
			map.set(modulePath, names);
		}
		if (names.has(name)) {
			return false;
		}
		names.add(name);
		return true;
	};

	const keptImports = keptImportedNames();
	for (const [target, stub] of collectStubExports()) {
		for (const name of stub.names) {
			add(exported, target, name);
		}
		if (stub.hasDefault) {
			defaults.add(target);
		}
	}

	const tokens = new Map<string, Registration>();
	const customers = new Map<string, NamedCustomerRegistration>();
	walkSource(sourceDir, relativePath => {
		if (!isExcludedSource(relativePath) || isTestPath(relativePath)) {
			return;
		}
		const facts = moduleFacts(relativePath);
		for (const token of facts.tokens) {
			add(bound, relativePath, token);
			const declaration = resolveDeclaration(relativePath, token);
			if (declaration && keptImports.has(declaration.name) && !keptRegistrations().has(`${declaration.module}:${declaration.name}`)) {
				tokens.set(`${declaration.module}:${declaration.name}`, declaration);
			}
		}
		for (const customer of facts.namedCustomers) {
			add(bound, relativePath, customer.namespace);
			const declaration = resolveDeclaration(relativePath, customer.namespace);
			if (declaration) {
				customers.set(`${declaration.module}:${customer.member}`, { ...declaration, member: customer.member });
			}
		}
	});

	// The registrations the stubs cannot carry: the excluded module that registers them never
	// enters a bundle, because nothing kept imports it.
	for (const registration of [...tokens.values(), ...customers.values()]) {
		if (isExcludedSource(registration.module)) {
			add(exported, registration.module, registration.name);
		}
	}

	let changed = true;
	while (changed) {
		changed = false;
		for (const [modulePath, names] of [...exported, ...bound]) {
			const facts = moduleFacts(modulePath);
			for (const name of names) {
				const binding = bindingOf(facts, name);
				if (binding.kind !== 'import') {
					continue;
				}
				const target = resolveImport(modulePath, binding.specifier);
				if (target !== undefined && target !== modulePath && isExcludedSource(target)) {
					changed = add(exported, target, binding.imported) || changed;
				}
			}
		}
	}

	const plans = new Map<string, StubPlan>();
	for (const modulePath of new Set([...exported.keys(), ...bound.keys(), ...defaults])) {
		plans.set(modulePath, {
			exported: exported.get(modulePath) ?? new Set(),
			bound: bound.get(modulePath) ?? new Set(),
			hasDefault: defaults.has(modulePath),
		});
	}

	cachedRegistrations = {
		tokens: [...tokens.values()].sort((a, b) => `${a.module}:${a.name}`.localeCompare(`${b.module}:${b.name}`)),
		customers: [...customers.values()].sort((a, b) => `${a.module}:${a.member}`.localeCompare(`${b.module}:${b.member}`)),
	};
	cachedPlans = plans;
	return plans;
}

/**
 * A value that keeps kept code linking against an excluded module: it can be called, constructed,
 * extended, read from and iterated, it never runs anything, and `await` on it settles instead of
 * hanging. Calls and property reads return the same value, so kept code that uses the result of an
 * excluded call never reads a property of `undefined`. The value `await` settles with is not a
 * thenable itself, so a resolution never loops.
 */
const inertPrelude = `const inertTarget = function () {};
const makeInert = (then) => {
	const proxy = new Proxy(inertTarget, {
		get(target, property) {
			if (property === 'then') { return then; }
			if (property === 'prototype') { return target.prototype; }
			if (property === Symbol.toPrimitive) { return () => 'excluded'; }
			if (property === Symbol.toStringTag) { return 'ExcludedModule'; }
			if (property === Symbol.iterator) { return function* () {}; }
			if (property === Symbol.asyncIterator) { return async function* () {}; }
			return proxy;
		},
		apply() { return proxy; },
		construct() { return proxy; },
		has() { return true; },
	});
	return proxy;
};
const inert = makeInert((onFulfilled) => {
	if (typeof onFulfilled === 'function') { onFulfilled(inertValue); }
	return inert;
});
const inertValue = makeInert(undefined);
`;

/** Stub exports whose call has to stay falsy, because kept code gates a fatal path on the result. */
const undefinedCallExports: ReadonlyMap<string, ReadonlySet<string>> = new Map([
	['vs/server/node/serverAgentHostManager.ts', new Set(['readGithubEnvironmentOptions'])],
]);

const instantiationModule = 'vs/platform/instantiation/common/instantiation.js';
const extensionsModule = 'vs/platform/instantiation/common/extensions.js';
const customersModule = 'vs/workbench/services/extensions/common/extHostCustomers.js';

function relativeSpecifier(modulePath: string, target: string): string {
	const from = path.dirname(path.join(sourceDir, modulePath));
	const relative = path.relative(from, path.join(sourceDir, target)).split(path.sep).join('/');
	return relative.startsWith('.') ? relative : `./${relative}`;
}

function registrationHelpers(needsExtensions: boolean, needsCustomers: boolean): string[] {
	const helpers: string[] = [];
	if (needsExtensions) {
		helpers.push(`const registerInert = (token) => {
	if (!getSingletonServiceDescriptors().some(([id]) => id === token)) { registerSingleton(token, inert); }
};`);
	}
	if (needsCustomers) {
		helpers.push(`const registerCustomer = (identifier) => {
	if (identifier && !ExtHostCustomersRegistry.getNamedCustomers().some(([id]) => id === identifier)) { extHostNamedCustomer(identifier)(inert); }
};`);
	}
	return helpers;
}

function renderStub(modulePath: string, node: boolean): string {
	const facts = moduleFacts(modulePath);
	const plan = planStubs().get(modulePath);
	const exportedNames = new Set(plan?.exported ?? []);
	const hasDefault = (plan?.hasDefault ?? false) || exportedNames.has('default');
	const names = new Set<string>([...exportedNames, ...(plan?.bound ?? [])]);
	names.delete('default');

	const imports: string[] = [];
	const declarations: string[] = [];
	const exports: string[] = [];
	const blocked = new Set<string>();
	let needsInstantiation = false;
	let needsExtensions = false;
	let needsCustomers = false;

	for (const name of [...names].sort()) {
		const binding = bindingOf(facts, name);
		if (binding.kind === 'decorator') {
			needsInstantiation = true;
			declarations.push(`const ${name} = createDecorator(${JSON.stringify(binding.id)});`);
		} else if (binding.kind === 'import') {
			const target = resolveImport(modulePath, binding.specifier);
			if (node && target !== undefined && isUnloadableInNode(target)) {
				blocked.add(name);
				declarations.push(`const ${name} = inert;`);
			} else {
				const clause = binding.imported === name ? name : `${binding.imported} as ${name}`;
				imports.push(`import { ${clause} } from ${JSON.stringify(binding.specifier)};`);
			}
		} else if (undefinedCallExports.get(modulePath)?.has(name)) {
			declarations.push(`const ${name} = function () { return undefined; };`);
		} else {
			declarations.push(`const ${name} = inert;`);
		}
		if (exportedNames.has(name)) {
			exports.push(name);
		}
	}

	const registrations: string[] = [];
	for (const token of facts.tokens) {
		const declaration = resolveDeclaration(modulePath, token);
		if (declaration && !keptRegistrations().has(`${declaration.module}:${declaration.name}`) && !blocked.has(token) && !(node && isUnloadableInNode(declaration.module))) {
			needsExtensions = true;
			registrations.push(`registerInert(${token});`);
		}
	}
	for (const customer of facts.namedCustomers) {
		const declaration = resolveDeclaration(modulePath, customer.namespace);
		if (blocked.has(customer.namespace) || (declaration && node && isUnloadableInNode(declaration.module))) {
			continue;
		}
		needsCustomers = true;
		registrations.push(`registerCustomer(${customer.namespace}.${customer.member});`);
	}

	if (needsInstantiation) {
		imports.push(`import { createDecorator } from ${JSON.stringify(relativeSpecifier(modulePath, instantiationModule))};`);
	}
	if (needsExtensions) {
		imports.push(`import { registerSingleton, getSingletonServiceDescriptors } from ${JSON.stringify(relativeSpecifier(modulePath, extensionsModule))};`);
	}
	if (needsCustomers) {
		imports.push(`import { extHostNamedCustomer, ExtHostCustomersRegistry } from ${JSON.stringify(relativeSpecifier(modulePath, customersModule))};`);
	}

	const helpers = registrationHelpers(needsExtensions, needsCustomers);

	const body: string[] = [inertPrelude, ...declarations];
	if (exports.length > 0) {
		body.push(`export { ${exports.join(', ')} };`);
	}
	if (hasDefault) {
		body.push('export default inert;');
	}
	if (registrations.length > 0) {
		body.push(`const applyRegistrations = () => {
${registrations.map(line => `\t${line}`).join('\n')}
};`);
		body.push(`try { applyRegistrations(); } catch { /* a module cycle can leave an imported binding uninitialized; the retry below covers it */ }`);
		body.push('queueMicrotask(applyRegistrations);');
	}

	if (imports.length === 0 && helpers.length === 0 && declarations.length === 0 && exports.length === 0 && !hasDefault) {
		return 'export {};\n';
	}
	return `${[...imports, ...helpers, ...body].join('\n')}\n`;
}

const excludedNamespace = 'vscode-server-excluded';
const registrationsNamespace = 'vscode-server-excluded-registrations';

/** The specifier a bundle injects to pick up the registrations that no stub inside it carries. */
export const registrationsEntry = 'vscode-server-excluded-registrations';

function renderRegistrations(node: boolean): string {
	planStubs();
	const registrations = cachedRegistrations;
	if (!registrations) {
		return 'export {};\n';
	}

	const tokens = registrations.tokens.filter(registration => !(node && isUnloadableInNode(registration.module)));
	const customers = registrations.customers.filter(registration => !(node && isUnloadableInNode(registration.module)));
	if (tokens.length === 0 && customers.length === 0) {
		return 'export {};\n';
	}

	const imports: string[] = [];
	const lines: string[] = [];
	const locals = new Map<string, string>();
	const bind = (registration: Registration): string => {
		const key = `${registration.module}:${registration.name}`;
		let local = locals.get(key);
		if (!local) {
			local = `binding${locals.size}`;
			locals.set(key, local);
			imports.push(`import { ${registration.name} as ${local} } from ${JSON.stringify(`./${registration.module}`)};`);
		}
		return local;
	};

	for (const token of tokens) {
		lines.push(`registerInert(${bind(token)});`);
	}
	for (const customer of customers) {
		lines.push(`registerCustomer(${bind(customer)}.${customer.member});`);
	}

	imports.push(`import { registerSingleton, getSingletonServiceDescriptors } from ${JSON.stringify(`./${extensionsModule}`)};`);
	imports.push(`import { extHostNamedCustomer, ExtHostCustomersRegistry } from ${JSON.stringify(`./${customersModule}`)};`);

	return `${[
		...imports,
		...registrationHelpers(true, true),
		inertPrelude,
		`const applyRegistrations = () => {
${lines.map(line => `\t${line}`).join('\n')}
};`,
		'try { applyRegistrations(); } catch { /* a module cycle can leave an imported binding uninitialized; the retry below covers it */ }',
		'queueMicrotask(applyRegistrations);',
	].join('\n')}\n`;
}

const serviceRegistryConsumer = /getSingletonServiceDescriptors\s*\(|ExtHostCustomersRegistry\s*\.\s*getNamedCustomers\s*\(/;

/** The modules that declare the registries instead of reading them. */
const serviceRegistryDefinitions = new Set([extensionsModule.replace(/\.js$/, '.ts')]);

let cachedGraph: { modules: Map<string, string[]>; consumers: Set<string> } | undefined;

function importGraph(): { modules: Map<string, string[]>; consumers: Set<string> } {
	if (cachedGraph) {
		return cachedGraph;
	}
	const modules = new Map<string, string[]>();
	const consumers = new Set<string>();
	walkSource(sourceDir, relativePath => {
		if (isTestPath(relativePath)) {
			return;
		}
		const contents = readSource(relativePath);
		if (serviceRegistryConsumer.test(contents) && !serviceRegistryDefinitions.has(relativePath)) {
			consumers.add(relativePath);
		}
		const specifiers = [
			...[...contents.matchAll(importFrom)].map(match => match[2]),
			...[...contents.matchAll(importBare)].map(match => match[1]),
			...[...contents.matchAll(importDynamic)].map(match => match[1]),
		];
		const targets = new Set<string>();
		for (const specifier of specifiers) {
			const target = resolveImport(relativePath, specifier);
			if (target !== undefined) {
				targets.add(target);
			}
		}
		modules.set(relativePath, [...targets]);
	});
	cachedGraph = { modules, consumers };
	return cachedGraph;
}

/** Whether a bundle of this entry point builds its services from the global registries. */
export function reachesServiceRegistry(entry: string): boolean {
	const { modules, consumers } = importGraph();
	const start = `${entry}.ts`;
	const seen = new Set<string>([start]);
	const queue = [start];
	while (queue.length > 0) {
		const current = queue.pop()!;
		if (consumers.has(current)) {
			return true;
		}
		for (const next of modules.get(current) ?? []) {
			if (!seen.has(next)) {
				seen.add(next);
				queue.push(next);
			}
		}
	}
	return false;
}

/**
 * Keeps the excluded surface out of every bundle: an excluded module resolves to a module that
 * carries no code of the excluded surface, but binds the service identifiers and extension host
 * customers the excluded module declared, and registers inert implementations for them. A bundle
 * that Node runs never imports a module of the browser layer to carry such a binding.
 */
export function exclusionsPlugin(platform: 'neutral' | 'node' = 'neutral'): esbuild.Plugin {
	const node = platform === 'node';
	return {
		name: 'vscode-server-exclusions',
		setup(build) {
			build.onResolve({ filter: new RegExp(`^${registrationsEntry}$`) }, () => ({ path: 'registrations', namespace: registrationsNamespace }));
			build.onLoad({ filter: /.*/, namespace: registrationsNamespace }, () => ({ contents: renderRegistrations(node), loader: 'ts', resolveDir: sourceDir }));

			build.onResolve({ filter: /^\./ }, args => {
				if (args.kind === 'entry-point') {
					return undefined;
				}
				const relative = toSourceRelative(args.resolveDir, args.path);
				if (relative === undefined) {
					return undefined;
				}
				const resolved = resolveSourceFile(relative) ?? relative;
				if (!isExcludedSource(resolved)) {
					return undefined;
				}
				return { path: resolved, namespace: excludedNamespace };
			});

			build.onLoad({ filter: /.*/, namespace: excludedNamespace }, args => {
				const extension = path.extname(args.path);
				const absolute = path.join(sourceDir, args.path);
				const resolveDir = path.dirname(absolute);
				if (extension === '.css') {
					return { contents: '', loader: 'css', resolveDir };
				}
				if ((extension !== '.ts' && extension !== '.js') || !fs.existsSync(absolute)) {
					return { contents: '', loader: 'empty', resolveDir };
				}
				return { contents: renderStub(args.path, node), loader: 'ts', resolveDir };
			});
		},
	};
}

/** The excluded paths that ended up in a bundle output or an artifact. */
export function findExcludedOutputPaths(root: string): string[] {
	const found: string[] = [];
	const walk = (folder: string, prefix: string): void => {
		for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
			const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
			if (isExcludedSource(relativePath)) {
				found.push(relativePath);
			} else if (entry.isDirectory()) {
				walk(path.join(folder, entry.name), relativePath);
			}
		}
	};
	if (fs.existsSync(root)) {
		walk(root, '');
	}
	return found;
}

/** Removes what the upstream resource copy put under the excluded paths, and fails when something stays. */
export function pruneExcludedOutput(root: string): void {
	for (const relativePath of findExcludedOutputPaths(root)) {
		fs.rmSync(path.join(root, relativePath), { recursive: true, force: true });
	}
	const remaining = findExcludedOutputPaths(root);
	if (remaining.length > 0) {
		throw new Error(`The output still holds excluded paths:\n  ${remaining.sort().join('\n  ')}`);
	}
}

/** Fails when a bundle took a module of the excluded surface into its module graph. */
export function assertNoExcludedInputs(entries: readonly { entry: string; inputs: readonly string[] }[]): void {
	const offending: string[] = [];
	for (const { entry, inputs } of entries) {
		for (const input of inputs) {
			const absolute = path.isAbsolute(input) ? input : path.resolve(process.cwd(), input);
			const relative = path.relative(sourceDir, absolute).split(path.sep).join('/');
			if (!relative.startsWith('..') && !path.isAbsolute(relative) && isExcludedSource(relative)) {
				offending.push(`${entry}: ${relative}`);
			}
		}
	}
	if (offending.length > 0) {
		throw new Error(`Bundles took excluded modules into their module graph:\n  ${offending.sort().join('\n  ')}`);
	}
}
