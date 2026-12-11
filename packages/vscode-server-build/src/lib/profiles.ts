export type Profile = 'development' | 'production';

export interface ProfileOptions {
	readonly minify: boolean;
	readonly nls: boolean;
	/** The folder of the bundles, inside the build root. */
	readonly outDir: string;
}

export const profiles: Record<Profile, ProfileOptions> = {
	development: { minify: false, nls: false, outDir: 'out-vscode-server-web' },
	production: { minify: true, nls: true, outDir: 'out-vscode-server-web-min' },
};

export function parseProfile(argv: readonly string[] = process.argv): Profile {
	const index = argv.indexOf('--profile');
	const value = index === -1 ? 'development' : argv[index + 1];
	if (value !== 'development' && value !== 'production') {
		throw new Error(`Unknown profile "${value}". Use --profile development or --profile production.`);
	}
	return value;
}
