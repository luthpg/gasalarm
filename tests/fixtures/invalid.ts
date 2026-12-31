// Invalid GAS V8 code — each section triggers a specific gasalarm rule

import fs from 'node:fs';
import path from 'path';
import 'node:sqlite';
import 'node:test';
export { readFileSync } from 'fs';
export * from 'path';

export function badGlobals() {
  fetch('https://example.com');
  setTimeout(() => {}, 100);
  const env = process.env.API_KEY;
  const buf = Buffer.from('hello');
  const buf2 = new Buffer('hello');
  const ws = new WebSocket('wss://example.com');
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const url = new URL('https://example.com');
  const params = new URLSearchParams('a=1');
  const fd = new FormData();
  const blob = new Blob(['x']);
  const decoded = atob('aGVsbG8=');
  const encoded = btoa('hello');
  const uuid = crypto.randomUUID();
  const now = performance.now();
  const href = window.location;
  const ua = navigator.userAgent;
  return [
    fs,
    path,
    env,
    buf,
    buf2,
    ws,
    enc,
    dec,
    url,
    params,
    fd,
    blob,
    decoded,
    encoded,
    uuid,
    now,
    href,
    ua,
    import('fs'),
  ];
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

export const doPost = async function () {
  return 'bad';
};

export const onEdit = async () => {
  return 'bad';
};

export function badLoop(sheet: {
  getRange: (
    r: number,
    c: number,
  ) => { getValue: () => unknown; setValue: (v: unknown) => void };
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
  items.flatMap((item) => [sheet.getRange(item, 1).getValue()]);
  items.some((item) => Boolean(sheet.getRange(item, 1).getValue()));
  items.every((item) => Boolean(sheet.getRange(item, 1).getValue()));
  items.find((item) => Boolean(sheet.getRange(item, 1).getValue()));
  items.findIndex((item) => Boolean(sheet.getRange(item, 1).getValue()));
  items.reduceRight((acc, item) => {
    sheet.appendRow([acc, item]);
    return acc;
  }, 0);
}

const topLevelProps = PropertiesService.getScriptProperties().getProperty('KEY');

export function badDomGlobals() {
  const el = document.body;
  const ls = localStorage.getItem('k');
  const w = new Worker('w.js');
  return [topLevelProps, el, ls, w];
}

export class BadSyntaxClass {
  static #privateStatic = 1;
  static {
    void BadSyntaxClass.#privateStatic;
  }
  accessor count = 0;
}

export function badDynamicSyntax() {
  const mod = import('./local-module.js');
  const meta = import.meta.url;
  const re = /[a-z]/v;
  return [mod, meta, re];
}

export function onOpen() {
  SpreadsheetApp.openById('sheet-id');
  UrlFetchApp.fetch('https://example.com');
  MailApp.getRemainingDailyQuota();
  ScriptApp.getOAuthToken();
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutput('<b>x</b>'));
  SpreadsheetApp.getActiveSpreadsheet().addEditor('user@example.com');
}

export function badModernWebGlobals(input: Record<string, unknown>) {
  const cloned = structuredClone(input);
  const sig = AbortSignal.timeout(5000);
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const req = new Request('https://example.com', { headers });
  const res = new Response('ok');
  const jsonRes = Response.json({ ok: true });
  return [cloned, sig, headers, req, res, jsonRes];
}

export function badLock() {
  LockService.getScriptLock().waitLock(10000);
}
