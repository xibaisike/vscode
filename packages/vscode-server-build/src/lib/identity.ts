import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { vscodeRoot } from './paths.ts';
import { importUpstream } from './upstream.ts';

export interface BuildIdentity {
	readonly version: string;
	readonly commit: string;
	readonly date: string;
}

/**
 * The commit of the vendored source. `BUILD_SOURCEVERSION` overrides it, like in the vendored
 * build. The vendored source's own reader reads `.git/HEAD` directly, which does not work for a
 * checkout whose `.git` is a file that points at the submodule's git directory.
 */
function readCommit(): string {
	const fromEnvironment = process.env['BUILD_SOURCEVERSION']?.trim();
	if (fromEnvironment && /^[0-9a-f]{40}$/i.test(fromEnvironment)) {
		return fromEnvironment;
	}
	const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: vscodeRoot, encoding: 'utf8' }).trim();
	if (!/^[0-9a-f]{40}$/i.test(commit)) {
		throw new Error(`Cannot determine the commit of ${vscodeRoot}.`);
	}
	return commit;
}

/** The version, commit and date of the checked-out vendored source. */
export async function readBuildIdentity(): Promise<BuildIdentity> {
	const { getGitCommitDate } = await importUpstream<{ getGitCommitDate(): string }>('lib/date.ts');

	const packageJson = JSON.parse(fs.readFileSync(path.join(vscodeRoot, 'package.json'), 'utf8')) as { version: string };
	const product = JSON.parse(fs.readFileSync(path.join(vscodeRoot, 'product.json'), 'utf8')) as { quality?: string };

	const quality = product.quality;
	const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;

	return { version, commit: readCommit(), date: getGitCommitDate() };
}
