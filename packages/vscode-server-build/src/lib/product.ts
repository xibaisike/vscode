import * as fs from 'node:fs';
import * as path from 'node:path';
import { vscodeRoot } from './paths.ts';
import type { BuildIdentity } from './identity.ts';

/** The identity of the product this build ships, in place of the vendored source's own. */
export const productIdentity = {
	nameShort: 'VS Code Server',
	nameLong: 'VS Code Server (built from source)',
	applicationName: 'vscode-server',
	serverApplicationName: 'vscode-server',
	dataFolderName: '.vscode-server',
	serverDataFolderName: '.vscode-server',
	sharedDataFolderName: '.vscode-server-shared',
	urlProtocol: 'vscode-server',
	tunnelApplicationName: 'vscode-server-tunnel',
	win32MutexName: 'vscodeserver',
	win32DirName: 'VS Code Server',
	win32NameVersion: 'VS Code Server',
	win32RegValueName: 'VSCodeServer',
	win32ShellNameShort: 'VS Code &Server',
	win32AppUserModelId: 'VSCodeServer',
	win32TunnelServiceMutex: 'vscodeserver-tunnelservice',
	win32TunnelMutex: 'vscodeserver-tunnel',
	darwinBundleIdentifier: 'local.vscodeserver',
	linuxDesktopName: 'vscode-server.desktop',
	linuxIconName: 'vscode-server',
};

/** Settings that point the product at an extension gallery or a telemetry endpoint. */
export const galleryAndTelemetryKeys = [
	'extensionsGallery',
	'extensionGallery',
	'extensionGalleryUrl',
	'telemetryEndpoint',
	'telemetryEndpointUrl',
];

/** Declarations of built-in extensions that the marketplace serves. */
export const marketplaceBuiltInExtensionKeys = [
	'builtInExtensions',
	'webBuiltInExtensions',
];

export function readUpstreamProduct(): Record<string, unknown> {
	return JSON.parse(fs.readFileSync(path.join(vscodeRoot, 'product.json'), 'utf8'));
}

/**
 * The product configuration embedded in the bundles and shipped in the artifact: the vendored
 * source's configuration with this project's identity, without gallery or telemetry settings,
 * without marketplace built-in extension declarations, and stamped with the build identity.
 */
export function buildProductConfiguration(identity: BuildIdentity): Record<string, unknown> {
	const product: Record<string, unknown> = { ...readUpstreamProduct(), ...productIdentity };
	for (const key of galleryAndTelemetryKeys) {
		delete product[key];
	}
	for (const key of marketplaceBuiltInExtensionKeys) {
		delete product[key];
	}
	// The bundles serve no browser client, so the product declares no web endpoint either.
	delete product['webEndpointUrlTemplate'];

	const configuration = { ...product, version: identity.version, commit: identity.commit, date: identity.date };
	assertNoGalleryOrTelemetry(configuration);
	assertNoMarketplaceBuiltInExtensions(configuration);
	return configuration;
}

export function assertNoGalleryOrTelemetry(product: Record<string, unknown>): void {
	const present = galleryAndTelemetryKeys.filter(key => key in product);
	if (present.length > 0) {
		throw new Error(`The product configuration carries gallery or telemetry settings: ${present.join(', ')}`);
	}
}

export function assertNoMarketplaceBuiltInExtensions(product: Record<string, unknown>): void {
	const present = marketplaceBuiltInExtensionKeys.filter(key => key in product);
	if (present.length > 0) {
		throw new Error(`The product configuration declares marketplace built-in extensions: ${present.join(', ')}`);
	}
}
