import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The build package: `packages/vscode-server-build`. */
export const packageRoot = path.resolve(here, '..', '..');

/** The repository that owns this build. */
export const repoRoot = path.resolve(packageRoot, '..', '..');

/** The vendored VS Code source. */
export const vscodeRoot = path.join(repoRoot, 'deps', 'vscode');

/** Every build output of this package. */
export const buildRoot = path.join(packageRoot, '.build');

export const sourceDir = path.join(vscodeRoot, 'src');
export const extensionsBuildDir = path.join(vscodeRoot, '.build', 'extensions');
export const remoteDir = path.join(vscodeRoot, 'remote');
export const upstreamBuildDir = path.join(vscodeRoot, 'build');
