/**
 * Faixas de plausibilidade (bloqueio e aviso) dos campos numéricos digitáveis das fichas.
 *
 * Puro: sem banco, sem tela. Quem usa:
 *   - o servidor (`lib/ficha/validar_faixas.ts`) percorre `declaracoesNumericas(spec)` e recusa o BLOQUEIO;
 *   - a tela (`NumeroInput`) chama `avaliarNumero(valor, limites)` e mostra erro ou aviso;
 *   - `buildFieldSchema` aplica o bloqueio ao campo de topo.
 *
 * Bloqueio = valor impossível (servidor recusa). Aviso = fora do usual (grava, tela pede conferência).
 * Qualquer campo recusa NaN, Infinity e módulo >= 1e9, tenha ou não grupo de grandeza.
 */

import { formatDecimalAte } from "../format";
import { FATOR_TETO, GRANDEZAS, LIMITE_ABSOLUTO, type Faixa, type Origem } from "./_grandezas";
import type { Campo, FichaSpec, LogRowColuna, TableConfig } from "./_types";

export interface LimitesNumero {
  readonly grandeza: string | null;
  /** Palavra da mensagem de bloqueio ("massa", "temperatura"...). */
  readonly nome: string;
  readonly unidade: string;
  readonly bloqueio: Faixa;
  readonly aviso: Faixa | null;
  /** De onde vem o aviso: `código`, `física`, `prática — CONFERIR`; `null` = sem aviso. */
  readonly origemAviso: Origem | null;
}

export type AvaliacaoFaixa =
  | { readonly estado: "ok" }
  | { readonly estado: "aviso" | "bloqueio"; readonly mensagem: string };

/** O que `limitesDe` lê de um campo, de uma coluna de registro ou de uma célula. */
export interface FonteLimites {
  readonly label?: string;
  readonly unidade?: string;
  readonly grandeza?: string;
  readonly bloqueio?: Faixa;
  readonly aviso?: Faixa;
  /** Legado: só vale quando o campo não tem `grandeza` nem `bloqueio`. */
  readonly min?: number;
  readonly max?: number;
}

const num = (v: number) => formatDecimalAte(v, 6);
const comUnidade = (a: Faixa, unidade: string) =>
  `${num(a.min)} a ${num(a.max)}${unidade ? ` ${unidade}` : ""}`;

/** Resolve os limites de um campo. `null` quando não há bloqueio declarado nem legado. */
export function limitesDe(fonte: FonteLimites): LimitesNumero | null {
  const g = fonte.grandeza ? GRANDEZAS[fonte.grandeza] : undefined;
  if (fonte.grandeza && !g) return null;
  const legado =
    fonte.min !== undefined || fonte.max !== undefined
      ? { min: fonte.min ?? -LIMITE_ABSOLUTO, max: fonte.max ?? LIMITE_ABSOLUTO }
      : null;
  const aviso = fonte.aviso ?? g?.aviso ?? null;
  let bloqueio = fonte.bloqueio ?? g?.bloqueio ?? legado;
  if (!bloqueio) return null;
  if (!fonte.bloqueio && g?.tetoDigitacao && aviso) {
    // Teto de digitação do campo: o maior entre 10x o usual DELE e o máximo que o código antigo
    // aceitava para ELE (`max` legado). Nunca mais estreito que o bloqueio antigo.
    const teto = Math.round(Math.max(FATOR_TETO * aviso.max, fonte.max ?? 0) * 1e6) / 1e6;
    bloqueio = { min: g.bloqueio.min, max: teto };
  }
  return {
    grandeza: fonte.grandeza ?? null,
    nome: g?.nome ?? fonte.label ?? "valor",
    unidade: g?.unidade ?? fonte.unidade ?? "",
    bloqueio,
    aviso,
    origemAviso: fonte.aviso ? "código" : g?.aviso ? g.origem : null,
  };
}

export function mensagemBloqueio(l: LimitesNumero): string {
  return `Valor impossível para ${l.nome}: aceito de ${comUnidade(l.bloqueio, l.unidade)}`;
}

export function mensagemAviso(l: LimitesNumero & { aviso: Faixa }): string {
  return `Fora do usual (${comUnidade(l.aviso, l.unidade)}). Confira antes de salvar.`;
}

/**
 * Avalia um valor digitado. Vazio (`null`, `undefined`, texto vazio) não é avaliado.
 * Texto numérico (corpo JSON de registro) é coagido; texto que não é número bloqueia.
 */
export function avaliarNumero(valor: unknown, limites: LimitesNumero | null): AvaliacaoFaixa {
  if (valor === null || valor === undefined) return { estado: "ok" };
  let n: number;
  if (typeof valor === "number") {
    n = valor;
  } else if (typeof valor === "string") {
    if (valor.trim() === "") return { estado: "ok" };
    n = Number(valor);
  } else {
    n = Number.NaN;
  }
  if (Number.isNaN(n)) {
    return { estado: "bloqueio", mensagem: "Valor impossível: não é um número" };
  }
  const absurdo = {
    estado: "bloqueio",
    mensagem: `Valor impossível: o módulo deve ser menor que ${num(LIMITE_ABSOLUTO)}`,
  } as const;
  if (!Number.isFinite(n)) return absurdo;
  if (limites && (n < limites.bloqueio.min || n > limites.bloqueio.max)) {
    return { estado: "bloqueio", mensagem: mensagemBloqueio(limites) };
  }
  if (Math.abs(n) >= LIMITE_ABSOLUTO) return absurdo;
  if (!limites) return { estado: "ok" };
  if (limites.aviso && (n < limites.aviso.min || n > limites.aviso.max)) {
    return { estado: "aviso", mensagem: mensagemAviso({ ...limites, aviso: limites.aviso }) };
  }
  return { estado: "ok" };
}

