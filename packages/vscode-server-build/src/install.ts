import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { vscodeRoot } from './lib/paths.ts';

const NODE_MISMATCH_OVERRIDE = 'VSCODE_SERVER_BUILD_ALLOW_NODE_MISMATCH';
const INSTALL_ROOTS = ['', 'build', 'remote'];
const INSTALL_ATTEMPTS = 3;
const RETRY_DELAY_MS = 10_000;

interface Step {
	readonly name: string;
	/** How often the step runs before it fails. Network-bound steps retry. */
	readonly attempts?: number;
	readonly run: (env: NodeJS.ProcessEnv) => Promise<void>;
}

function parseVersion(version: string): [number, number, number] {
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
	if (!match) {
		throw new Error(`Cannot parse the Node.js version "${version}".`);
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** The rule the vendored source enforces: the same major version, and not older than `.nvmrc`. */
function satisfiesRequiredNodeVersion(current: string, required: string): boolean {
	const [currentMajor, currentMinor, currentPatch] = parseVersion(current);
	const [requiredMajor, requiredMinor, requiredPatch] = parseVersion(required);
	if (currentMajor !== requiredMajor) {
		return false;
	}
	return currentMinor > requiredMinor || (currentMinor === requiredMinor && currentPatch >= requiredPatch);
}

function readRequiredNodeVersion(): string {
	const nvmrcPath = path.join(vscodeRoot, '.nvmrc');
	const required = fs.readFileSync(nvmrcPath, 'utf8').trim();
	parseVersion(required);
	return required;
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
		child.on('error', reject);
		child.on('close', (code, signal) => {
			if (code === 0) {
				resolve();
			} else {
				reject(new Error(`\`${command} ${args.join(' ')}\` exited with ${code ?? `signal ${signal}`}`));
			}
		});
	});
}

function delay(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms));
}

async function runStep(step: Step, env: NodeJS.ProcessEnv): Promise<void> {
	const attempts = step.attempts ?? 1;
	for (let attempt = 1; ; attempt++) {
		try {
			await step.run(env);
			return;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (attempt === attempts) {
				throw new Error(`step "${step.name}" failed${attempts > 1 ? ` after ${attempts} attempts` : ''}: ${message}`);
			}
			console.error(`[install] step "${step.name}" attempt ${attempt}/${attempts} failed: ${message}`);
			console.error(`[install] retrying step "${step.name}" in ${RETRY_DELAY_MS / 1000}s`);
			await delay(RETRY_DELAY_MS);
		}
	}
}

async function main(): Promise<void> {
	console.log(`[install] node ${process.versions.node}`);
	console.log(`[install] vendored source ${vscodeRoot}`);

	const required = readRequiredNodeVersion();
	const env: NodeJS.ProcessEnv = { ...process.env };

	const steps: Step[] = [
		{
			name: 'node-version',
			run: async () => {
				if (satisfiesRequiredNodeVersion(process.versions.node, required)) {
					return;
				}
				if (!process.env[NODE_MISMATCH_OVERRIDE]) {
					throw new Error(`Node.js v${required} or newer with the same major version is required by ${path.join(vscodeRoot, '.nvmrc')}, but this process runs v${process.versions.node}. Set ${NODE_MISMATCH_OVERRIDE}=1 to install anyway.`);
				}
				console.warn(`[install] running v${process.versions.node} instead of the required v${required} because ${NODE_MISMATCH_OVERRIDE} is set`);
				env['VSCODE_SKIP_NODE_VERSION_CHECK'] = '1';
			}
		},
		{
			name: 'pnpm-install',
			attempts: INSTALL_ATTEMPTS,
			run: () => run('pnpm', ['install', '--frozen-lockfile'], vscodeRoot, env)
		},
		{
			name: 'verify-install',
			run: async () => {
				const missing = INSTALL_ROOTS
					.map(root => path.join(vscodeRoot, root, 'node_modules'))
					.filter(dir => !fs.existsSync(dir));
				if (missing.length > 0) {
					throw new Error(`the install did not create ${missing.join(', ')}`);
				}
			}
		}
	];

	for (const step of steps) {
		console.log(`[install] step "${step.name}"`);
		await runStep(step, env);
	}

	console.log(`[install] done with node ${process.versions.node}`);
}

main().catch(error => {
	console.error(`[install] ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
});
