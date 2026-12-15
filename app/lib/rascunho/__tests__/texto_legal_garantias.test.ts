/**
 * Garantias que o texto legal do rascunho (Termos B5 e Política seção 4) promete e que valem para o código INTEIRO,
 * não só para um arquivo: "três formulários", "24 horas", "nada vai ao servidor". Cada teste varre o código-fonte;
 * se alguém usar o rascunho num quarto formulário ou mandar o rascunho para a rede, falha aqui e o texto legal
 * precisa mudar junto. Testes de CONTROLE: nasceram verdes, o código já cumpria.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { VALIDADE_RASCUNHO_MS, gravarRascunho, lerRascunho, type ContextoRascunho } from "../armazenamento";
import { createMemoryStore, limparAoExpirarSessao } from "@/lib/offline/db";
import { CAMPOS_DESCARGA, CAMPOS_DOSAGEM, CAMPOS_NC } from "../formularios";

const RAIZ = join(__dirname, "../../..");

function fontes(dir: string, saida: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".next" || e.name === "__tests__") continue;
    const caminho = join(dir, e.name);
    if (e.isDirectory()) fontes(caminho, saida);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) saida.push(caminho);
  }
  return saida;
}
const TODAS = ["lib", "components", "app"].flatMap((d) => fontes(join(RAIZ, d))).map((f) => ({ rel: relative(RAIZ, f).replace(/\\/g, "/"), texto: readFileSync(f, "utf8") }));
const semComentario = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("texto legal: 'um formulário que você começou e não concluiu (projeto de dosagem, não conformidade e descarga)'", () => {
  it("só os três formulários usam o rascunho", () => {
    const usam = TODAS.filter((f) => /@\/lib\/rascunho\/useRascunho/.test(f.texto)).map((f) => f.rel).sort();
    expect(usam).toEqual(["app/(operacao)/descarga/DescargaForm.tsx", "app/(operacao)/estudos/dosagem/DosagemFormPanel.tsx", "app/(operacao)/nc/NcFormPanel.tsx"]);
  });

  it("só o hook grava rascunho (ninguém chama gravarRascunho por fora)", () => {
    const gravam = TODAS.filter((f) => /gravarRascunho\(/.test(semComentario(f.texto))).map((f) => f.rel).sort();
    expect(gravam).toEqual(["lib/rascunho/armazenamento.ts", "lib/rascunho/useRascunho.ts"]);
  });

  it("cada um dos três formulários tem a sua lista branca, e são só três tipos", () => {
    expect(CAMPOS_DOSAGEM.length).toBeGreaterThan(0);
    expect(CAMPOS_NC.length).toBeGreaterThan(0);
    expect(CAMPOS_DESCARGA.length).toBeGreaterThan(0);
    const usos = TODAS.filter((f) => f.rel.startsWith("app/(operacao)/") && /useRascunho\(\{/.test(f.texto)).flatMap((f) => [...f.texto.matchAll(/form:\s*"(\w+)"/g)].map((m) => m[1]));
    expect(usos.sort()).toEqual(["descarga", "dosagem", "nc"]);
  });
});

describe("texto legal: 'por até 24 horas'", () => {
  const ctx: ContextoRascunho = { userId: "u", clienteId: "c", obraId: "o" };
  const T0 = Date.UTC(2026, 11, 1, 12);

  it("a validade é exatamente 24 horas", () => {
    expect(VALIDADE_RASCUNHO_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("com 24 h cravadas ainda vale; um milissegundo depois, não (e a leitura apaga)", () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "nc", null, { titulo: "a" }, T0);
    expect(lerRascunho(ctx, "nc", null, T0 + VALIDADE_RASCUNHO_MS)).not.toBeNull();
    expect(lerRascunho(ctx, "nc", null, T0 + VALIDADE_RASCUNHO_MS + 1)).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });
});

describe("texto legal: 'A saída automática por inatividade mantém o rascunho até o prazo de 24 horas, contado do último salvamento.'", () => {
  const ctx: ContextoRascunho = { userId: "u", clienteId: "c", obraId: "o" };
  const T0 = Date.UTC(2026, 11, 1, 12);
  const H = 3600_000;

  it("a saída por inatividade (limparAoExpirarSessao) não apaga o rascunho", async () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "dosagem", null, { numero: "DOS-1" }, T0);
    await limparAoExpirarSessao(createMemoryStore());
    expect(lerRascunho(ctx, "dosagem", null, T0 + H)?.valores).toEqual({ numero: "DOS-1" });
  });

  it("o prazo conta do ÚLTIMO salvamento: regravar às 20 h estende até 44 h; sem regravar, vence às 24 h", () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(ctx, "descarga", "COD1", { km: "1" }, T0);
    gravarRascunho(ctx, "nc", null, { titulo: "ab" }, T0 + 20 * H);
    expect(lerRascunho(ctx, "descarga", "COD1", T0 + 25 * H)).toBeNull();
    expect(lerRascunho(ctx, "nc", null, T0 + 43 * H)?.valores).toEqual({ titulo: "ab" });
    expect(lerRascunho(ctx, "nc", null, T0 + 44 * H + 1)).toBeNull();
  });
});

describe("texto legal: 'O rascunho não é enviado ao servidor'", () => {
  const REDE = /\bfetch\s*\(|sendBeacon|XMLHttpRequest|WebSocket|EventSource|["']use server["']|adminSql|supabase|createServerClient|\/api\//;

  it("o código do rascunho (módulo e peças de tela) não tem rede, server action nem banco", () => {
    const meus = TODAS.filter((f) => f.rel.startsWith("lib/rascunho/") || f.rel.startsWith("components/rascunho/"));
    expect(meus.length).toBeGreaterThanOrEqual(7);
    for (const f of meus) expect(semComentario(f.texto), f.rel).not.toMatch(REDE);
  });

  it("o módulo do rascunho só importa o que é local, de domínio ou de interface, nunca action nem consulta ao servidor", () => {
    for (const f of TODAS.filter((x) => x.rel.startsWith("lib/rascunho/"))) {
      const imports = [...f.texto.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
      for (const i of imports) expect(i, f.rel).not.toMatch(/actions|queries|supabase|neon|\/api\/|server/);
    }
  });
});
