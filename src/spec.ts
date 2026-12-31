function buildMap<T, V>(
  items: readonly T[],
  toEntry: (item: T) => readonly [string, V],
): Map<string, V> {
  return new Map<string, V>(items.map(toEntry));
}

function buildNames<T>(
  items: readonly T[],
  toName: (item: T) => string,
): readonly string[] {
  return items.map(toName);
}

export type UnsupportedGlobalUsage = 'call' | 'constructor' | 'member';

export interface UnsupportedGlobalSpec {
  readonly name: string;
  readonly alternative: string;
  readonly usage: readonly UnsupportedGlobalUsage[];
  readonly scopeSensitive?: boolean;
}

export const UNSUPPORTED_GLOBALS: readonly UnsupportedGlobalSpec[] = [
  {
    name: 'fetch',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
    usage: ['call'],
  },
  {
    name: 'setTimeout',
    alternative:
      'GAS V8 has no macrotask event loop. Use Utilities.sleep(ms) or ScriptApp.newTrigger() instead.',
    usage: ['call'],
  },
  {
    name: 'setInterval',
    alternative:
      'GAS V8 has no macrotask event loop. Use time-driven triggers via ScriptApp.newTrigger() instead.',
    usage: ['call'],
  },
  {
    name: 'clearTimeout',
    alternative:
      'GAS V8 has no timer APIs. Remove clearTimeout() or manage time-driven triggers via ScriptApp.deleteTrigger().',
    usage: ['call'],
  },
  {
    name: 'clearInterval',
    alternative:
      'GAS V8 has no timer APIs. Remove clearInterval() or manage time-driven triggers via ScriptApp.deleteTrigger().',
    usage: ['call'],
  },
  {
    name: 'setImmediate',
    alternative:
      'GAS V8 executes synchronously and has no setImmediate(). Invoke the callback directly instead.',
    usage: ['call'],
  },
  {
    name: 'clearImmediate',
    alternative:
      'GAS V8 has no Node.js timer APIs. Remove clearImmediate() and execute logic synchronously.',
    usage: ['call'],
  },
  {
    name: 'XMLHttpRequest',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
    usage: ['constructor'],
  },
  {
    name: 'WebSocket',
    alternative:
      'GAS V8 does not support persistent sockets. Use UrlFetchApp or webhooks instead.',
    usage: ['constructor'],
  },
  {
    name: 'EventSource',
    alternative:
      'GAS V8 does not support Server-Sent Events. Use UrlFetchApp.fetch() polling or Web App webhooks (doPost) instead.',
    usage: ['constructor'],
  },
  {
    name: 'AbortController',
    alternative:
      'UrlFetchApp.fetch() is synchronous and does not support AbortController.',
    usage: ['constructor'],
  },
  {
    name: 'AbortSignal',
    alternative:
      'UrlFetchApp.fetch() is synchronous and does not support AbortSignal (e.g. AbortSignal.timeout()).',
    usage: ['member'],
  },
  {
    name: 'Headers',
    alternative:
      'Use a plain object in the headers option of UrlFetchApp.fetch(url, { headers }) instead.',
    usage: ['constructor'],
  },
  {
    name: 'Request',
    alternative:
      'Use UrlFetchApp.fetch(url, params) with an options object instead of Fetch API Request.',
    usage: ['constructor'],
  },
  {
    name: 'Response',
    alternative:
      'Use UrlFetchApp.fetch() (HTTPResponse) or ContentService.createTextOutput() instead of Fetch API Response.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'queueMicrotask',
    alternative:
      'GAS V8 executes synchronously without a microtask event loop. Invoke the callback directly instead of queueMicrotask().',
    usage: ['call'],
  },
  {
    name: 'structuredClone',
    alternative:
      'GAS V8 does not provide structuredClone(). Use JSON.parse(JSON.stringify(value)) for plain JSON data or a custom deep-copy helper instead.',
    usage: ['call'],
  },
  {
    name: 'process',
    alternative:
      'Node.js process global is unavailable in GAS V8. Use PropertiesService.getScriptProperties() for configuration.',
    usage: ['member'],
  },
  {
    name: 'Buffer',
    alternative:
      'Node.js Buffer is unavailable in GAS V8. Use Utilities.newBlob() or byte arrays instead.',
    usage: ['member', 'constructor'],
  },
  {
    name: 'ReadableStream',
    alternative:
      'GAS V8 does not provide the Web Streams API. Use Utilities.newBlob() or byte arrays instead.',
    usage: ['constructor'],
  },
  {
    name: 'WritableStream',
    alternative:
      'GAS V8 does not provide the Web Streams API. Use Utilities.newBlob() or DriveApp.createFile() instead.',
    usage: ['constructor'],
  },
  {
    name: 'TextEncoder',
    alternative: 'Use Utilities.newBlob(text).getBytes() instead.',
    usage: ['constructor'],
  },
  {
    name: 'TextDecoder',
    alternative: 'Use Utilities.newBlob(bytes).getDataAsString() instead.',
    usage: ['constructor'],
  },
  {
    name: 'FormData',
    alternative:
      'Use a plain object payload with UrlFetchApp.fetch(url, { payload }) instead.',
    usage: ['constructor'],
  },
  {
    name: 'File',
    alternative: 'Use Utilities.newBlob() or DriveApp instead.',
    usage: ['constructor'],
  },
  {
    name: 'Blob',
    alternative: 'Use Utilities.newBlob() instead.',
    usage: ['constructor'],
  },
  {
    name: 'URL',
    alternative:
      'GAS V8 does not provide the WHATWG URL global. Parse URLs manually or with a small helper instead.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'URLSearchParams',
    alternative:
      'GAS V8 does not provide URLSearchParams. Encode query strings manually instead.',
    usage: ['constructor'],
  },
  {
    name: 'DOMException',
    alternative: 'Use standard Error instead.',
    usage: ['constructor'],
  },
  {
    name: 'atob',
    alternative:
      'Use Utilities.base64Decode() and Utilities.newBlob().getDataAsString() instead.',
    usage: ['call'],
  },
  {
    name: 'btoa',
    alternative: 'Use Utilities.base64Encode() instead.',
    usage: ['call'],
  },
  {
    name: 'crypto',
    alternative:
      'Use Utilities.computeDigest(), Utilities.computeHmacSha256Signature(), or Utilities.getUuid() instead.',
    usage: ['member'],
  },
  {
    name: 'SubtleCrypto',
    alternative:
      'Use Utilities.computeDigest() or Utilities.computeHmacSha256Signature() instead.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'window',
    alternative: 'GAS V8 server runtime has no browser window object.',
    usage: ['member'],
  },
  {
    name: 'navigator',
    alternative: 'GAS V8 server runtime has no browser navigator object.',
    usage: ['member'],
  },
  {
    name: 'performance',
    alternative: 'Use Date.now() instead.',
    usage: ['member'],
  },
  {
    name: 'document',
    alternative:
      'GAS V8 server runtime has no browser DOM document object. Use HtmlService for client UI.',
    usage: ['member'],
  },
  {
    name: 'localStorage',
    alternative:
      'Use PropertiesService.getUserProperties() or CacheService instead.',
    usage: ['member'],
  },
  {
    name: 'sessionStorage',
    alternative:
      'Use CacheService.getUserCache() or PropertiesService instead.',
    usage: ['member'],
  },
  {
    name: 'indexedDB',
    alternative:
      'GAS V8 server runtime has no IndexedDB. Use PropertiesService or SpreadsheetApp instead.',
    usage: ['member'],
  },
  {
    name: 'HTMLElement',
    alternative:
      'GAS V8 server runtime has no browser DOM elements. Use HtmlService for client UI.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'Worker',
    alternative:
      'GAS V8 is single-threaded and has no Web Workers. Run work synchronously or split jobs across time-driven triggers.',
    usage: ['constructor'],
  },
  {
    name: 'BroadcastChannel',
    alternative:
      'GAS V8 has no BroadcastChannel API. Share state via CacheService or PropertiesService instead.',
    usage: ['constructor'],
  },
  {
    name: 'MessageChannel',
    alternative:
      'GAS V8 has no MessageChannel API. Pass values directly or via CacheService / PropertiesService instead.',
    usage: ['constructor'],
  },
  {
    name: 'location',
    alternative:
      'GAS V8 server runtime has no browser location object. Use ScriptApp.getService().getUrl() for web app URLs.',
    usage: ['member'],
    scopeSensitive: true,
  },
  {
    name: 'history',
    alternative:
      'GAS V8 server runtime has no browser history API. Manage navigation on the client in HtmlService.',
    usage: ['member'],
    scopeSensitive: true,
  },
] as const;

