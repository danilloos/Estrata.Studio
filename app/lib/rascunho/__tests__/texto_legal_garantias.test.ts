/**
 * Garantias que o texto legal do rascunho (Termos B5 e Política seção 4) promete e que valem para o código INTEIRO,
 * não só para um arquivo: "três formulários", "24 horas", "nada vai ao servidor". Cada teste varre o código-fonte;
 * se alguém usar o rascunho num novo formulário ou mandar o rascunho para a rede, falha aqui e o texto legal
 * precisa mudar junto.
 *
 * ADAPTADO (decisão do dono: rascunho nos formulários de campo e de admin): os formulários são oito e a validade é
 * "até o fim do dia seguinte" (`validade.ts`). O texto legal aprovado (Termos B5, Política seção 4) AINDA diz "três
 * formulários" e "24 horas": falta o dono aprovar o texto novo e subir `TERMOS_VERSAO` antes de publicar.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { gravarRascunho, lerRascunho, type ContextoRascunho } from "../armazenamento";
import { fimDaValidade } from "../validade";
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
  it("só os oito formulários usam o rascunho", () => {
    const usam = TODAS.filter((f) => /@\/lib\/rascunho\/useRascunho/.test(f.texto)).map((f) => f.rel).sort();
    expect(usam).toEqual([
      "app/(admin)/admin/obras/NovaObraPanel.tsx",
      "app/(admin)/admin/usuarios/ConvidarUsuarioPanel.tsx",
      "app/(operacao)/aplicacoes/AplicacaoFormPanel.tsx",
      "app/(operacao)/descarga/DescargaForm.tsx",
      "app/(operacao)/ensaios_campo/EnsaioCampoFormPanel.tsx",
      "app/(operacao)/estudos/dosagem/DosagemFormPanel.tsx",
      "app/(operacao)/nc/NcFormPanel.tsx",
      "app/(operacao)/saidas/SaidaForm.tsx",
    ]);
  });

  it("só o hook grava rascunho (ninguém chama gravarRascunho por fora)", () => {
    const gravam = TODAS.filter((f) => /gravarRascunho\(/.test(semComentario(f.texto))).map((f) => f.rel).sort();
    expect(gravam).toEqual(["lib/rascunho/armazenamento.ts", "lib/rascunho/useRascunho.ts"]);
  });

  it("cada um dos formulários tem a sua lista branca, e são só oito tipos", () => {
    expect(CAMPOS_DOSAGEM.length).toBeGreaterThan(0);
    expect(CAMPOS_NC.length).toBeGreaterThan(0);
    expect(CAMPOS_DESCARGA.length).toBeGreaterThan(0);
    const usos = TODAS.filter((f) => f.rel.startsWith("app/(") && /useRascunho\(\{/.test(f.texto)).flatMap((f) => [...f.texto.matchAll(/form:\s*"(\w+)"/g)].map((m) => m[1]));
    expect(usos.sort()).toEqual(["aplicacao", "descarga", "dosagem", "ensaio_campo", "nc", "obra", "saida", "usuario"]);
  });
});

describe("validade: até o fim do dia seguinte (substitui 'por até 24 horas')", () => {
  const ctx: ContextoRascunho = { userId: "u", clienteId: "c", obraId: "o" };
  const T0 = Date.UTC(2026, 11, 1, 12);

  it("vale até um instante antes da meia-noite seguinte; nela vence (e a leitura apaga)", () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "nc", null, { titulo: "a" }, T0);
    expect(lerRascunho(ctx, "nc", null, fimDaValidade(T0) - 1)).not.toBeNull();
    expect(lerRascunho(ctx, "nc", null, fimDaValidade(T0))).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });
});

describe("saída por inatividade mantém o rascunho até o prazo, contado do último salvamento", () => {
  const ctx: ContextoRascunho = { userId: "u", clienteId: "c", obraId: "o" };
  const T0 = Date.UTC(2026, 11, 1, 12);
  const H = 3600_000;

  it("a saída por inatividade (limparAoExpirarSessao) não apaga o rascunho", async () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "dosagem", null, { numero: "DOS-1" }, T0);
    await limparAoExpirarSessao(createMemoryStore());
    expect(lerRascunho(ctx, "dosagem", null, T0 + H)?.valores).toEqual({ numero: "DOS-1" });
  });

  it("o prazo conta do ÚLTIMO salvamento: regravar no dia seguinte estende; sem regravar, vence na meia-noite", () => {
    window.localStorage.clear();
    gravarRascunho(ctx, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(ctx, "descarga", "COD1", { km: "1" }, T0);
    gravarRascunho(ctx, "nc", null, { titulo: "ab" }, T0 + 20 * H);
    const fim = fimDaValidade(T0);
    expect(lerRascunho(ctx, "descarga", "COD1", fim)).toBeNull();
    expect(lerRascunho(ctx, "nc", null, fim)?.valores).toEqual({ titulo: "ab" });
    expect(lerRascunho(ctx, "nc", null, fimDaValidade(T0 + 20 * H))).toBeNull();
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
