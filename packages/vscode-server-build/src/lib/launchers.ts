import * as fs from 'node:fs';
import * as path from 'node:path';
import { vscodeRoot } from './paths.ts';
import type { Target } from './target.ts';

export interface LauncherOptions {
	readonly applicationName: string;
	readonly serverApplicationName: string;
	readonly version: string;
	readonly commit: string;
}

export interface LauncherFile {
	readonly relativePath: string;
	readonly contents: string;
	readonly executable: boolean;
}

/**
 * The product runs on the Node.js of the system, so every launcher checks that it is Node.js 24
 * before it starts. `VSCODE_SERVER_NODE` selects another Node.js binary.
 */
const posixNodeGuard = `
NODE=\${VSCODE_SERVER_NODE:-node}
if ! command -v "$NODE" >/dev/null 2>&1; then
	echo "Node.js 24 is required to run this server, but $NODE was not found on the PATH." >&2
	exit 1
fi
NODE_VERSION=$("$NODE" --version 2>/dev/null)
case "$NODE_VERSION" in
	v24.*) ;;
	*)
		echo "Node.js 24 is required to run this server, but $NODE reports $NODE_VERSION." >&2
		exit 1
		;;
esac
`;

const darwinRealdir = `
realdir() {
	SOURCE=$1
	while [ -h "$SOURCE" ]; do
		DIR=$(dirname "$SOURCE")
		SOURCE=$(readlink "$SOURCE")
		[[ $SOURCE != /* ]] && SOURCE=$DIR/$SOURCE
	done
	echo "$( cd -P "$(dirname "$SOURCE")" >/dev/null 2>&1 && pwd )"
}
`;

function substitute(template: string, options: LauncherOptions): string {
	return template
		.replace(/@@APPNAME@@/g, () => options.applicationName)
		.replace(/@@VERSION@@/g, () => options.version)
		.replace(/@@COMMIT@@/g, () => options.commit);
}

function posixHeader(target: Target): string {
	const shell = target.platform === 'darwin' ? 'bash' : 'sh';
	return `#!/usr/bin/env ${shell}
#
# Copyright (c) Microsoft Corporation. All rights reserved.
#
`;
}

function posixPreamble(target: Target): string {
	return target.platform === 'darwin' ? darwinRealdir : '';
}

function serverRoot(target: Target): string {
	return target.platform === 'darwin'
		? 'ROOT="$(dirname "$(realdir "$0")")"'
		: 'ROOT="$(dirname "$(dirname "$(readlink -f "$0")")")"';
}

function nestedRoot(target: Target): string {
	return target.platform === 'darwin'
		? 'ROOT="$(dirname "$(dirname "$(realdir "$0")")")"'
		: 'ROOT="$(dirname "$(dirname "$(dirname "$(readlink -f "$0")")")")"';
}

function renderPosixLaunchers(target: Target, options: LauncherOptions): LauncherFile[] {
	const header = posixHeader(target);
	const preamble = posixPreamble(target);
	const server = `${header}${preamble}
${serverRoot(target)}
case "$1" in
	--inspect*) INSPECT="$1"; shift;;
esac
${posixNodeGuard}
exec "$NODE" \${INSPECT:-} "$ROOT/out/server-main.js" "$@"
`;
	const cli = substitute(`${header}${preamble}
${nestedRoot(target)}

APP_NAME="@@APPNAME@@"
VERSION="@@VERSION@@"
COMMIT="@@COMMIT@@"
EXEC_NAME="@@APPNAME@@"
CLI_SCRIPT="$ROOT/out/server-cli.js"
${posixNodeGuard}
exec "$NODE" "$CLI_SCRIPT" "$APP_NAME" "$VERSION" "$COMMIT" "$EXEC_NAME" "$@"
`, options);
	const browser = substitute(`${header}${preamble}
${nestedRoot(target)}

APP_NAME="@@APPNAME@@"
VERSION="@@VERSION@@"
COMMIT="@@COMMIT@@"
EXEC_NAME="@@APPNAME@@"
CLI_SCRIPT="$ROOT/out/server-cli.js"
${posixNodeGuard}
exec "$NODE" "$CLI_SCRIPT" "$APP_NAME" "$VERSION" "$COMMIT" "$EXEC_NAME" "--openExternal" "$@"
`, options);

	const files: LauncherFile[] = [
		{ relativePath: path.posix.join('bin', options.serverApplicationName), contents: server, executable: true },
		{ relativePath: path.posix.join('bin', 'remote-cli', options.applicationName), contents: cli, executable: true },
		{ relativePath: path.posix.join('bin', 'helpers', 'browser.sh'), contents: browser, executable: true },
	];
	if (target.platform === 'linux') {
		const checkRequirements = fs.readFileSync(path.join(vscodeRoot, 'resources', 'server', 'bin', 'helpers', 'check-requirements-linux.sh'), 'utf8');
		files.push({ relativePath: path.posix.join('bin', 'helpers', 'check-requirements.sh'), contents: checkRequirements, executable: true });
	}
	return files;
}