export const UNSUPPORTED_GLOBAL_MAP = /* @__PURE__ */ buildMap(
  UNSUPPORTED_GLOBALS,
  (item) => [item.name, item],
);

export const NODE_BUILTINS: readonly string[] = [
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'stream',
  'string_decoder',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
] as const;

export const NODE_BUILTIN_SET = /* @__PURE__ */ new Set<string>(NODE_BUILTINS);

export const GAS_TRIGGER_NAMES: readonly string[] = [
  'doGet',
  'doPost',
  'onOpen',
  'onEdit',
  'onInstall',
  'onSelectionChange',
  'onFormSubmit',
] as const;

export const GAS_TRIGGER_SET = /* @__PURE__ */ new Set<string>(
  GAS_TRIGGER_NAMES,
);

export interface LoopSensitiveApiSpec {
  readonly method: string;
  readonly suggestion: string;
}

export const LOOP_SENSITIVE_APIS: readonly LoopSensitiveApiSpec[] = [
  {
    method: 'getValue',
    suggestion:
      'For same-sheet ranges, batch reads with range.getValues() outside the loop (for cross-sheet scans, consider getSheetById() caching or Sheets API batchGet).',
  },
  {
    method: 'setValue',
    suggestion:
      'For same-sheet ranges, batch writes with range.setValues() outside the loop (for cross-sheet updates, consider Sheets API batchUpdate or clearContent() when clearing a cell).',
  },
  {
    method: 'getFormula',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFormulas() outside the loop (for cross-sheet scans, consider Sheets API batchGet).',
  },
  {
    method: 'setFormula',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFormulas() outside the loop (for cross-sheet updates, consider Sheets API batchUpdate).',
  },
  {
    method: 'getBackground',
    suggestion:
      'For same-sheet ranges, batch reads with range.getBackgrounds() outside the loop.',
  },
  {
    method: 'setBackground',
    suggestion:
      'For same-sheet ranges, batch writes with range.setBackgrounds() outside the loop.',
  },
  {
    method: 'getFontColor',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontColors() outside the loop.',
  },
  {
    method: 'setFontColor',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontColors() outside the loop.',
  },
  {
    method: 'getNumberFormat',
    suggestion:
      'For same-sheet ranges, batch reads with range.getNumberFormats() outside the loop.',
  },
  {
    method: 'setNumberFormat',
    suggestion:
      'For same-sheet ranges, batch writes with range.setNumberFormats() outside the loop.',
  },
  {
    method: 'appendRow',
    suggestion:
      'Collect rows in an array and write once with sheet.getRange(...).setValues(rows).',
  },
  {
    method: 'getDisplayValue',
    suggestion:
      'For same-sheet ranges, batch reads with range.getDisplayValues() outside the loop (for cross-sheet scans, consider getSheetById() caching or Sheets API batchGet).',
  },
  {
    method: 'getFormulaR1C1',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFormulasR1C1() outside the loop.',
  },
  {
    method: 'setFormulaR1C1',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFormulasR1C1() outside the loop.',
  },
  {
    method: 'getNote',
    suggestion:
      'For same-sheet ranges, batch reads with range.getNotes() outside the loop.',
  },
  {
    method: 'setNote',
    suggestion:
      'For same-sheet ranges, batch writes with range.setNotes() outside the loop.',
  },
  {
    method: 'getDataValidation',
    suggestion:
      'For same-sheet ranges, batch reads with range.getDataValidations() outside the loop.',
  },
  {
    method: 'setDataValidation',
    suggestion:
      'For same-sheet ranges, batch writes with range.setDataValidations() outside the loop.',
  },
  {
    method: 'getFontWeight',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontWeights() outside the loop.',
  },
  {
    method: 'setFontWeight',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontWeights() outside the loop.',
  },
  {
    method: 'getFontStyle',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontStyles() outside the loop.',
  },
  {
    method: 'setFontStyle',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontStyles() outside the loop.',
  },
  {
    method: 'getFontSize',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontSizes() outside the loop.',
  },
  {
    method: 'setFontSize',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontSizes() outside the loop.',
  },
  {
    method: 'getFontFamily',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontFamilies() outside the loop.',
  },
  {
    method: 'setFontFamily',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontFamilies() outside the loop.',
  },
  {
    method: 'getFontLine',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontLines() outside the loop.',
  },
  {
    method: 'setFontLine',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontLines() outside the loop.',
  },
  {
    method: 'getRichTextValue',
    suggestion:
      'For same-sheet ranges, batch reads with range.getRichTextValues() outside the loop.',
  },
  {
    method: 'setRichTextValue',
    suggestion:
      'For same-sheet ranges, batch writes with range.setRichTextValues() outside the loop.',
  },
  {
    method: 'getTextStyle',
    suggestion:
      'For same-sheet ranges, batch reads with range.getTextStyles() outside the loop.',
  },
  {
    method: 'setTextStyle',
    suggestion:
      'For same-sheet ranges, batch writes with range.setTextStyles() outside the loop.',
  },
  {
    method: 'getHorizontalAlignment',
    suggestion:
      'For same-sheet ranges, batch reads with range.getHorizontalAlignments() outside the loop.',
  },
  {
    method: 'setHorizontalAlignment',
    suggestion:
      'For same-sheet ranges, batch writes with range.setHorizontalAlignments() outside the loop.',
  },
  {
    method: 'getVerticalAlignment',
    suggestion:
      'For same-sheet ranges, batch reads with range.getVerticalAlignments() outside the loop.',
  },
  {
    method: 'setVerticalAlignment',
    suggestion:
      'For same-sheet ranges, batch writes with range.setVerticalAlignments() outside the loop.',
  },
  {
    method: 'getWrapStrategy',
    suggestion:
      'For same-sheet ranges, batch reads with range.getWrapStrategies() outside the loop.',
  },
  {
    method: 'setWrapStrategy',
    suggestion:
      'For same-sheet ranges, batch writes with range.setWrapStrategies() outside the loop.',
  },
  {
    method: 'getBackgroundObject',
    suggestion:
      'For same-sheet ranges, batch reads with range.getBackgroundObjects() outside the loop.',
  },
  {
    method: 'setBackgroundObject',
    suggestion:
      'For same-sheet ranges, batch writes with range.setBackgroundObjects() outside the loop.',
  },
  {
    method: 'getFontColorObject',
    suggestion:
      'For same-sheet ranges, batch reads with range.getFontColorObjects() outside the loop.',
  },
  {
    method: 'setFontColorObject',
    suggestion:
      'For same-sheet ranges, batch writes with range.setFontColorObjects() outside the loop.',
  },
] as const;

