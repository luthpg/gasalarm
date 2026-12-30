import type {
  AnyJsAstNode,
  AnyJsIdentifierReference,
  JsDeclarationKind,
  SemanticModel,
} from '@biomejs/runtime/plugin';
import { NODE_BUILTIN_SET } from '../spec.js';

const TYPE_ONLY_DECLARATION_KINDS = /* @__PURE__ */ new Set<JsDeclarationKind>([
  'type',
  'interface',
  'importType',
  'generic',
]);

/**
 * Checks whether an identifier reference is shadowed by a runtime value binding
 * in scope. Type-only bindings (`type`, `interface`, `import type`, generic
 * parameters) and ambient declarations (`declare const/function/...`) do not
 * shadow runtime global values.
 */
export function isValueShadowed(
  model: SemanticModel,
  ref: AnyJsIdentifierReference,
): boolean {
  const binding = model.binding(ref);
  if (!binding) return false;
  if (TYPE_ONLY_DECLARATION_KINDS.has(binding.declarationKind())) {
    return false;
  }
  for (const ancestor of binding.syntax().ancestors()) {
    if (ancestor.kind === 'TS_DECLARE_STATEMENT') {
      return false;
    }
  }
  return true;
}

/**
 * Recursively unwraps enclosing `JS_PARENTHESIZED_EXPRESSION` nodes downward.
 */
export function unwrapParenthesized(
  node: AnyJsAstNode | undefined,
): AnyJsAstNode | undefined {
  let current = node;
  while (current?.kind === 'JS_PARENTHESIZED_EXPRESSION') {
    current = current.expression;
  }
  return current;
}

/**
 * Walks upward from `node.parent`, skipping `JS_PARENTHESIZED_EXPRESSION` wrappers.
 */
export function skipParenthesizedParents(
  node: AnyJsAstNode,
): AnyJsAstNode | undefined {
  let parent = node.parent;
  while (parent?.kind === 'JS_PARENTHESIZED_EXPRESSION') {
    parent = parent.parent;
  }
  return parent;
}

/**
 * Returns true if `node` (ignoring enclosing parenthesized expressions) is the
 * direct operand of a `typeof` unary expression (e.g. `typeof fetch` or
 * `typeof (globalThis.fetch)`).
 */
export function isDirectTypeofOperand(node: AnyJsAstNode): boolean {
  const parent = skipParenthesizedParents(node);
  return (
    parent?.kind === 'JS_UNARY_EXPRESSION' && parent.operatorToken === 'typeof'
  );
}

const SINGLE_CHAR_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
};

function isHexDigit(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x46) ||
    (code >= 0x61 && code <= 0x66)
  );
}

function parseHexRange(inner: string, start: number, end: number): number {
  if (end <= start) return -1;
  for (let i = start; i < end; i++) {
    if (!isHexDigit(inner.charCodeAt(i))) {
      return -1;
    }
  }
  return Number.parseInt(inner.slice(start, end), 16);
}

/**
 * Safely decodes ECMAScript escape sequences inside a string or template
 * literal without evaluating code. Returns `null` on malformed escapes.
 */
