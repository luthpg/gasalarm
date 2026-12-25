// Valid GAS V8 code — should produce zero diagnostics across Oxlint and Biome

export function fetchUsers() {
  const response = UrlFetchApp.fetch('https://example.com/api');
  return response.getContentText();
}

export function waitBriefly() {
  Utilities.sleep(1000);
}

export function readConfig() {
  return PropertiesService.getScriptProperties().getProperty('API_KEY');
}

export class Counter {
  private count = 0;

  increment() {
    this.count += 1;
    return this.count;
  }

  static create() {
    return new Counter();
  }
}

export function doGet() {
  return ContentService.createTextOutput('ok');
}

export function batchReadWrite(sheet: {
  getDataRange: () => { getValues: () => unknown[][]; setValues: (v: unknown[][]) => void };
}) {
  const range = sheet.getDataRange();
  const rows = range.getValues();
  const updated = rows.map((row) => row);
  range.setValues(updated);
}
