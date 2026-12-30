// Valid GAS V8 code — should produce zero diagnostics across Oxlint, ESLint, and Biome

import type { Stats } from 'node:fs';
import { type PathLike } from 'node:fs';
import sqlite from 'sqlite';
import testPkg from 'test';

export type { Stats, PathLike };
export type * from 'node:path';

export function useAllowedPackages() {
  return [sqlite, testPkg];
}

export function checkGlobalSafely() {
  if (typeof fetch !== 'undefined') {
    return 'has fetch';
  }
  if (typeof globalThis.fetch !== 'undefined') {
    return 'has globalThis.fetch';
  }
  return 'gas';
}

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

export function onOpen() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.toast('Ready');
  SpreadsheetApp.getUi().createMenu('Tools').addItem('Run', 'runJob').addToUi();
  PropertiesService.getScriptProperties().getProperty('MODE');
  CacheService.getDocumentCache().get('CACHE_KEY');
  const lock = LockService.getScriptLock();
  if (lock.tryLock(1000)) {
    try {
      void lock;
    } finally {
      lock.releaseLock();
    }
  }
  const sheet = ss.getActiveSheet();
  sheet.protect().addEditor('editor@example.com');
  ScriptApp.getScriptId();
  ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.LIMITED);
  Maps.newGeocoder();
  Session.getTemporaryActiveUserKey();
  Session.getActiveUserLocale();
  Session.getScriptTimeZone();
}

export function onInstall() {
  UrlFetchApp.fetch('https://example.com/install');
  DriveApp.getRootFolder();
}

export function onFormSubmit() {
  MailApp.sendEmail('a@example.com', 'Subject', 'Body');
}

export async function internalAsyncHelper() {
  const value = await Promise.resolve(1);
  return value;
}

export function validRegexes() {
  const r1 = /[a-z]/u;
  const r2 = new RegExp('[a-z]', 'u');
  return [r1, r2];
}

export type ValidFetchAliases = {
  headers: Headers;
  request: Request;
  response: Response;
  signal: AbortSignal;
  headerCtor: typeof Headers;
  requestCtor: typeof Request;
  responseCtor: typeof Response;
  signalType: typeof AbortSignal;
  cloneFn: typeof structuredClone;
};

export function validModernTypeAnnotations(
  h: Headers,
  req: Request,
  res: Response,
  sig: AbortSignal,
) {
  if (typeof structuredClone !== 'undefined') {
    return [h, req, res, sig];
  }
  return [h, req, res, sig];
}

// Empirically verified available in GAS V8 (Issue #13, 2026-12-30)
export function validGasV8Builtins(bytes: Uint8Array, items: Array<{ kind: string }>) {
  const isWasm = WebAssembly.validate(bytes);
  const groupedObj = Object.groupBy(items, (item) => item.kind);
  const groupedMap = Map.groupBy(items, (item) => item.kind);
  const deferred = Promise.withResolvers<string>();
  deferred.resolve('ok');
  return { isWasm, groupedObj, groupedMap, promise: deferred.promise };
}

// General exported async server functions are callable via google.script.run
// (the resolved value is passed to withSuccessHandler) — intentionally allowed by no-async-trigger
export async function serverRpcHandler(id: string) {
  const value = await Promise.resolve({ id, status: 'ok' });
  return value;
}
