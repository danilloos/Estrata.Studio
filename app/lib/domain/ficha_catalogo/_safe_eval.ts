/**
 * Avaliador de expressões seguro (T-40.0).
 *
 * Implementação custom in-house: tokenizer + Pratt parser + AST walker com
 * allowlist de funções. **Zero dependências externas.**
 *
 * **Por que não usar alternativas:**
 *   - `eval()` / `new Function()` — PROIBIDOS (spec §9 Handoff). Permitem
 *     RCE e access a `globalThis`.
 *   - `expr-eval` — dep desnecessária (~10kb) para um subset simples.
 *   - `mathjs` — pesada (120kb) e com funcionalidade que não precisamos.
 *
 * **Contrato:** `evaluate(expr, vars): number | string | null`
 *   - Suporta números, identificadores (resolvidos via `vars`), operadores
 *     aritméticos/comparação/lógicos, ternário, e funções whitelist.
 *   - Var faltante ou `null`/`undefined` → propaga `null`.
 *   - Divisão por zero, NaN, Infinity → `null`.
 *   - Erro léxico/sintático → lança `SafeEvalError`.
 *
 * **Segurança — vetores bloqueados pelo design:**
 *   - Tokenizer só reconhece chars na allowlist; qualquer outro (incluindo
 *     `[`, `]`, `{`, `}`, `;`, `.`, `'`, `` ` ``, `=`, `=>`) → erro léxico.
 *   - Parser recursivo descendente: não há como produzir MemberExpression
 *     (`obj.prop`) ou CallExpression arbitrária (`foo(...)`) — apenas chamadas
 *     de função na whitelist são aceitas.
 *   - Walker usa mapa LOCAL de funções; nunca consulta `globalThis` ou `this`.
 *   - Identificadores são resolvidos APENAS no objeto `vars` passado como arg.
 *
 * Suite de segurança (10 vetores) em `_safe_eval.security.test.ts`.
 */

// ----------------------------------------------------------------------------
// Erros
// ----------------------------------------------------------------------------

export class SafeEvalError extends Error {
  constructor(message: string, readonly position?: number) {
    super(message);
    this.name = "SafeEvalError";
  }
}

// ----------------------------------------------------------------------------
// AST
// ----------------------------------------------------------------------------

type Node =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "var"; name: string }
  | { kind: "unop"; op: "!" | "-"; operand: Node }
  | { kind: "binop"; op: BinOp; left: Node; right: Node }
  | { kind: "ternary"; cond: Node; then: Node; else: Node }
  | { kind: "call"; name: string; args: Node[] };

type BinOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "**"
  | ">"
  | "<"
  | ">="
  | "<="
  | "=="
  | "!="
  | "&&"
  | "||";

// ----------------------------------------------------------------------------
// Tokenizer
// ----------------------------------------------------------------------------

type Token =
  | { type: "num"; value: number; pos: number }
  | { type: "str"; value: string; pos: number }
  | { type: "ident"; name: string; pos: number }
  | { type: "op"; value: string; pos: number }
  | { type: "lparen"; pos: number }
  | { type: "rparen"; pos: number }
  | { type: "comma"; pos: number }
  | { type: "question"; pos: number }
  | { type: "colon"; pos: number }
  | { type: "eof"; pos: number };

/**
 * Caracteres permitidos em operadores (após lookup longest-match).
 * Anything else que não case num token → erro léxico.
 */
const OPERATORS = [
  "**",
  ">=",
  "<=",
  "==",
  "!=",
  "&&",
  "||",
  "+",
  "-",
  "*",
  "/",
  "%",
  ">",
  "<",
  "!",
] as const;