// ----------------------------------------------------------------------------
// Limites por posição (tela)
// ----------------------------------------------------------------------------

/** Limites de uma coluna digitada de tabela de registros. */
export function limitesDaColuna(coluna: LogRowColuna): LimitesNumero | null {
  return limitesDe(coluna);
}

/** Limites de uma célula de tabela de peneiras (`col` nulo) ou de réplicas. */
export function limitesDaCelula(
  campo: Pick<Campo, "label" | "tableConfig">,
  col: string | null,
  row: string
): LimitesNumero | null {
  const tc = campo.tableConfig;
  const grandeza = (col !== null ? tc?.grandezas?.[`${col}.${row}`] : undefined) ?? tc?.grandeza;
  if (!grandeza) return col === null ? limitesDe({ label: campo.label, min: 0, max: 100 }) : null;
  return limitesDe({ label: campo.label, grandeza });
}

// ----------------------------------------------------------------------------
// Enumeração dos campos digitáveis de uma ficha
// ----------------------------------------------------------------------------

export interface ValorEmPosicao {
  /** Única na ficha: `A:nome`, `R:nome`, `L:registros[2].coluna`, `C9:tabela.linha`, `CR:tabela.col.linha`. */
  readonly posicao: string;
  readonly valor: unknown;
  /** Rótulo que diz ONDE (ex.: "Registros — linha 3, Temperatura"); sem ele vale o do campo. */
  readonly rotulo?: string;
}

export interface DeclNumerico {
  /** Chave estável do campo (sem índice de linha): `FE04:L:furos.frasco_antes_g`. */
  readonly chave: string;
  readonly rotulo: string;
  readonly limites: LimitesNumero | null;
  readonly valores: (
    atributos: Readonly<Record<string, unknown>>,
    bruto: Readonly<Record<string, unknown>>
  ) => ValorEmPosicao[];
}

const registro = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function celulasDe(campo: Campo, tc: TableConfig, fe: string): DeclNumerico[] {
  const out: DeclNumerico[] = [];
  if (campo.tipo === "table_9peneiras") {
    const fonte = tc.sourceField ?? "retida_acumulada";
    for (const row of tc.rows) {
      out.push({
        chave: `${fe}:C9:${campo.name}.${row}`,
        rotulo: `${campo.label} — ${tc.rowLabels?.[row] ?? row}`,
        limites: limitesDaCelula(campo, null, row),
        valores: (_a, bruto) => {
          const v = registro(registro(bruto[campo.name])?.[fonte])?.[row];
          return [{ posicao: `C9:${campo.name}.${row}`, valor: v }];
        },
      });
    }
  } else if (campo.tipo === "table_replicates") {
    const fonte = tc.sourceField ?? "values";
    for (const col of tc.cols ?? []) {
      for (const row of tc.rows) {
        out.push({
          chave: `${fe}:CR:${campo.name}.${col}.${row}`,
          rotulo: `${campo.label} — ${tc.colLabels?.[col] ?? col}, ${tc.rowLabels?.[row] ?? row}`,
          limites: limitesDaCelula(campo, col, row),
          valores: (_a, bruto) => {
            const v = registro(registro(registro(bruto[campo.name])?.[fonte])?.[col])?.[row];
            return [{ posicao: `CR:${campo.name}.${col}.${row}`, valor: v }];
          },
        });
      }
    }
  }
  return out;
}

/**
 * Todo campo numérico que a pessoa digita (calculado fica de fora): atributo, resultado bruto,
 * coluna de tabela de registros, célula de tabela de peneiras ou de réplicas.
 */
export function declaracoesNumericas(spec: FichaSpec): DeclNumerico[] {
  const fe = spec.fe_code;
  const out: DeclNumerico[] = [];
  const grupos: [string, readonly Campo[]][] = [
    ["A", spec.atributos],
    ["R", spec.resultado_bruto],
  ];
  for (const [onde, campos] of grupos) {
    for (const campo of campos) {
      if (campo.tipo === "number") {
        out.push({
          chave: `${fe}:${onde}:${campo.name}`,
          rotulo: campo.label,
          limites: limitesDe(campo),
          valores: (atributos, bruto) => [
            { posicao: `${onde}:${campo.name}`, valor: (onde === "A" ? atributos : bruto)[campo.name] },
          ],
        });
      } else if (campo.tipo === "table_log_rows" && campo.logRowsConfig) {
        for (const col of campo.logRowsConfig.colunas) {
          if (col.tipo !== "number" || col.formula_expr) continue;
          out.push({
            chave: `${fe}:L:${campo.name}.${col.name}`,
            rotulo: `${campo.label} — ${col.label}`,
            limites: limitesDaColuna(col),
            valores: (_a, bruto) => {
              const linhas = bruto[campo.name];
              if (!Array.isArray(linhas)) return [];
              return linhas.flatMap((l, i) => {
                const r = registro(l);
                return r
                  ? [
                      {
                        posicao: `L:${campo.name}[${i}].${col.name}`,
                        valor: r[col.name],
                        rotulo: `${campo.label} — linha ${i + 1}, ${col.label}`,
                      },
                    ]
                  : [];
              });
            },
          });
        }
      } else if (campo.tableConfig) {
        out.push(...celulasDe(campo, campo.tableConfig, fe));
      }
    }
  }
  return out;
}
