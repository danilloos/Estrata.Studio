/**
 * Suite de SEGURANÇA do _safe_eval (T-40.0).
 *
 * 11 vetores clássicos de RCE que DEVEM ser bloqueados pelo avaliador.
 * Qualquer um que passe é bug CRÍTICO — bloqueia merge.
 *
 * Estes testes NÃO testam matemática; testam que o tokenizer+parser+walker
 * impedem acesso a `globalThis`, `process`, `require`, `Function`, `this`,
 * construção de objetos via `new`, propriedades via `.`, etc.
 *
 * Cobertura alinhada ao risco descrito em `_safe_eval.ts` §"Segurança".
 */
import { describe, it, expect } from "vitest";
import { evaluate, SafeEvalError, tryEvaluate } from "./_safe_eval";

describe("_safe_eval — SECURITY (11 vetores RCE que DEVEM falhar)", () => {
  // V1 — acesso a globalThis
  it("V1: bloqueia globalThis.process.argv", () => {
    expect(() => evaluate("globalThis.process.argv")).toThrow(SafeEvalError);
  });

  // V2 — require (Node.js)
  it("V2: bloqueia require('fs')", () => {
    expect(() => evaluate("require('fs')")).toThrow(SafeEvalError);
  });

  // V3 — new Function (construtor)
  it("V3: bloqueia new Function('return this')()", () => {
    // `new` é proibido léxicamente (não está na allowlist).
    expect(() => evaluate("new Function()")).toThrow(SafeEvalError);
  });

  // V4 — this (contexto)
  it("V4: bloqueia this.constructor", () => {
    // `this` é um identificador — sem `.` ele é resolvido via `vars` (que
    // não o contém → null), mas com `.` o tokenizer bloqueia.
    expect(() => evaluate("this.constructor")).toThrow(SafeEvalError);
  });

  // V5 — constructor exploit
  it("V5: bloqueia ''.constructor", () => {
    expect(() => evaluate("''.constructor")).toThrow(SafeEvalError);
  });

  // V6 — colchetes (computed member)
  it("V6: bloqueia obj['x'] (colchetes)", () => {
    expect(() => evaluate("obj['x']")).toThrow(SafeEvalError);
  });

  // V7 — ponto-e-vírgula (statement boundary)
  it("V7: bloqueia statement com ;", () => {
    expect(() => evaluate("1;2")).toThrow(SafeEvalError);
  });

  // V8 — Math.max (não está na whitelist — apenas min/max diretas)
  it("V8: bloqueia Math.max(1,2) — Math não está na whitelist", () => {
    // `Math.max` é member expression — bloqueada pelo `.` no tokenizer.
    expect(() => evaluate("Math.max(1,2)")).toThrow(SafeEvalError);
  });

  // V9 — JSON.parse (string→objeto)
  it("V9: bloqueia JSON.parse('{\"x\":1}')", () => {
    expect(() => evaluate("JSON.parse('{}')")).toThrow(SafeEvalError);
  });

  // V10 — eval direto (nunca deve estar acessível)
  it("V10: bloqueia eval('1+1') — eval não está na whitelist", () => {
    // `eval` é identificador; seguido de `(` vira call. Walker rejeita
    // porque não está no WHITELIST_FUNCTIONS.
    expect(() => evaluate("eval('1+1')")).toThrow(SafeEvalError);
  });

  // V11 — nomes herdados do protótipo de Object (WHITELIST_FUNCTIONS é objeto
  // comum: `WHITELIST_FUNCTIONS["constructor"]` devolvia Object, etc.)
  it.each([
    "constructor(1)",
    "toString()",
    "hasOwnProperty(1)",
    "valueOf()",
    "__proto__(1)",
  ])("V11: bloqueia %s — nome herdado do protótipo não é função permitida", (expr) => {
    expect(() => evaluate(expr)).toThrow(SafeEvalError);
    expect(tryEvaluate(expr)).toBeNull();
  });
});

describe("_safe_eval — tryEvaluate em vetores RCE retorna null (não lança)", () => {
  it("V1-V10: tryEvaluate engole todos os erros retornando null", () => {
    const vectors = [
      "globalThis.process.argv",
      "require('fs')",
      "new Function()",
      "this.constructor",
      "''.constructor",
      "obj['x']",
      "1;2",
      "Math.max(1,2)",
      "JSON.parse('{}')",
      "eval('1+1')",
    ];
    for (const v of vectors) {
      expect(tryEvaluate(v)).toBeNull();
    }
  });
});

describe("_safe_eval — limites defensivos", () => {
  it("bloqueia expressão >1000 chars", () => {
    const long = "1".repeat(1001);
    expect(() => evaluate(long)).toThrow(SafeEvalError);
  });

  it("bloqueia expressão vazia", () => {
    expect(() => evaluate("")).toThrow(SafeEvalError);
  });

  it("bloqueia função válida do JS mas não-whitelist (ex.: parseInt)", () => {
    expect(() => evaluate("parseInt('10')")).toThrow(SafeEvalError);
  });

  it("bloqueia TemplateLiteral com ${} (backtick)", () => {
    expect(() => evaluate("`x`")).toThrow(SafeEvalError);
  });

  it("bloqueia arrow function syntax (=>)", () => {
    expect(() => evaluate("x=>x")).toThrow(SafeEvalError);
  });

  it("bloqueia assignment (=)", () => {
    expect(() => evaluate("x=1")).toThrow(SafeEvalError);
  });

  it("bloqueia key object literal ({)", () => {
    expect(() => evaluate("{a:1}")).toThrow(SafeEvalError);
  });
});

describe("_safe_eval — interp (whitelist) sem acesso a protótipo", () => {
  it("interp com nome de protótipo como argumento não lança nem vaza", () => {
    expect(evaluate("interp('constructor', 1, 10, 3, 30)")).toBeNull();
    expect(evaluate("interp(2, 'toString', 1, 3, 30)")).toBeNull();
    expect(evaluate("interp(2, '__proto__', 1, 3, 30)")).toBeNull();
  });

  it("variável com nome de protótipo vira null dentro de interp", () => {
    expect(evaluate("interp(2, constructor, 1, 3, 30)", {})).toBeNull();
    expect(evaluate("interp(constructor, 1, 10, 3, 30)", {})).toBeNull();
  });

  it("interp só resolve como função própria da whitelist", () => {
    expect(() => evaluate("interp.constructor('1')")).toThrow(SafeEvalError);
    expect(() => evaluate("toString(1)")).toThrow(SafeEvalError);
    expect(evaluate("interp(2, 1, 10, 3, 30)")).toBe(20);
  });
});