export const LOOP_SENSITIVE_API_MAP = /* @__PURE__ */ buildMap(
  LOOP_SENSITIVE_APIS,
  (item) => [item.method, item],
);

const CROSS_SHEET_VALUE_READ_METHODS = /* @__PURE__ */ new Set<string>([
  'getValue',
  'getDisplayValue',
  'getFormula',
  'getFormulaR1C1',
]);

export function getCrossSheetLoopSuggestion(method: string): string {
  if (method === 'setValue') {
    return "This call iterates across sheets from 'getSheets()', where range.setValues() cannot batch across separate sheets. Consider caching sheet lookup via getSheetById(), using Sheets API batchUpdate, or clearContent() when clearing a cell.";
  }
  if (CROSS_SHEET_VALUE_READ_METHODS.has(method)) {
    return "This call iterates across sheets from 'getSheets()', where range batch getters cannot span separate sheets. Consider caching sheet IDs with getSheetById() or using Sheets API values.batchGet.";
  }
  if (method.startsWith('get')) {
    return "This call iterates across sheets from 'getSheets()', where range batch getters cannot span separate sheets. Consider caching sheet IDs with getSheetById() to avoid scanning every sheet.";
  }
  return "This call iterates across sheets from 'getSheets()', where range batch writers cannot span separate sheets. Consider caching sheet IDs with getSheetById() or using Sheets API batchUpdate.";
}

