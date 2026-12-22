// Runs a preprocessed expression without compiling code, so a page's Content
// Security Policy needn't allow `'unsafe-eval'` (ADR 01303). It covers the
// syntax the docs describe, plus arithmetic, strict equality, and `? :`, with
// JavaScript's own semantics. Anything else throws an UnsupportedExpression
// that names it. test/expressions-parity.test.js holds it to what the CLI's
// `new Function` returns.
import { getHost } from "./host.js";

export { interpretExpression, UnsupportedExpression, AUTHORED };
export type { Operands };

/** Something an expression uses that this host can't run. Rethrown, as a failed `jq()` is, rather than read as `undefined`. */
class UnsupportedExpression extends Error {
  rethrow = true;
}
// A substituted value is part of the source, and masking only replaces a whole
// secret. So a reason shows a word only if it's one of JavaScript's own.
const isJavaScript = (word: string) =>
  KEYWORDS.has(word) || ["process", "require", "Buffer"].includes(word) || [globalThis, Math, JSON, ...[Object, String, Array, Number, RegExp, Date].map(({ prototype }) => prototype)].some((owner) => word in owner);
const unavailable = (word: string, shown = word) =>
  new UnsupportedExpression(isJavaScript(word) ? `\`${shown}\` isn't available in the ${getHost().name} host.` : `the expression uses a name that isn't available in the ${getHost().name} host.`);
const unreadable = (token: string) => new UnsupportedExpression(`the ${getHost().name} host can't read \`${token}\` in an expression.`);
const outOfPlace = (kind: string) => new UnsupportedExpression(`the expression has a ${kind} out of place.`);

type Scope = Record<string, any>;
// `part`: what a node is beside a math symbol, when that isn't only its value.
type Node = ((scope: Scope) => any) & { part?: (scope: Scope) => Part };
type Token = { kind: "string" | "number" | "name" | "symbol"; text: string; start: number; end: number };

/** One side of a math symbol: its number, if it is one, and its text. */
type Part = { value?: number; text: string };
/**
 * How to read the sides of `+`, `-`, `*`, `/`, and `%` inside `{{...}}`. They
 * compute only when every side is a number. Otherwise the symbols are text, and so
 * is the result (ADR 01328).
 */
interface Operands {
  number(value: any): number | undefined;
  text(value: any): string;
}
/** A name's value as its author would see it, such as `1.50` for 1.5, is in scope under the name and this. */
const AUTHORED = "TEXT__";

