export type TargetPlatform = 'darwin' | 'linux' | 'win32';
export type TargetArch = 'arm64' | 'x64';

export interface Target {
	readonly platform: TargetPlatform;
	readonly arch: TargetArch;
}

/**
 * The server targets the build packages. Packaging runs on the target itself because the vendored
 * install builds native modules and native built-in extensions for the host.
 */
export const supportedTargets: readonly Target[] = [
	{ platform: 'linux', arch: 'x64' },
	{ platform: 'darwin', arch: 'x64' },
	{ platform: 'darwin', arch: 'arm64' },
	{ platform: 'win32', arch: 'x64' },
];

export function formatTarget(target: Target): string {
	return `${target.platform}-${target.arch}`;
}

export function parseTarget(platform: string = process.platform, arch: string = process.arch): Target {
	const target = supportedTargets.find(candidate => candidate.platform === platform && candidate.arch === arch);
	if (!target) {
		throw new Error(`Unsupported target ${platform}-${arch}: supported targets are ${supportedTargets.map(formatTarget).join(', ')}.`);
	}
	return target;
}

/** Fails when a target differs from the host the vendored dependencies were installed and built on. */
export function assertTargetMatchesHost(target: Target): void {
	const host = { platform: process.platform, arch: process.arch };
	if (target.platform !== host.platform || target.arch !== host.arch) {
		throw new Error(`Cannot package ${formatTarget(target)} on ${host.platform}-${host.arch}: package on the target platform and architecture.`);
	}
}