export const ARRAY_ITERATION_METHODS: readonly string[] = [
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'filter',
  'flatMap',
  'some',
  'every',
  'find',
  'findIndex',
] as const;

export const ARRAY_ITERATION_METHOD_SET = /* @__PURE__ */ new Set<string>(
  ARRAY_ITERATION_METHODS,
);

export const TOP_LEVEL_SENSITIVE_SERVICES: readonly string[] = [
  'SpreadsheetApp',
  'DriveApp',
  'DocumentApp',
  'SlidesApp',
  'FormApp',
  'GmailApp',
  'MailApp',
  'CalendarApp',
  'UrlFetchApp',
  'PropertiesService',
  'CacheService',
  'LockService',
  'ScriptApp',
  'Jdbc',
  'Session',
  'ContactsApp',
  'GroupsApp',
  'DataStudioApp',
  'Maps',
  'LanguageApp',
] as const;

export const TOP_LEVEL_SENSITIVE_SERVICE_SET = /* @__PURE__ */ new Set<string>(
  TOP_LEVEL_SENSITIVE_SERVICES,
);

export const SIMPLE_TRIGGER_NAMES: readonly string[] = [
  'onOpen',
  'onEdit',
  'onSelectionChange',
] as const;

export const SIMPLE_TRIGGER_SET = /* @__PURE__ */ new Set<string>(
  SIMPLE_TRIGGER_NAMES,
);

