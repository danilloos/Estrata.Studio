/**
 * P-04 (decisão do dono, 2026-12-14): as telas de relatório (fichas de ensaio, indicadores e quadro de
 * NC) barram quem não vê relatórios ANTES de ler qualquer dado. Cada página chama
 * `exigirVerRelatorios()` (lib/auth.ts) como primeiro `await` — a mesma regra do menu, da exportação
 * e do banco. `/fichas/[id]/grade` só redireciona para `/fichas/[id]` e herda a guarda.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const OPERACAO = path.resolve(__dirname, "../../app/(operacao)");

const TELAS = ["qualidade/page.tsx", "nc/page.tsx"];
// 0227: as telas de ficha têm também o caminho do laboratório (sem obra ativa, obra tirada da ficha, banco filtra).
// Depois de ler os parâmetros, o primeiro `await` decide o caminho (`ehSoLaboratorio`); no caminho dos outros papéis
// `exigirVerRelatorios()` vem antes de qualquer leitura de ficha.
const TELAS_COM_LABORATORIO: Record<string, string> = {
  "fichas/page.tsx": "listFichas(obraId",
  "fichas/[id]/page.tsx": "getFichaById(id",
};

describe("telas de relatório: guarda antes de ler dado", () => {
  it.each(Object.entries(TELAS_COM_LABORATORIO))("%s decide o caminho do laboratório e guarda os outros papéis", (arquivo, leitura) => {
    const src = fs.readFileSync(path.join(OPERACAO, arquivo), "utf8");
    expect(src).toMatch(/import\s*\{[^}]*\bexigirVerRelatorios\b[^}]*\}\s*from\s*"@\/lib\/auth"/);
    const corpo = src.slice(src.indexOf("export default async function"));
    const awaits = [...corpo.matchAll(/await\s+([\w.]+)/g)].map((m) => m[1]).filter((n) => !n.startsWith("props."));
    expect(awaits[0]).toBe("ehSoLaboratorio");
    const guarda = corpo.indexOf("exigirVerRelatorios()");
    expect(guarda).toBeGreaterThan(-1);
    expect(guarda).toBeLessThan(corpo.indexOf(leitura));
  });

  // Reforço (0227): no caminho dos outros papéis nenhuma leitura entra entre `ehSoLaboratorio()` e `exigirVerRelatorios()`.
  // O bloco `if (await ehSoLaboratorio()) { ... }` é só do laboratório e sai da conta; no `[id]` o ramo do laboratório
  // do ternário (`requireObraDaFicha`) só resolve a obra da ficha e também sai.
  it.each(Object.keys(TELAS_COM_LABORATORIO))("%s: nenhuma leitura entre ehSoLaboratorio() e exigirVerRelatorios()", (arquivo) => {
    const src = fs.readFileSync(path.join(OPERACAO, arquivo), "utf8");
    const corpo = src.slice(src.indexOf("export default async function"));
    const ini = corpo.indexOf("ehSoLaboratorio()");
    const fim = corpo.indexOf("exigirVerRelatorios()");
    expect(ini).toBeGreaterThan(-1);
    expect(fim).toBeGreaterThan(ini);
    let trecho = corpo.slice(ini, fim);
    if (/^ehSoLaboratorio\(\)\s*\)\s*\{/.test(trecho)) {
      let prof = 0;
      let i = trecho.indexOf("{");
      for (; i < trecho.length; i++) {
        if (trecho[i] === "{") prof++;
        else if (trecho[i] === "}" && --prof === 0) break;
      }
      trecho = trecho.slice(i + 1);
    }
    const leituras = [...trecho.matchAll(/await\s+([\w.]+)/g)].map((m) => m[1]).filter((n) => n !== "requireObraDaFicha");
    expect(leituras).toEqual([]);
  });

  it.each(TELAS)("%s chama exigirVerRelatorios() como primeiro await", (arquivo) => {
    const src = fs.readFileSync(path.join(OPERACAO, arquivo), "utf8");
    expect(src).toMatch(/import\s*\{[^}]*\bexigirVerRelatorios\b[^}]*\}\s*from\s*"@\/lib\/auth"/);
    const corpo = src.slice(src.indexOf("export default async function"));
    const primeiro = /await\s+([\w.]+)/.exec(corpo);
    expect(primeiro?.[1]).toBe("exigirVerRelatorios");
  });

  it("a grade é só o redirecionamento para o detalhe (guardado)", () => {
    const src = fs.readFileSync(path.join(OPERACAO, "fichas/[id]/grade/page.tsx"), "utf8");
    expect(src).toMatch(/permanentRedirect\(`\/fichas\/\$\{/);
    expect(src).not.toMatch(/from\s*"@\/lib\/ficha\/queries"/);
  });
});
