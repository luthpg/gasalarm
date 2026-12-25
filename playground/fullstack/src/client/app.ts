// Frontend (browser) code: fetch, setTimeout, and private fields are completely valid here.
export class ClientApi {
	#token = "browser-token";

	async loadData() {
		const res = await fetch("/api/items", {
			headers: { Authorization: `Bearer ${this.#token}` },
		});
		return res.json();
	}

	scheduleRefresh(callback: () => void) {
		setTimeout(callback, 1000);
	}
}