export const SIMPLE_TRIGGER_RESTRICTED_SERVICES: readonly string[] = [
  'UrlFetchApp',
  'DriveApp',
  'GmailApp',
  'MailApp',
  'CalendarApp',
  'ContactsApp',
  'GroupsApp',
  'Jdbc',
  'DataStudioApp',
  // Major Advanced Google Services (OAuth required)
  'Drive',
  'Sheets',
  'Gmail',
  'Calendar',
  'AdminDirectory',
  'AdminReports',
  'BigQuery',
  'Chat',
  'Classroom',
  'Docs',
  'Forms',
  'People',
  'Slides',
  'Tasks',
  'YouTube',
] as const;

export const SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET =
  /* @__PURE__ */ new Set<string>(SIMPLE_TRIGGER_RESTRICTED_SERVICES);

export interface SimpleTriggerRestrictedMethodSpec {
  readonly service: string;
  readonly method: string;
  readonly reason: string;
}

export const SIMPLE_TRIGGER_RESTRICTED_METHODS: readonly SimpleTriggerRestrictedMethodSpec[] =
  [
    {
      service: 'SpreadsheetApp',
      method: 'open',
      reason:
        'Opening spreadsheets by file reference requires full authorization.',
    },
    {
      service: 'SpreadsheetApp',
      method: 'openById',
      reason:
        'SpreadsheetApp.openById() is rejected in AuthMode.LIMITED even for the container-bound spreadsheet itself.',
    },
    {
      service: 'SpreadsheetApp',
      method: 'openByUrl',
      reason:
        'SpreadsheetApp.openByUrl() is rejected in AuthMode.LIMITED even for the container-bound spreadsheet itself.',
    },
    {
      service: 'SpreadsheetApp',
      method: 'create',
      reason: 'Creating new spreadsheets requires full authorization.',
    },
    {
      service: 'DocumentApp',
      method: 'openById',
      reason: 'DocumentApp.openById() requires full authorization.',
    },
    {
      service: 'DocumentApp',
      method: 'openByUrl',
      reason: 'DocumentApp.openByUrl() requires full authorization.',
    },
    {
      service: 'DocumentApp',
      method: 'create',
      reason: 'Creating new documents requires full authorization.',
    },
    {
      service: 'SlidesApp',
      method: 'openById',
      reason: 'SlidesApp.openById() requires full authorization.',
    },
    {
      service: 'SlidesApp',
      method: 'openByUrl',
      reason: 'SlidesApp.openByUrl() requires full authorization.',
    },
    {
      service: 'SlidesApp',
      method: 'create',
      reason: 'Creating new presentations requires full authorization.',
    },
    {
      service: 'FormApp',
      method: 'openById',
      reason: 'FormApp.openById() requires full authorization.',
    },
    {
      service: 'FormApp',
      method: 'openByUrl',
      reason: 'FormApp.openByUrl() requires full authorization.',
    },
    {
      service: 'FormApp',
      method: 'create',
      reason: 'Creating new forms requires full authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'newTrigger',
      reason: 'Managing triggers requires full scriptapp authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'deleteTrigger',
      reason: 'Managing triggers requires full scriptapp authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'getProjectTriggers',
      reason: 'Reading project triggers requires full scriptapp authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'getUserTriggers',
      reason: 'Reading user triggers requires full scriptapp authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'getOAuthToken',
      reason:
        'ScriptApp.getOAuthToken() silently returns an empty string in AuthMode.LIMITED even after manual authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'invalidateAuth',
      reason: 'Invalidating authorization requires full authorization.',
    },
    {
      service: 'ScriptApp',
      method: 'requireScopes',
      reason: 'Requiring OAuth scopes is unavailable in AuthMode.LIMITED.',
    },
    {
      service: 'ScriptApp',
      method: 'requireAllScopes',
      reason: 'Requiring OAuth scopes is unavailable in AuthMode.LIMITED.',
    },
  ] as const;

