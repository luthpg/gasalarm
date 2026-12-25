// Invalid GAS V8 code — each section triggers a specific gasalarm rule

import fs from 'node:fs';
import path from 'path';

export function badGlobals() {
  fetch('https://example.com');
  setTimeout(() => {}, 100);
  const env = process.env.API_KEY;
  const buf = Buffer.from('hello');
  const ws = new WebSocket('wss://example.com');
  return [fs, path, env, buf, ws];
}

export class BadClass {
  #secret = 42;
  static version = '1.0.0';

  getSecret() {
    return this.#secret;
  }
}

export async function doGet() {
  return 'bad';
}

export function badLoop(sheet: {
  getRange: (r: number, c: number) => { getValue: () => unknown; setValue: (v: unknown) => void };
  appendRow: (row: unknown[]) => void;
}) {
  for (let i = 1; i <= 10; i++) {
    const val = sheet.getRange(i, 1).getValue();
    sheet.getRange(i, 2).setValue(val);
  }
  const items = [1, 2, 3];
  items.forEach((item) => {
    sheet.appendRow([item]);
  });
}
