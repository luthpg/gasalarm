// Valid GAS V8 server code
export function doGet() {
	const response = UrlFetchApp.fetch("https://example.com/api");
	Utilities.sleep(100);
	return ContentService.createTextOutput(response.getContentText());
}
