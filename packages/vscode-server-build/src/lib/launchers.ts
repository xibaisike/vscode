export interface LauncherOptions {
	readonly applicationName: string;
	readonly version: string;
	readonly commit: string;
}

const header = `#!/usr/bin/env sh
#
# Copyright (c) Microsoft Corporation. All rights reserved.
#
`;

/**
 * The product runs on the Node.js of the system, so every launcher checks that it is Node.js 24
 * before it starts. `VSCODE_SERVER_NODE` selects another Node.js binary.
 */
const nodeGuard = `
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

function substitute(template: string, options: LauncherOptions): string {
	return template
		.replace(/@@APPNAME@@/g, () => options.applicationName)
		.replace(/@@VERSION@@/g, () => options.version)
		.replace(/@@COMMIT@@/g, () => options.commit);
}

/** The launcher that starts the server. */
export function renderServerLauncher(): string {
	return `${header}
case "$1" in
	--inspect*) INSPECT="$1"; shift;;
esac

ROOT="$(dirname "$(dirname "$(readlink -f "$0")")")"
${nodeGuard}
"$NODE" \${INSPECT:-} "$ROOT/out/server-main.js" "$@"
`;
}

/** The launcher of the command line interface that talks to a running server. */
export function renderCliLauncher(options: LauncherOptions): string {
	return substitute(`${header}
ROOT="$(dirname "$(dirname "$(dirname "$(readlink -f "$0")")")")"

APP_NAME="@@APPNAME@@"
VERSION="@@VERSION@@"
COMMIT="@@COMMIT@@"
EXEC_NAME="@@APPNAME@@"
CLI_SCRIPT="$ROOT/out/server-cli.js"
${nodeGuard}
"$NODE" "$CLI_SCRIPT" "$APP_NAME" "$VERSION" "$COMMIT" "$EXEC_NAME" "$@"
`, options);
}

/** The launcher that opens the workbench of a running server in a browser. */
export function renderBrowserLauncher(options: LauncherOptions): string {
	return substitute(`${header}
ROOT="$(dirname "$(dirname "$(dirname "$(readlink -f "$0")")")")"

APP_NAME="@@APPNAME@@"
VERSION="@@VERSION@@"
COMMIT="@@COMMIT@@"
EXEC_NAME="@@APPNAME@@"
CLI_SCRIPT="$ROOT/out/server-cli.js"
${nodeGuard}
"$NODE" "$CLI_SCRIPT" "$APP_NAME" "$VERSION" "$COMMIT" "$EXEC_NAME" "--openExternal" "$@"
`, options);
}
