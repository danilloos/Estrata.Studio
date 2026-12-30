/**
 * Ligação entre o adaptador do comando de carga (`superficie-banco.ts`) e as funções do banco, SEM banco.
 * Os testes da carga usam um banco falso: trocar a ordem dos argumentos do adaptador não seria pega por eles.
 * Aqui o texto do adaptador é conferido contra a definição MAIS RECENTE de cada função nas migrations:
 * nome da função, quantidade, ordem, nome (pelo parâmetro `p_...`) e tipo (`::tipo`) de cada argumento.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { MIGRATIONS_DIR } from "../../lib/__tests__/base_sql";

const ADAPTADOR = readFileSync(join(__dirname, "../superficie-banco.ts"), "utf8");

type Param = { nome: string; tipo: string };

/** Definição mais recente de `public.<nome>(...)`: a última `create [or replace] function` entre as migrations, em ordem de arquivo. */
function definicaoMaisRecente(nome: string): { arquivo: string; params: Param[] } {
  const re = new RegExp(`create (?:or replace )?function public\\.${nome}\\(([\\s\\S]*?)\\)\\s*returns`, "gi");
  let achada: { arquivo: string; params: Param[] } | null = null;
  for (const arquivo of readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()) {
    for (const m of readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8").matchAll(re)) {
      const params = m[1]
        .split(",")
        .map((p) => p.trim().replace(/\s+default\s+.*$/i, "").split(/\s+/))
        .filter((p) => p.length >= 2 && p[0] !== "")
        .map((p) => ({ nome: p[0], tipo: p[1].toLowerCase() }));
      achada = { arquivo, params };
    }
  }
  if (!achada) throw new Error(`Função public.${nome} não achada nas migrations`);
  return achada;
}

type Chamada = { funcao: string; args: { expr: string; tipo: string }[] };

/** Chamadas `select public.<função>(${...}::tipo, ...) as r` do adaptador, na ordem do arquivo. */
function chamadasDoAdaptador(): Chamada[] {
  return [...ADAPTADOR.matchAll(/public\.(superficie_[a-z_]+)\(([\s\S]*?)\)\s+as r\b/g)].map((m) => ({
    funcao: m[1],
    args: [...m[2].matchAll(/\$\{([^}]*)\}::(\w+)/g)].map((a) => ({ expr: a[1].trim(), tipo: a[2].toLowerCase() })),
  }));
}

/** O campo que o argumento carrega: `p.sha256Original` -> `sha256original`; `tx.json(itens as never)` -> `itens`. */
function campoDoArgumento(expr: string): string {
  const m = /(?:p\.)?(\w+)\s*(?:as never)?\)?\s*$/.exec(expr);
  if (!m) throw new Error(`Argumento não reconhecido: ${expr}`);
  return m[1].toLowerCase();
}

/** Nome do parâmetro sem `p_` nem sublinhado: `p_sha256_original` -> `sha256original`. */
const campoDoParametro = (nome: string) => nome.replace(/^p_/, "").replace(/_/g, "").toLowerCase();

// O adaptador usa o nome do campo do comando (`p.superficieId`, `itens`), o banco o nome do parâmetro (`p_superficie`, `p_blocos`):
// um tem de ser prefixo do outro (superficieId/superficie, fuso/fusoorigem); `itens` é o único apelido (o lote de blocos).
const APELIDOS: Record<string, string> = { itens: "blocos" };
const combina = (campo: string, parametro: string) => {
  const c = APELIDOS[campo] ?? campo;
  return c.startsWith(parametro) || parametro.startsWith(c);
};

const CHAMADAS = chamadasDoAdaptador();

describe("adaptador do comando de carga x funções do banco (migrations)", () => {
  it("o adaptador chama exatamente as 4 funções de escrita da carga", () => {
    expect(CHAMADAS.map((c) => c.funcao)).toEqual(["superficie_arquivo_registrar", "superficie_arquivo_objeto_confirmar", "superficie_blocos_gravar", "superficie_arquivo_concluir"]);
  });

  it("a confirmação do original (migration 0221) tem a assinatura que o adaptador chama: arquivo, tamanho e resumo do comprimido", () => {
    expect(definicaoMaisRecente("superficie_arquivo_objeto_confirmar")).toEqual({
      arquivo: "0221_superficie_original_confirmado.sql",
      params: [
        { nome: "p_arquivo", tipo: "uuid" },
        { nome: "p_tamanho", tipo: "bigint" },
        { nome: "p_sha256_comprimido", tipo: "text" },
      ],
    });
  });

  for (const c of CHAMADAS) {
    describe(c.funcao, () => {
      const { arquivo, params } = definicaoMaisRecente(c.funcao);

      it(`mesma quantidade de argumentos que a definição mais recente (${arquivo})`, () => {
        expect(c.args).toHaveLength(params.length);
      });

      it("mesma ordem e mesmo nome: cada argumento carrega o campo do parâmetro da mesma posição", () => {
        const pares = c.args.map((a, i) => ({ posicao: i + 1, campo: campoDoArgumento(a.expr), parametro: params[i]?.nome ?? "(sem parâmetro)" }));
        const ruins = pares.filter((p) => !combina(p.campo, campoDoParametro(p.parametro)));
        expect(ruins, `argumentos fora do lugar: ${JSON.stringify(ruins)}`).toEqual([]);
      });

      it("mesmo tipo: o `::tipo` de cada argumento é o tipo do parâmetro", () => {
        expect(c.args.map((a) => a.tipo)).toEqual(params.map((p) => p.tipo));
      });
    });
  }
});
