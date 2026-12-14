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

const TELAS = ["fichas/page.tsx", "fichas/[id]/page.tsx", "qualidade/page.tsx", "nc/page.tsx"];

describe("telas de relatório: guarda antes de ler dado", () => {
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