const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const c = input[i];
    const startPos = i;

    // Whitespace
    if (WHITESPACE.has(c)) {
      i++;
      continue;
    }

    // Number (integer or decimal). NÃO suporta notação científica (1e10) —
    // quavoid ambiguidade com identificadores e simplificar tokenizer.
    if (isDigit(c) || (c === "." && isDigit(input[i + 1] ?? ""))) {
      let j = i;
      let seenDot = false;
      while (j < n && (isDigit(input[j]) || (input[j] === "." && !seenDot))) {
        if (input[j] === ".") seenDot = true;
        j++;
      }
      const value = Number(input.slice(i, j));
      if (!Number.isFinite(value)) {
        throw new SafeEvalError(`Número inválido em ${startPos}`, startPos);
      }
      tokens.push({ type: "num", value, pos: startPos });
      i = j;
      continue;
    }

    // Identifier: [A-Za-z_]\w*
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(input[j])) j++;
      const name = input.slice(i, j);
      // Literais booleanos
      if (name === "true") {
        tokens.push({ type: "num", value: 1, pos: startPos });
      } else if (name === "false") {
        tokens.push({ type: "num", value: 0, pos: startPos });
      } else if (name === "null" || name === "undefined") {
        tokens.push({ type: "num", value: Number.NaN, pos: startPos });
      } else {
        tokens.push({ type: "ident", name, pos: startPos });
      }
      i = j;
      continue;
    }

    // String literals: aspas duplas ou simples, sem escape (mantém simples).
    // Permite comparações ternárias com strings (ex.: metodo_teor === "MUFLA").
    if (c === '"' || c === "'") {
      const quote = c;
      let j = i + 1;
      let value = "";
      while (j < n && input[j] !== quote) {
        if (input[j] === "\\") {
          // Escapes simples: \n \t \' \" \\
          const next = input[j + 1];
          if (next === "n") value += "\n";
          else if (next === "t") value += "\t";
          else value += next ?? "";
          j += 2;
          continue;
        }
        value += input[j];
        j++;
      }
      if (j >= n) {
        throw new SafeEvalError(`String não fechada em ${startPos}`, startPos);
      }
      tokens.push({ type: "str", value, pos: startPos });
      i = j + 1;
      continue;
    }

    // Parens, comma, ternary
    if (c === "(") {
      tokens.push({ type: "lparen", pos: startPos });
      i++;
      continue;
    }
    if (c === ")") {
      tokens.push({ type: "rparen", pos: startPos });
      i++;
      continue;
    }
    if (c === ",") {
      tokens.push({ type: "comma", pos: startPos });
      i++;
      continue;
    }
    if (c === "?") {
      tokens.push({ type: "question", pos: startPos });
      i++;
      continue;
    }
    if (c === ":") {
      tokens.push({ type: "colon", pos: startPos });
      i++;
      continue;
    }

    // Operators — longest match first
    const two = input.slice(i, i + 2);
    if (OPERATORS.includes(two as (typeof OPERATORS)[number])) {
      tokens.push({ type: "op", value: two, pos: startPos });
      i += 2;
      continue;
    }
    if (OPERATORS.includes(c as (typeof OPERATORS)[number])) {
      tokens.push({ type: "op", value: c, pos: startPos });
      i++;
      continue;
    }

    // Qualquer outro caractere → erro léxico. Bloqueia `[`, `]`, `{`, `}`,
    // `;`, `.`, `'` (já tratada acima), `` ` ``, `=`, `=>`, `@`, `#`, etc.
    throw new SafeEvalError(
      `Caractere não permitido '${c}' em ${startPos}`,
      startPos
    );
  }

  tokens.push({ type: "eof", pos: input.length });
  return tokens;
}

function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}
function isIdentStart(c: string): boolean {
  return (
    (c >= "a" && c <= "z") ||
    (c >= "A" && c <= "Z") ||
    c === "_"
  );
}
function isIdentPart(c: string): boolean {
  return isIdentStart(c) || isDigit(c);
}

