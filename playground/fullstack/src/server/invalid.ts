// Invalid GAS V8 server code (should be caught by both Oxlint and Biome)
import fs from "node:fs";

export class ServerBad {
	#secret = 1;
	static version = "bad";

	read() {
		fetch("https://example.com");
		setTimeout(() => {}, 10);
		return [fs, this.#secret];
	}
}

export async function doGet() {
	return "bad";
}

export function slowLoop(sheet: {
	getRange: (r: number, c: number) => { getValue: () => unknown };
}) {
	for (let i = 1; i <= 5; i++) {
		sheet.getRange(i, 1).getValue();
	}
}