// In order: a string, a number, a name, a symbol. The symbols on the second line
// are JavaScript that isn't supported, read whole so the message can name them.
const TOKEN =
  /\s*(?:("[^"\\\n\r]*(?:\\[^][^"\\\n\r]*)*"|'[^'\\\n\r]*(?:\\[^][^'\\\n\r]*)*')|((?:0[xX][\da-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?![\w$.]))|([A-Za-z_$][\w$]*)|(=>|\*\*|\?\?|\?\.(?!\d)|<<|>>|\+\+|--|===|!==|==|!=|<=|>=|&&|\|\||[-+*/%!<>()[\]{},.:?]))/y;
const KEYWORDS = new Set(
  "await break case catch class const continue debugger default delete do else enum export extends finally for function if import in instanceof new return super switch this throw try typeof var void while with yield".split(" ")
);
const CONSTANTS: Scope = { true: true, false: false, null: null, undefined, NaN, Infinity };
const OPERATORS: Array<Record<string, (a: any, b: any) => any>> = [
  { "==": (a, b) => a == b, "!=": (a, b) => a != b, "===": (a, b) => a === b, "!==": (a, b) => a !== b },
  { "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b },
  { "+": (a, b) => a + b, "-": (a, b) => a - b },
  { "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b },
];
// Where math symbols start in OPERATORS. The levels before it compare.
const MATH_LEVEL = 2;
const UNARY: Record<string, (a: any) => any> = { "!": (a) => !a, "-": (a) => -a, "+": (a) => +a };

const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v" };
const unquote = (text: string) =>
  text.slice(1, -1).replace(/\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|([0-3][0-7]{0,2}|[4-7][0-7]?)|(\r\n|[^]))/g, (_, point, unit, byte, octal, char) => {
    if (octal !== undefined) return String.fromCharCode(parseInt(octal, 8));
    if (char === undefined) return String.fromCodePoint(parseInt(point ?? unit ?? byte, 16));
    // An escape that isn't one, as in an unescaped Windows path.
    if (char === "u" || char === "x") throw unreadable(`\\${char}`);
    return /[\r\n\u2028\u2029]/.test(char) ? "" : (ESCAPES[char] ?? char);
  });

function toNumber(text: string): number {
  // JavaScript reads `010` as octal, `089` as decimal, and refuses `01.5`.
  const octal = /^0[0-7]+(?=$|[.eE])/.exec(text);
  if (!octal) return Number(text);
  if (octal[0] !== text) throw outOfPlace("number");
  return parseInt(text, 8);
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const end = source.trimEnd().length;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < end) {
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      const symbol = /^\s*([`=;&|^~])/.exec(source.slice(start, start + 100))?.[1];
      throw symbol ? unreadable(symbol) : outOfPlace("character");
    }
    const [, string, number, name, symbol] = match;
    const text = (string ?? number ?? name ?? symbol)!;
    const kind = string !== undefined ? "string" : number !== undefined ? "number" : name !== undefined ? "name" : "symbol";
    tokens.push({ kind, text, start: TOKEN.lastIndex - text.length, end: TOKEN.lastIndex });
  }
  return tokens;
}

function parse(source: string, operands?: Operands): Node {
  const tokens = tokenize(source);
  let next = 0;
  const is = (symbol: string) => tokens[next]?.kind === "symbol" && tokens[next]!.text === symbol;
  const eat = (symbol: string) => is(symbol) && !!++next;
  const unexpected = (token: Token | undefined) =>
    !token
      ? new UnsupportedExpression("the expression ends early.")
      : token.kind === "symbol" || (token.kind === "name" && KEYWORDS.has(token.text))
        ? unreadable(token.text)
        : outOfPlace(token.kind);
  const need = (symbol: string) => {
    if (!eat(symbol)) throw unexpected(tokens[next]);
  };
  const listUntil = <T>(end: string, item: () => T): T[] => {
    const items: T[] = [];
    while (!eat(end)) {
      items.push(item());
      if (!is(end)) need(",");
    }
    return items;
  };

  const partOf = (node: Node) =>
    node.part ??
    ((scope: Scope): Part => {
      const value = node(scope);
      if (value === null || value === undefined) throw new TypeError("A side of a math symbol has no value.");
      return { value: operands!.number(value), text: operands!.text(value) };
    });
  // A node for one math symbol, or a run of them, which computes or is text as a whole.
  const math = (part: (scope: Scope) => Part): Node =>
    Object.assign(
      (scope: Scope) => {
        const { value, text } = part(scope);
        return value ?? text;
      },
      { part }
    );

  const primary = (): Node => {
    const token = tokens[next++];
    if (!token) throw unexpected(token);
    const { kind, text } = token;
    if (kind === "string" || kind === "number") {
      const value = kind === "string" ? unquote(text) : toNumber(text);
      const literal = () => value;
      // As with a value, `01` isn't a number beside a math symbol, so a date stays one.
      return operands && kind === "number" ? Object.assign(literal, { part: () => ({ value: /^0\d/.test(text) ? undefined : (value as number), text }) }) : literal;
    }
    if (kind === "name") {
      if (KEYWORDS.has(text)) throw unreadable(text);
      if (Object.hasOwn(CONSTANTS, text)) return () => CONSTANTS[text];
      if (eat("(")) {
        const args = listUntil(")", expression);
        return (scope) => {
          if (!Object.hasOwn(scope, text) || typeof scope[text] !== "function") throw unavailable(text, `${text}()`);
          return scope[text](...args.map((arg) => arg(scope)));
        };
      }
      const read: Node = (scope) => {
        if (!Object.hasOwn(scope, text)) throw unavailable(text);
        return scope[text];
      };
      if (!operands) return read;
      const plain = partOf(read);
      return Object.assign(read, {
        part: (scope: Scope): Part =>
          Object.hasOwn(scope, text + AUTHORED) ? { value: operands.number(scope[text]), text: scope[text + AUTHORED] } : plain(scope),
      });
    }
    if (text === "(") {
      const inner = expression();
      need(")");
      if (!operands) return inner;
      const part = partOf(inner);
      return Object.assign((scope: Scope) => inner(scope), {
        part: (scope: Scope): Part => {
          const { value, text } = part(scope);
          return { value, text: `(${text})` };
        },
      });
    }
    if (text === "[") {
      const items = listUntil("]", expression);
      return (scope) => items.map((item) => item(scope));
    }
    if (text === "{") {
      const fields = listUntil("}", (): [string, Node] => {
        const key = tokens[next++];
        if (!key || key.kind === "symbol") throw unexpected(key);
        need(":");
        return [key.kind === "string" ? unquote(key.text) : key.kind === "number" ? String(toNumber(key.text)) : key.text, expression()];
      });
      return (scope) => {
        const object = {};
        // As in JavaScript, `__proto__` in a literal sets the prototype, of this object alone.
        for (const [key, value] of fields) {
          const set = value(scope);
          if (key !== "__proto__") Object.defineProperty(object, key, { value: set, enumerable: true, configurable: true, writable: true });
          else if (typeof set === "object") Object.setPrototypeOf(object, set);
        }
        return object;
      };
    }
    throw unexpected(token);
  };

  // A value's own fields only, so an expression can't reach a constructor.
  const read = (object: any, key: any) => {
    if (object === null || object === undefined) throw new TypeError(`Cannot read properties of ${object}`);
    if (Object.hasOwn(Object(object), key)) return object[key];
    if (key in Object(object)) throw unavailable(String(key), `.${String(key)}`);
    return undefined;
  };
  const member = (): Node => {
    let node = primary();
    for (;;) {
      const object = node;
      if (eat(".")) {
        const key = tokens[next++];
        if (key?.kind !== "name") throw unexpected(key);
        if (is("(")) throw unavailable(key.text, `.${key.text}()`);
        node = (scope) => read(object(scope), key.text);
      } else if (eat("[")) {
        const key = expression();
        need("]");
        node = (scope) => read(object(scope), key(scope));
      } else return node;
    }
  };

  const unary = (): Node => {
    const operator = tokens[next]?.kind === "symbol" ? UNARY[tokens[next]!.text] : undefined;
    if (!operator) return member();
    const symbol = tokens[next++]!;
    const value = unary();
    if (operands && symbol.text !== "!") {
      const part = partOf(value);
      return math((scope) => {
        const inner = part(scope);
        return { value: inner.value === undefined ? undefined : operator(inner.value), text: symbol.text + inner.text };
      });
    }
    return (scope) => operator(value(scope));
  };
  const binary = (level: number): Node => {
    const operators = OPERATORS[level];
    if (!operators) return unary();
    let node = binary(level + 1);
    while (tokens[next]?.kind === "symbol" && Object.hasOwn(operators, tokens[next]!.text)) {
      const symbol = next++;
      const apply = operators[tokens[symbol]!.text]!;
      const [left, right] = [node, binary(level + 1)];
      if (operands && level >= MATH_LEVEL) {
        const between = source.slice(tokens[symbol - 1]!.end, tokens[symbol + 1]!.start);
        const [leftPart, rightPart] = [partOf(left), partOf(right)];
        node = math((scope) => {
          const [a, b] = [leftPart(scope), rightPart(scope)];
          return { value: a.value === undefined || b.value === undefined ? undefined : apply(a.value, b.value), text: a.text + between + b.text };
        });
      } else node = (scope) => apply(left(scope), right(scope));
    }
    return node;
  };
  const and = (): Node => {
    let node = binary(0);
    while (eat("&&")) {
      const [left, right] = [node, binary(0)];
      node = (scope) => left(scope) && right(scope);
    }
    return node;
  };
  const or = (): Node => {
    let node = and();
    while (eat("||")) {
      const [left, right] = [node, and()];
      node = (scope) => left(scope) || right(scope);
    }
    return node;
  };
  const expression = (): Node => {
    const condition = or();
    if (!eat("?")) return condition;
    const yes = expression();
    need(":");
    const no = expression();
    return (scope) => (condition(scope) ? yes(scope) : no(scope));
  };

  const whole = expression();
  if (next < tokens.length) throw unexpected(tokens[next]);
  return whole;
}

/** The stand-in for `new Function(...names, "return <source>;")`. With `operands`, math symbols compute only between numbers. */
function interpretExpression(names: string[], source: string, operands?: Operands): (...values: any[]) => any {
  // `return` with nothing after it, or a line break, returns nothing.
  if (!source.trim() || /^\s*[\n\r\u2028\u2029]/.test(source)) return () => undefined;
  const run = parse(source, operands);
  return (...values) => run(Object.fromEntries(names.map((name, i) => [name, values[i]])));
}