// ----------------------------------------------------------------------------
// Parser (Pratt — descendente recursivo)
// ----------------------------------------------------------------------------

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  private expect<T extends Token["type"]>(type: T): Token & { type: T } {
    const t = this.peek();
    if (t.type !== type) {
      throw new SafeEvalError(
        `Esperado ${type} mas encontrei ${t.type} em ${t.pos}`,
        t.pos
      );
    }
    return this.next() as Token & { type: T };
  }

  parse(): Node {
    const node = this.parseExpression(0);
    const eof = this.peek();
    if (eof.type !== "eof") {
      throw new SafeEvalError(`Token inesperado após expressão em ${eof.pos}`, eof.pos);
    }
    return node;
  }

  // Precedence climbing.
  private binopPrecedence(op: string): number {
    switch (op) {
      case "||":
        return 1;
      case "&&":
        return 2;
      case "==":
      case "!=":
        return 3;
      case ">":
      case "<":
      case ">=":
      case "<=":
        return 4;
      case "+":
      case "-":
        return 5;
      case "*":
      case "/":
      case "%":
        return 6;
      case "**":
        return 7;
      default:
        return 0; // not a binop
    }
  }

  private parseExpression(minPrec: number): Node {
    let left = this.parseUnary();
    while (true) {
      const t = this.peek();
      if (t.type !== "op") break;
      const prec = this.binopPrecedence(t.value);
      if (prec < minPrec || prec === 0) break;
      this.next();
      const right = this.parseExpression(prec + 1);
      left = { kind: "binop", op: t.value as BinOp, left, right };
    }
    // Ternário (menor precedência)
    if (minPrec === 0 && this.peek().type === "question") {
      this.next();
      const then = this.parseExpression(0);
      this.expect("colon");
      const elseBranch = this.parseExpression(0);
      left = { kind: "ternary", cond: left, then, else: elseBranch };
    }
    return left;
  }

  private parseUnary(): Node {
    const t = this.peek();
    if (t.type === "op" && (t.value === "!" || t.value === "-")) {
      this.next();
      const operand = this.parseUnary();
      return { kind: "unop", op: t.value, operand };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Node {
    const t = this.next();

    if (t.type === "num") {
      return { kind: "num", value: t.value };
    }
    if (t.type === "str") {
      return { kind: "str", value: t.value };
    }
    if (t.type === "lparen") {
      const inner = this.parseExpression(0);
      this.expect("rparen");
      return inner;
    }
    if (t.type === "ident") {
      // Pode ser chamada de função ou referência de variável.
      if (this.peek().type === "lparen") {
        this.next(); // consome '('
        const args: Node[] = [];
        if (this.peek().type !== "rparen") {
          args.push(this.parseExpression(0));
          while (this.peek().type === "comma") {
            this.next();
            args.push(this.parseExpression(0));
          }
        }
        this.expect("rparen");
        return { kind: "call", name: t.name, args };
      }
      return { kind: "var", name: t.name };
    }

    throw new SafeEvalError(
      `Token inesperado ${t.type} em ${t.pos}`,
      t.pos
    );
  }
}

// ----------------------------------------------------------------------------
// Walker — funções whitelist (mapa LOCAL, nunca globalThis)
// ----------------------------------------------------------------------------

type VarValue = number | string | null | undefined;

/** Mapa LOCAL de funções permitidas (lookup por nome). */
const WHITELIST_FUNCTIONS: Record<
  string,
  (args: VarValue[]) => VarValue
> = {
  abs: ([x]) => (isNum(x) ? Math.abs(x) : null),
  round: ([x]) => (isNum(x) ? Math.round(x) : null),
  floor: ([x]) => (isNum(x) ? Math.floor(x) : null),
  ceil: ([x]) => (isNum(x) ? Math.ceil(x) : null),
  min: (args) => {
    const nums = toNums(args);
    return nums.length === 0 ? null : Math.min(...nums);
  },
  max: (args) => {
    const nums = toNums(args);
    return nums.length === 0 ? null : Math.max(...nums);
  },
  sqrt: ([x]) => (isNum(x) ? (x < 0 ? null : Math.sqrt(x)) : null),
  log10: ([x]) => (isNum(x) && x > 0 ? Math.log10(x) : null),
  pow: ([base, exp]) =>
    isNum(base) && isNum(exp) ? sanitizeNum(Math.pow(base, exp)) : null,
  avg: (args) => {
    const nums = toNums(args);
    if (nums.length === 0) return null;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  },
  sum: (args) => toNums(args).reduce((a, b) => a + b, 0),
  stddev_pop: (args) => stddev(toNums(args), false),
  stddev_sample: (args) => stddev(toNums(args), true),
  interp: (args) => interp(args),
};

function isNum(x: VarValue): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

function toNums(args: VarValue[]): number[] {
  return args.filter(isNum);
}

function stddev(nums: number[], sample: boolean): number | null {
  if (nums.length === 0) return null;
  if (sample && nums.length < 2) return null;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const sumSq =
    nums.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const denom = sample ? nums.length - 1 : nums.length;
  return sanitizeNum(Math.sqrt(sumSq / denom));
}

/**
 * `interp(x, x1, y1, x2, y2, …)` — interpolação linear por partes (SPECS
 * §Qualidade-Formulas-R3 §2.1, Ruling R3-7). Pares (xi, yi) não numéricos ou
 * incompletos são descartados; x repetido vale o último; fora do intervalo
 * extrapola pela reta do segmento extremo; < 2 pares válidos → null.
 */
function interp([x, ...rest]: VarValue[]): number | null {
  if (!isNum(x)) return null;
  const byX = new Map<number, number>();
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const xi = rest[i];
    const yi = rest[i + 1];
    if (isNum(xi) && isNum(yi)) byX.set(xi, yi);
  }
  if (byX.size < 2) return null;
  const pts = [...byX].sort((a, b) => a[0] - b[0]);
  // primeiro segmento cujo extremo direito alcança x; senão, o último
  let k = pts.findIndex(([xi], i) => i > 0 && x <= xi);
  if (k < 0) k = pts.length - 1;
  const [x0, y0] = pts[k - 1];
  const [x1, y1] = pts[k];
  return sanitizeNum(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
}

function sanitizeNum(x: number): number | null {
  if (!Number.isFinite(x)) return null;
  return x;
}

// ----------------------------------------------------------------------------
// Evaluator
// ----------------------------------------------------------------------------

function evalNode(
  node: Node,
  vars: Readonly<Record<string, unknown>>
): VarValue {
  switch (node.kind) {
    case "num":
      return node.value;
    case "str":
      return node.value;
    case "var": {
      const v = vars[node.name];
      if (v === null || v === undefined || v === "") return null;
      if (typeof v === "number") return Number.isFinite(v) ? v : null;
      if (typeof v === "string") {
        // Strings não-numéricas retornamos como-is para comparação ternária.
        // Strings numéricas (ex.: "100") convertemos para number.
        const parsed = Number(v);
        if (v.trim() !== "" && !Number.isNaN(parsed)) return parsed;
        return v;
      }
      if (typeof v === "boolean") return v ? 1 : 0;
      return null;
    }
    case "unop": {
      const operand = evalNode(node.operand, vars);
      if (node.op === "!") {
        // !null = null (propagação)
        if (operand === null) return null;
        return operand === 0 ? 1 : 0;
      }
      // unary minus
      if (!isNum(operand)) return null;
      return -operand;
    }
    case "binop": {
      const l = evalNode(node.left, vars);
      const r = evalNode(node.right, vars);
      return evalBinop(node.op, l, r);
    }
    case "ternary": {
      const cond = evalNode(node.cond, vars);
      if (cond === null) return null;
      const truthy =
        typeof cond === "string" ? cond !== "" && cond !== "false" : cond !== 0;
      return truthy
        ? evalNode(node.then, vars)
        : evalNode(node.else, vars);
    }
    case "call": {
      // hasOwn: nomes herdados do protótipo (constructor, toString, __proto__…)
      // não são funções permitidas.
      const fn = Object.hasOwn(WHITELIST_FUNCTIONS, node.name)
        ? WHITELIST_FUNCTIONS[node.name]
        : undefined;
      if (!fn) {
        throw new SafeEvalError(`Função não permitida: '${node.name}'`);
      }
      const args = node.args.map((a) => evalNode(a, vars));
      return fn(args);
    }
    default: {
      // Exhaustiveness check
      const _exhaustive: never = node;
      return _exhaustive;
    }
  }
}

function evalBinop(op: BinOp, l: VarValue, r: VarValue): VarValue {
  // Operadores de comparação aceitam strings (case-sensitive equality).
  if (op === "==") {
    if (l === null || r === null) return null;
    return l === r ? 1 : 0;
  }
  if (op === "!=") {
    if (l === null || r === null) return null;
    return l !== r ? 1 : 0;
  }

  // Lógicos curto-circuito
  if (op === "&&") {
    if (l === null || r === null) return null;
    const lb = typeof l === "number" ? l !== 0 : l !== "";
    const rb = typeof r === "number" ? r !== 0 : r !== "";
    return lb && rb ? 1 : 0;
  }
  if (op === "||") {
    if (l === null && r === null) return null;
    const lb = l !== null && (typeof l === "number" ? l !== 0 : l !== "");
    const rb = r !== null && (typeof r === "number" ? r !== 0 : r !== "");
    return lb || rb ? 1 : 0;
  }

  // Comparisons (> < >= <=) só fazem sentido numéricas. Strings → null.
  if (op === ">" || op === "<" || op === ">=" || op === "<=") {
    if (!isNum(l) || !isNum(r)) return null;
    switch (op) {
      case ">":
        return l > r ? 1 : 0;
      case "<":
        return l < r ? 1 : 0;
      case ">=":
        return l >= r ? 1 : 0;
      case "<=":
        return l <= r ? 1 : 0;
    }
  }

  // Aritméticos exigem números
  if (!isNum(l) || !isNum(r)) return null;
  switch (op) {
    case "+":
      return sanitizeNum(l + r);
    case "-":
      return sanitizeNum(l - r);
    case "*":
      return sanitizeNum(l * r);
    case "/":
      return r === 0 ? null : sanitizeNum(l / r);
    case "%":
      return r === 0 ? null : sanitizeNum(l % r);
    case "**":
      return sanitizeNum(Math.pow(l, r));
    default:
      return null;
  }
}

// ----------------------------------------------------------------------------
// API pública
// ----------------------------------------------------------------------------

/**
 * Avalia a expressão em safely mode.
 *
 * @param expr Expressão JS-safe (string)
 * @param vars Mapa de variáveis (identificador → valor). Identificadores não
 *             presentes resolvem para `null` (propagação).
 * @returns Resultado: `number`, `string`, ou `null` (propagação/NaN/Inf).
 * @throws {SafeEvalError} Em erro léxico, sintático, ou função desconhecida.
 */
export function evaluate(
  expr: string,
  vars: Readonly<Record<string, unknown>> = {}
): number | string | null {
  if (typeof expr !== "string" || expr.length === 0) {
    throw new SafeEvalError("Expressão vazia");
  }
  // Limite de tamanho defensivo (fórmulas reais <100 chars).
  if (expr.length > 1000) {
    throw new SafeEvalError("Expressão excede 1000 caracteres");
  }
  const tokens = tokenize(expr);
  const parser = new Parser(tokens);
  const ast = parser.parse();
  const result = evalNode(ast, vars);
  // evalNode pode retornar undefined quando vars contém undefined explícito;
  // normalizamos para null (contrato público).
  return result === undefined ? null : result;
}

/**
 * Versão "try" que retorna null em qualquer erro. Útil em código defensivo
 * (ex.: cálculo de fórmulas em batch onde um erro não deve abortar o resto).
 */
export function tryEvaluate(
  expr: string,
  vars: Readonly<Record<string, unknown>> = {}
): number | string | null {
  try {
    return evaluate(expr, vars);
  } catch {
    return null;
  }
}
