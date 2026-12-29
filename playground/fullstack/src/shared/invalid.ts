// Shared helper mistakenly using browser-only APIs; must be caught when src/shared/** is linted with server rules.
export function buildSharedUrl(base: string, path: string): string {
	return new URL(path, base).toString();
}
