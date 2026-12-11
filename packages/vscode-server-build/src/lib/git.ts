import { execFileSync } from 'node:child_process';
import { vscodeRoot } from './paths.ts';

/** The modifications of tracked files in the vendored source, as `git status` reports them. */
export function readVendoredTreeStatus(): string[] {
	const output = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: vscodeRoot, encoding: 'utf8' });
	return output.split('\n').filter(line => line.trim().length > 0);
}

/** Fails when the build left modifications in the vendored source. */
export function assertVendoredTreeClean(): void {
	const changes = readVendoredTreeStatus();
	if (changes.length > 0) {
		throw new Error(`The vendored source at ${vscodeRoot} has modifications:\n  ${changes.join('\n  ')}`);
	}
}