export function decodeJsStringLiteral(
  inner: string,
  options?: { readonly template?: boolean },
): string | null {
  const isTemplate = options?.template === true;
  if (!inner.includes('\\') && (!isTemplate || !inner.includes('\r'))) {
    return inner;
  }

  let result = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== '\\') {
      if (isTemplate && ch === '\r') {
        if (inner[i + 1] === '\n') {
          i += 1;
        }
        result += '\n';
        continue;
      }
      result += ch;
      continue;
    }
    i += 1;
    if (i >= inner.length) {
      return null;
    }
    const next = inner[i];

    // LineContinuation: \ + LineTerminator
    if (next === '\r') {
      if (inner[i + 1] === '\n') {
        i += 1;
      }
      continue;
    }
    if (next === '\n' || next === '\u2028' || next === '\u2029') {
      continue;
    }

    const mapped = SINGLE_CHAR_ESCAPES[next];
    if (mapped !== undefined) {
      result += mapped;
      continue;
    }

    if (isTemplate) {
      if (next === '0') {
        const afterZero = inner[i + 1];
        if (afterZero !== undefined && afterZero >= '0' && afterZero <= '9') {
          return null;
        }
        result += '\0';
        continue;
      }
      if (next >= '1' && next <= '9') {
        return null;
      }
    } else if (next >= '0' && next <= '7') {
      // \0 and Annex B LegacyOctalEscapeSequence (0..3: up to 3 octal digits, 4..7: up to 2)
      const maxLen = next <= '3' ? 3 : 2;
      let end = i + 1;
      while (
        end < inner.length &&
        end - i < maxLen &&
        inner[end] >= '0' &&
        inner[end] <= '7'
      ) {
        end += 1;
      }
      result += String.fromCharCode(Number.parseInt(inner.slice(i, end), 8));
      i = end - 1;
      continue;
    }

    if (next === 'x') {
      const value = parseHexRange(inner, i + 1, i + 3);
      if (value < 0 || i + 3 > inner.length) {
        return null;
      }
      result += String.fromCharCode(value);
      i += 2;
      continue;
    }

    if (next === 'u') {
      if (inner[i + 1] === '{') {
        const closeIdx = inner.indexOf('}', i + 2);
        if (closeIdx === -1) {
          return null;
        }
        const value = parseHexRange(inner, i + 2, closeIdx);
        if (value < 0 || value > 0x10ffff) {
          return null;
        }
        result += String.fromCodePoint(value);
        i = closeIdx;
        continue;
      }
      const value = parseHexRange(inner, i + 1, i + 5);
      if (value < 0 || i + 5 > inner.length) {
        return null;
      }
      result += String.fromCharCode(value);
      i += 4;
      continue;
    }

    // NonEscapeCharacter (including Annex B NonOctalDecimalEscapeSequence \8, \9 in strings)
    result += next;
  }

  return result;
}

/**
 * Extracts and decodes the string content from a JS string literal, module
 * source, or untagged no-substitution template literal (ignoring enclosing
 * parenthesized expressions).
 */
export function getStringLiteralText(
  node: AnyJsAstNode | undefined,
): string | null {
  const unwrapped = unwrapParenthesized(node);
  if (!unwrapped) return null;

  if (unwrapped.kind === 'JS_TEMPLATE_EXPRESSION') {
    if (unwrapped.tag !== undefined) return null;
    let raw = '';
    for (const element of unwrapped.elements) {
      if (
        element.kind !== 'JS_TEMPLATE_CHUNK_ELEMENT' ||
        element.templateChunkToken === undefined
      ) {
        return null;
      }
      raw += element.templateChunkToken;
    }
    return decodeJsStringLiteral(raw, { template: true });
  }

  let raw: string | undefined;
  if (
    unwrapped.kind === 'JS_STRING_LITERAL_EXPRESSION' ||
    unwrapped.kind === 'JS_MODULE_SOURCE'
  ) {
    raw = unwrapped.valueToken;
  } else {
    return null;
  }
  if (!raw || raw.length < 2) return null;
  const first = raw[0];
  const last = raw[raw.length - 1];
  if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
    return decodeJsStringLiteral(raw.slice(1, -1));
  }
  return null;
}

export function isNodeBuiltinSpecifier(specifier: string): boolean {
  if (specifier.startsWith('node:')) {
    return true;
  }
  const root = specifier.split('/')[0];
  return NODE_BUILTIN_SET.has(root);
}

/**
 * Extracts the static property name from a static (`obj.prop`) or computed
 * string-literal (`obj['prop']`, ``obj[`prop`]``) member expression.
 */
export function getMemberPropertyName(
  node: AnyJsAstNode | undefined,
): string | null {
  if (node?.kind === 'JS_STATIC_MEMBER_EXPRESSION') {
    return node.member?.kind === 'JS_NAME'
      ? (node.member.valueToken ?? null)
      : null;
  }
  if (node?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION') {
    return getStringLiteralText(node.member);
  }
  return null;
}

/**
 * Decodes the raw token text of a `JS_LITERAL_MEMBER_NAME` (which may be an
 * unquoted identifier like `user` or a quoted string literal like `'user'`).
 */
export function getLiteralMemberNameText(
  raw: string | undefined,
): string | null {
  if (!raw) return null;
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
      return decodeJsStringLiteral(raw.slice(1, -1));
    }
  }
  return raw;
}