export const SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP = /* @__PURE__ */ buildMap(
  SIMPLE_TRIGGER_RESTRICTED_METHODS,
  (item) => [`${item.service}.${item.method}`, item],
);

export const SIMPLE_TRIGGER_RESTRICTED_UI_METHODS: readonly string[] = [
  'showSidebar',
  'showModalDialog',
  'showModelessDialog',
] as const;

export const SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET =
  /* @__PURE__ */ new Set<string>(SIMPLE_TRIGGER_RESTRICTED_UI_METHODS);

export const SIMPLE_TRIGGER_SHARING_METHODS: readonly string[] = [
  'addEditor',
  'addEditors',
  'removeEditor',
  'removeEditors',
  'addViewer',
  'addViewers',
  'removeViewer',
  'removeViewers',
  'addCommenter',
  'addCommenters',
  'removeCommenter',
  'removeCommenters',
  'setSharing',
  'setShareableByEditors',
  'setAnonymousAccess',
  'resetAnonymousAccess',
] as const;

export const SIMPLE_TRIGGER_SHARING_METHOD_SET =
  /* @__PURE__ */ new Set<string>(SIMPLE_TRIGGER_SHARING_METHODS);

export const PROTECTION_COLLIDING_SHARING_METHODS: readonly string[] = [
  'addEditor',
  'addEditors',
  'removeEditor',
  'removeEditors',
] as const;

export const PROTECTION_COLLIDING_SHARING_METHOD_SET =
  /* @__PURE__ */ new Set<string>(PROTECTION_COLLIDING_SHARING_METHODS);

/**
 * Methods on GAS Protection (fluent builders returning Protection) and standard
 * Array methods on Protection[] that preserve a Protection receiver type.
 * Calls to methods outside this set (e.g. getRange(), getSheet(), getParent())
 * switch the receiver type away from Protection.
 */
export const PROTECTION_CHAINABLE_METHODS: readonly string[] = [
  'addEditor',
  'addEditors',
  'removeEditor',
  'removeEditors',
  'setDescription',
  'setDomainEdit',
  'setNamedRange',
  'setRange',
  'setRangeName',
  'setUnprotectedRanges',
  'setWarningOnly',
  'at',
  'find',
  'pop',
  'shift',
  'filter',
  'slice',
  'concat',
  'reverse',
  'sort',
] as const;

export const PROTECTION_CHAINABLE_METHOD_SET = /* @__PURE__ */ new Set<string>(
  PROTECTION_CHAINABLE_METHODS,
);

export const SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHODS: readonly string[] = [
  'getActiveUser',
  'getEffectiveUser',
] as const;

export const SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET =
  /* @__PURE__ */ new Set<string>(SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHODS);

export interface ContainerBoundApiSpec {
  readonly service: string;
  readonly method: string;
  readonly alternative: string;
}