function toWindowsLineEndings(contents: string): string {
	return contents.replace(/\r?\n/g, '\r\n');
}

function renderWindowsCommand(root: string, mode: 'server' | 'cli' | 'browser'): string {
	return toWindowsLineEndings(`@echo off
setlocal
set "ROOT_DIR=%~dp0${root}"
set "NODE_BIN=node"
if defined VSCODE_SERVER_NODE set "NODE_BIN=%VSCODE_SERVER_NODE:"=%"
"%NODE_BIN%" --version >nul 2>&1
if errorlevel 1 (
	echo Node.js 24 is required to run this server, but %NODE_BIN% was not found on the PATH. 1>&2
	exit /b 1
)
"%NODE_BIN%" "%ROOT_DIR%\\bin\\helpers\\launcher.cjs" ${mode} %*
exit /b %errorlevel%
`);
}

function renderWindowsLauncherScript(options: LauncherOptions): string {
	return `'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');

const applicationName = ${JSON.stringify(options.applicationName)};
const version = ${JSON.stringify(options.version)};
const commit = ${JSON.stringify(options.commit)};

const mode = process.argv[2];
const args = process.argv.slice(3);
const node = process.execPath;

if (!/^24\\./.test(process.versions.node)) {
	console.error(\`Node.js 24 is required to run this server, but \${node} reports v\${process.versions.node}.\`);
	process.exit(1);
}

const root = path.resolve(__dirname, '..', '..');
let script;
let scriptArgs;
let nodeArgs = [];

if (mode === 'server') {
	script = path.join(root, 'out', 'server-main.js');
	if (args[0] && args[0].startsWith('--inspect')) {
		nodeArgs = [args[0]];
		scriptArgs = args.slice(1);
	} else {
		scriptArgs = args;
	}
} else if (mode === 'cli') {
	script = path.join(root, 'out', 'server-cli.js');
	scriptArgs = [applicationName, version, commit, \`\${applicationName}.cmd\`, ...args];
} else if (mode === 'browser') {
	script = path.join(root, 'out', 'server-cli.js');
	scriptArgs = [applicationName, version, commit, \`\${applicationName}.cmd\`, '--openExternal', ...args];
} else {
	console.error(\`Unknown launcher mode: \${mode ?? '(none)'}\`);
	process.exit(1);
}

const child = spawn(node, [...nodeArgs, script, ...scriptArgs], { stdio: 'inherit' });
child.on('error', error => {
	console.error(error.message);
	process.exit(1);
});
child.on('exit', (code, signal) => {
	if (signal) {
		process.exit(1);
	}
	process.exit(code ?? 1);
});
`;
}

function renderWindowsLaunchers(options: LauncherOptions): LauncherFile[] {
	return [
		{
			relativePath: path.posix.join('bin', `${options.serverApplicationName}.cmd`),
			contents: renderWindowsCommand('..', 'server'),
			executable: false,
		},
		{
			relativePath: path.posix.join('bin', 'remote-cli', `${options.applicationName}.cmd`),
			contents: renderWindowsCommand('..\\..', 'cli'),
			executable: false,
		},
		{
			relativePath: path.posix.join('bin', 'helpers', 'browser.cmd'),
			contents: renderWindowsCommand('..\\..', 'browser'),
			executable: false,
		},
		{
			relativePath: path.posix.join('bin', 'helpers', 'launcher.cjs'),
			contents: renderWindowsLauncherScript(options),
			executable: false,
		},
	];
}

export function renderLaunchers(target: Target, options: LauncherOptions): LauncherFile[] {
	return target.platform === 'win32' ? renderWindowsLaunchers(options) : renderPosixLaunchers(target, options);
}
