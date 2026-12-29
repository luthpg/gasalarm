// GAS-safe shared helper imported by both src/server and src/client.
export function formatQueryPairs(entries: Array<[string, string]>): string {
	return entries
		.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
		.join("&");
}