export const CONTAINER_BOUND_APIS: readonly ContainerBoundApiSpec[] = [
  {
    service: 'SpreadsheetApp',
    method: 'getActiveSpreadsheet',
    alternative:
      'Use SpreadsheetApp.openById(id) or SpreadsheetApp.openByUrl(url) in standalone scripts.',
  },
  {
    service: 'SpreadsheetApp',
    method: 'getActive',
    alternative:
      'Use SpreadsheetApp.openById(id) or SpreadsheetApp.openByUrl(url) in standalone scripts.',
  },
  {
    service: 'SpreadsheetApp',
    method: 'getActiveSheet',
    alternative:
      'Open the spreadsheet explicitly with SpreadsheetApp.openById(id).getSheetByName(name).',
  },
  {
    service: 'SpreadsheetApp',
    method: 'getActiveRange',
    alternative:
      'Open the spreadsheet and target range explicitly with openById(id).getSheetByName(name).getRange(...).',
  },
  {
    service: 'SpreadsheetApp',
    method: 'getUi',
    alternative:
      'Container UI is unavailable in standalone scripts. Use a container-bound script or Web App (HtmlService) instead.',
  },
  {
    service: 'DocumentApp',
    method: 'getActiveDocument',
    alternative:
      'Use DocumentApp.openById(id) or DocumentApp.openByUrl(url) in standalone scripts.',
  },
  {
    service: 'DocumentApp',
    method: 'getUi',
    alternative:
      'Container UI is unavailable in standalone scripts. Use a container-bound script or Web App (HtmlService) instead.',
  },
  {
    service: 'SlidesApp',
    method: 'getActivePresentation',
    alternative:
      'Use SlidesApp.openById(id) or SlidesApp.openByUrl(url) in standalone scripts.',
  },
  {
    service: 'SlidesApp',
    method: 'getUi',
    alternative:
      'Container UI is unavailable in standalone scripts. Use a container-bound script or Web App (HtmlService) instead.',
  },
  {
    service: 'FormApp',
    method: 'getActiveForm',
    alternative:
      'Use FormApp.openById(id) or FormApp.openByUrl(url) in standalone scripts.',
  },
  {
    service: 'FormApp',
    method: 'getUi',
    alternative:
      'Container UI is unavailable in standalone scripts. Use a container-bound script or Web App (HtmlService) instead.',
  },
  {
    service: 'LockService',
    method: 'getDocumentLock',
    alternative:
      'Use LockService.getScriptLock() or LockService.getUserLock() in standalone scripts.',
  },
  {
    service: 'PropertiesService',
    method: 'getDocumentProperties',
    alternative:
      'Use PropertiesService.getScriptProperties() or PropertiesService.getUserProperties() in standalone scripts.',
  },
  {
    service: 'CacheService',
    method: 'getDocumentCache',
    alternative:
      'Use CacheService.getScriptCache() or CacheService.getUserCache() in standalone scripts.',
  },
] as const;

export const CONTAINER_BOUND_API_MAP = /* @__PURE__ */ buildMap(
  CONTAINER_BOUND_APIS,
  (item) => [`${item.service}.${item.method}`, item],
);

/**
 * Builder/configuration methods on `google.script.run` that configure callbacks
 * or client-side user objects rather than invoking a server-side GAS function.
 */
export const GAS_RUN_BUILDER_METHODS: readonly string[] = [
  'withSuccessHandler',
  'withFailureHandler',
  'withUserObject',
] as const;

export const GAS_RUN_BUILDER_METHOD_SET = /* @__PURE__ */ new Set<string>(
  GAS_RUN_BUILDER_METHODS,
);

export type GasRunIllegalConstructorKind = 'date' | 'collection' | 'regexp';

export interface GasRunIllegalConstructorSpec {
  readonly name: string;
  readonly kind: GasRunIllegalConstructorKind;
}

/**
 * Built-in constructors whose instances throw a synchronous TypeError
 * when passed to `google.script.run` in GAS HtmlService (empirically verified),
 * grouped by diagnostic/spread kind so ESTree, Biome JS, and GritQL derive from
 * a single source of truth.
 */
export const GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS: readonly GasRunIllegalConstructorSpec[] =
  [
    { name: 'Date', kind: 'date' },
    { name: 'Map', kind: 'collection' },
    { name: 'Set', kind: 'collection' },
    { name: 'RegExp', kind: 'regexp' },
  ] as const;

export const GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP = /* @__PURE__ */ buildMap(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS,
  (item) => [item.name, item.kind],
);

/**
 * Built-in constructors whose instances throw a synchronous TypeError
 * when passed to `google.script.run` in GAS HtmlService (empirically verified).
 */
export const GAS_RUN_ILLEGAL_CONSTRUCTORS: readonly string[] =
  /* @__PURE__ */ buildNames(
    GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS,
    (item) => item.name,
  );

export const GAS_RUN_ILLEGAL_CONSTRUCTOR_SET = /* @__PURE__ */ new Set<string>(
  GAS_RUN_ILLEGAL_CONSTRUCTORS,
);

