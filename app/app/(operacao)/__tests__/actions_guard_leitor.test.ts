/**
 * T-214 D2 — guarda: toda server action de ESCRITA em `app/(operacao)` checa
 * `podeEscrever()` antes de gravar (SEC-5 item 4: botão e action usam a mesma
 * função de permissão). O banco (migration 0112) já nega o leitor; o guard dá
 * a mensagem clara `SO_CONSULTA` em vez do erro do Postgres.
 *
 * A varredura é estática: cada `export async function` de um arquivo
 * `"use server"` precisa conter `podeEscrever(` (direto ou por helper local do
 * mesmo arquivo que o contenha) — ou estar na allowlist de LEITURA abaixo.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(__dirname, "..");

/** Actions que só leem/validam (não gravam). Cada entrada precisa de justificativa. */
const LEITURA: Record<string, Record<string, string>> = {
  "campo/actions.ts": {
    consultarTicketAction: "consulta lote pelo ticket do QR",
  },
  "fichas/nova/actions.ts": {
    consultarEquipamentoAction: "busca equipamento por código/QR",
  },
  "nfe/actions.ts": {
    validateUpload: "valida assinatura/tamanho do PDF, sem gravar",
  },
  "nc/actions.ts": {
    ocorrenciasNcAction: "lê as ocorrências (comentários e cargas) da NC para o painel (DECISÃO-82)",
  },
  "minhas-tarefas/actions.ts": {
    carregarDetalheTarefaAction: "carrega detalhe do card para o modal",
  },
  "sondagens/importar_actions.ts": {
    analisarImportacaoAction: "só analisa a planilha; a gravação é confirmarImportacaoAction",
  },
};

function listarActions(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (nome === "__tests__" || nome === "node_modules") continue;
    const cheio = path.join(dir, nome);
    if (statSync(cheio).isDirectory()) achados.push(...listarActions(cheio));
    else if (/(^|_)actions\.ts$/.test(nome)) achados.push(cheio);
  }
  return achados;
}

interface Funcao {
  nome: string;
  exportada: boolean;
  corpo: string;
}

function funcoesDe(fonte: string): Funcao[] {
  const re = /^(export\s+)?async function (\w+)\s*[<(]/gm;
  const marcas: { nome: string; exportada: boolean; ini: number }[] = [];
  for (let m = re.exec(fonte); m; m = re.exec(fonte)) {
    marcas.push({ nome: m[2], exportada: Boolean(m[1]), ini: m.index });
  }
  return marcas.map((m, i) => ({
    nome: m.nome,
    exportada: m.exportada,
    corpo: fonte.slice(m.ini, marcas[i + 1]?.ini ?? fonte.length),
  }));
}

const arquivos = listarActions(RAIZ)
  .map((f) => ({ rel: path.relative(RAIZ, f).split(path.sep).join("/"), fonte: readFileSync(f, "utf8") }))
  .filter((a) => /^\s*["']use server["'];?/m.test(a.fonte));

describe("server actions de escrita checam podeEscrever()", () => {
  it("encontra os arquivos de actions (a varredura não está vazia)", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(30);
  });

  it("a allowlist só lista funções que existem", () => {
    for (const [rel, fns] of Object.entries(LEITURA)) {
      const arq = arquivos.find((a) => a.rel === rel);
      expect(arq, `${rel} não existe`).toBeDefined();
      const nomes = funcoesDe(arq!.fonte).filter((f) => f.exportada).map((f) => f.nome);
      for (const fn of Object.keys(fns)) expect(nomes, `${rel}: ${fn}`).toContain(fn);
    }
  });

  for (const { rel, fonte } of arquivos) {
    const funcoes = funcoesDe(fonte);
    const helpersGuardados = funcoes
      .filter((f) => !f.exportada && (f.corpo.includes("podeEscrever(") || f.corpo.includes("podeEscreverSondagem(")))
      .map((f) => f.nome);
    for (const f of funcoes.filter((x) => x.exportada)) {
      if (LEITURA[rel]?.[f.nome]) continue;
      it(`${rel} › ${f.nome} checa podeEscrever`, () => {
        // T-250: a usina exige mais que `podeEscrever` (admin do cliente ou gestor da obra):
        // `podeGerirUsina` é a função compartilhada mais estrita, vale no lugar dela.
        // T-281 J2: as actions de furo julgam pela concessão do furo (`podeEscreverSondagem`), não pela obra ativa.
        const direto =
          f.corpo.includes("podeEscrever(") || f.corpo.includes("podeGerirUsina(") || f.corpo.includes("podeEscreverSondagem(");
        const viaHelper = helpersGuardados.some((h) => new RegExp(`\\b${h}\\(`).test(f.corpo));
        expect(direto || viaHelper).toBe(true);
      });
    }
  }
});