/**
 * TypedArray constructors whose instances throw a synchronous TypeError
 * when passed to `google.script.run` in GAS HtmlService (empirically verified
 * with `Uint8Array`).
 */
export const GAS_RUN_ILLEGAL_TYPED_ARRAYS: readonly string[] = [
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float16Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
] as const;

export const GAS_RUN_ILLEGAL_TYPED_ARRAY_SET = /* @__PURE__ */ new Set<string>(
  GAS_RUN_ILLEGAL_TYPED_ARRAYS,
);

/**
 * TypedArrays whose elements are `bigint` values — even spreading them into an
 * array or object yields `bigint` elements/properties, which still throw
 * `Error: Unknown type: bigint` in `google.script.run`.
 */
export const GAS_RUN_BIGINT_TYPED_ARRAYS: readonly string[] = [
  'BigInt64Array',
  'BigUint64Array',
] as const;

export const GAS_RUN_BIGINT_TYPED_ARRAY_SET = /* @__PURE__ */ new Set<string>(
  GAS_RUN_BIGINT_TYPED_ARRAYS,
);

/**
 * Static factory methods on TypedArray constructors that return a TypedArray instance.
 */
export const GAS_RUN_TYPED_ARRAY_FACTORY_METHODS: readonly string[] = [
  'from',
  'of',
] as const;

export const GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET =
  /* @__PURE__ */ new Set<string>(GAS_RUN_TYPED_ARRAY_FACTORY_METHODS);

export const LOCK_SERVICE_NAME = 'LockService';

export const LOCK_SERVICE_GETTER_METHODS: readonly string[] = [
  'getScriptLock',
  'getUserLock',
  'getDocumentLock',
] as const;

export const LOCK_SERVICE_GETTER_METHOD_SET = /* @__PURE__ */ new Set<string>(
  LOCK_SERVICE_GETTER_METHODS,
);

export const LOCK_ACQUIRE_METHODS: readonly string[] = [
  'tryLock',
  'waitLock',
] as const;

export const LOCK_ACQUIRE_METHOD_SET = /* @__PURE__ */ new Set<string>(
  LOCK_ACQUIRE_METHODS,
);

export const LOCK_RELEASE_METHOD = 'releaseLock';

export const RULE_NAMES = [
  'no-unsupported-globals',
  'no-node-builtins',
  'no-private-fields',
  'no-static-class-fields',
  'no-async-trigger',
  'no-api-in-loop',
  'no-unsupported-syntax',
  'no-top-level-side-effects',
  'no-simple-trigger-restricted-api',
  'no-simple-trigger-user-identity',
  'no-container-bound-api',
  'no-illegal-gas-run-args',
  'require-lock-release',
] as const;

export type GasalarmRuleName = (typeof RULE_NAMES)[number];

export const RECOMMENDED_RULE_NAMES = [
  'no-unsupported-globals',
  'no-node-builtins',
  'no-private-fields',
  'no-static-class-fields',
  'no-async-trigger',
  'no-api-in-loop',
  'no-unsupported-syntax',
  'no-top-level-side-effects',
  'no-simple-trigger-restricted-api',
  'require-lock-release',
] as const satisfies readonly GasalarmRuleName[];

export const BIOME_INFO_RULE_NAMES = [
  'no-simple-trigger-user-identity',
] as const satisfies readonly GasalarmRuleName[];

export const PRESET_NAMES = [
  'recommended',
  'strict',
  'standalone',
  'standalone-strict',
  'client',
] as const;

export type GasalarmPresetName = (typeof PRESET_NAMES)[number];

export const STRICT_ELEVATED_RULE_SEVERITIES = {
  'no-api-in-loop': 'error',
  'no-top-level-side-effects': 'error',
  'no-simple-trigger-user-identity': 'warn',
  'require-lock-release': 'error',
} as const satisfies Partial<Record<GasalarmRuleName, 'error' | 'warn'>>;

export const STANDALONE_EXTRA_RULE_NAMES = [
  'no-container-bound-api',
] as const satisfies readonly GasalarmRuleName[];

export const CLIENT_RULE_NAMES = [
  'no-illegal-gas-run-args',
] as const satisfies readonly GasalarmRuleName[];

export const PLUGIN_NAME = 'gasalarm';
