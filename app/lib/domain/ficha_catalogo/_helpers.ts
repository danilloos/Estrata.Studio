/**
 * Helpers do catálogo de Fichas (T-40.0).
 *
 * Funções para:
 *   - `calcular(spec, valores)` — executa todas as fórmulas da spec,
 *     retornando um mapa `output → resultado`.
 *   - `validar(spec, valores)` — executa as regras `Validacao[]` de cada
 *     campo, retornando `Inconsistencia[]`.
 *   - `getSpec(fe_code, variante?)` — lookup do `FichaSpec` pelo código FE,
 *     aplicando merge da variante quando fornecida (FE20 10 faixas).
 *   - `buildZodSchema(spec)` — gera schema zod dinâmico do resultado_bruto
 *     de uma spec (para validação de FormData no form panel).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.4
 */

import { z, msgTipo } from "@/lib/zod";
import { formatDecimal } from "../format";
import { tryEvaluate } from "./_safe_eval";
import { limiteMaxPctConfigurado } from "../limite_status";
import { avaliarNumero, limitesDe } from "./_faixas";
import { FICHA_CATALOG } from "./index";
import type {
  Campo,
  FichaSpec,
  Formula,
  Inconsistencia,
  LogRowsConfig,
  TipoCampo,
  ValidationContext,
} from "./_types";

// ----------------------------------------------------------------------------
// calcular — executa todas as fórmulas da spec
// ----------------------------------------------------------------------------

/**
 * Executa todas as fórmulas de `spec.formulas`, retornando um mapa
 * `output → resultado`.
 *
 * Valores faltantes ou erros de avaliação propagam null (não lançam).
 * As fórmulas são executadas em ordem de declaração — uma fórmula pode
 * referenciar o output de uma fórmula anterior em `vars` se o `output`
 * já tiver sido computado (valor final mesclado no contexto).
 *
 * **Projection layer (T-40.B Phase 2a):** antes de executar fórmulas,
 * valores de campos `table_*` são projetados para aliases flat baseados
 * em `Campo.tableConfig`. Fórmulas continuam referenciando nomes flat
 * (ex.: `gr_peneira_5_8`) sem mudança — sem extensão do Pratt parser.
 *
 * @param spec       Especificação da ficha (FE17, etc.).
 * @param valores    Mapa com os valores do resultado_bruto + atributos.
 *                   Identificadores não presentes resolvem para null.
 * @returns Mapa `output → number | string | null`.
 */
export function calcular(
  spec: FichaSpec,
  valores: Readonly<Record<string, unknown>>
): Record<string, number | string | null> {
  // Contexto mesclado: valores originais + aliases projetados das tabelas
  // + outputs computados até agora (permite fórmulas encadeadas).
  const ctx: Record<string, unknown> = {
    ...valores,
    ...projectTableValues(spec, valores),
  };
  const results: Record<string, number | string | null> = {};

  for (const formula of spec.formulas) {
    const result = tryEvaluate(formula.formula_expr, ctx);
    results[formula.output] = result;
    ctx[formula.output] = result;
  }

  return results;
}

// ----------------------------------------------------------------------------
// projectTableValues — projection layer (T-40.B Phase 2a)
// ----------------------------------------------------------------------------

/**
 * Linha de registro sem nenhum dado de entrada (colunas calculadas não contam:
 * vêm do próprio cálculo). Usada pela projeção (`<campo>_n` conta só as preenchidas).
 */
export function linhaLogVazia(colunas: LogRowsConfig["colunas"], linha: unknown): boolean {
  if (typeof linha !== "object" || linha === null) return true;
  return !colunas
    .filter((c) => !c.formula_expr)
    .some((c) => {
      const v = (linha as Record<string, unknown>)[c.name];
      return v !== null && v !== undefined && v !== "";
    });
}

/**
 * Limite `maxLinhas` de campos `table_log_rows` (DECISÃO-58): conta o array cru,
 * linhas vazias incluídas. Devolve a mensagem de erro ou null. Usada por create e update.
 * ponytail: ficha antiga acima do limite fica sem gravar até o usuário apagar linhas
 * (a mensagem diz isso); normalizar no servidor se aparecer caso real.
 */
export function validarMaxLinhasLog(
  spec: FichaSpec,
  resultadoBruto: Readonly<Record<string, unknown>>
): string | null {
  for (const campo of spec.resultado_bruto) {
    const cfg = campo.tipo === "table_log_rows" ? campo.logRowsConfig : undefined;
    const linhas = resultadoBruto[campo.name];
    if (!cfg || cfg.maxLinhas === undefined || !Array.isArray(linhas)) continue;
    // Array cru, vazias incluídas: a projeção mantém o índice da linha, então nenhum alias
    // passa de maxLinhas, e o grid conta igual ("N / max").
    const n = linhas.length;
    if (n > cfg.maxLinhas) {
      return (
        `${campo.label}: no máximo ${cfg.maxLinhas} linhas por ficha (recebidas ${n}). ` +
        "Remova as linhas vazias ou excedentes."
      );
    }
  }
  return null;
}

/**
 * Projeta valores de campos `table_*` para aliases flat baseados em
 * `Campo.tableConfig`. Permite que fórmulas referenciem nomes flat
 * (ex.: `gr_peneira_5_8`) sem precisar de parser extension para acessar
 * valores nested (ex.: `gr_tabela.retida_acumulada["5_8"]`).
 *
 * **Strategy por tipo:**
 *
 * - `table_9peneiras`: 1D, alias = `{aliasPrefix}_{row}`, source = campo
 *   `.retida_acumulada[row]`.
 *   Ex.: `gr_tabela` com `aliasPrefix="gr_peneira"` e `rows=["5_8"]` →
 *   alias `gr_peneira_5_8`.
 *
 * - `table_replicates`: 2D, alias = `{aliasPrefix}_{col}_{row}`, source =
 *   campo `.values[col][row]`.
 *   Ex.: `ms_cp_tabela` com `aliasPrefix="ms"`, `cols=["cp1"]` e
 *   `rows=["estabilidade"]` → alias `ms_cp1_estabilidade`.
 *
 * - `polynomial_lookup`: não projetado (usado como lookup em fórmula
 *   específica, não como inputs flat).
 *
 * @returns Record com aliases flat mapeando para valores primitivos.
 *          Ausência vira `null` (propaga pelo _safe_eval como esperado).
 */
export function projectTableValues(
  spec: FichaSpec,
  valores: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const aliases: Record<string, unknown> = {};

  // T-227 S3b (FE04): linhas de registro → `<campo>_n` e `<campo>_<i>_<coluna>`
  // (i a partir de 1), com as colunas calculadas por calcularLinhasLog e os
  // lim_* configurados por último — assim a ficha agrega os status das linhas.
  const limites = Object.fromEntries(
    Object.entries(valores).filter(([k, v]) => k.startsWith("lim_") && typeof v === "number")
  ) as Record<string, number>;
  for (const campo of spec.resultado_bruto) {
    if (campo.tipo !== "table_log_rows" || !campo.logRowsConfig) continue;
    const bruto = valores[campo.name];
    // DECISÃO-58: linha sem nenhum dado de entrada não conta (`_n`) e vira células null,
    // mas MANTÉM o índice da linha na tela (`furos_<i>_*` = i-ésima linha crua).
    const cruas = Array.isArray(bruto) ? (bruto as unknown[]) : [];
    const colunas = campo.logRowsConfig.colunas;
    const preenchidas = cruas
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => !linhaLogVazia(colunas, l));
    const calculadas = calcularLinhasLog(
      colunas,
      valores,
      preenchidas.map((p) => p.l as Record<string, unknown>),
      limites
    );
    const porIndice = new Map(preenchidas.map((p, k) => [p.i, calculadas[k]]));
    aliases[`${campo.name}_n`] = preenchidas.length;
    // T-232 FE12: soma e média por coluna numérica (das linhas preenchidas, só valores numéricos).
    for (const coluna of colunas) {
      if (coluna.tipo !== "number") continue;
      const nums = calculadas
        .map((l) => l[coluna.name])
        .filter((x): x is number => typeof x === "number" && Number.isFinite(x));
      const soma = nums.reduce((a, b) => a + b, 0);
      aliases[`${campo.name}_soma_${coluna.name}`] = nums.length > 0 ? soma : null;
      aliases[`${campo.name}_media_${coluna.name}`] = nums.length > 0 ? soma / nums.length : null;
    }
    // Até maxLinhas (linha vazia = null): fórmula que soma `<campo>_1..N` não
    // pode receber identificador ausente.
    const total = Math.max(cruas.length, campo.logRowsConfig.maxLinhas ?? 0);
    for (let i = 0; i < total; i++) {
      for (const coluna of colunas) {
        aliases[`${campo.name}_${i + 1}_${coluna.name}`] = porIndice.get(i)?.[coluna.name] ?? null;
      }
    }
  }

  for (const campo of spec.resultado_bruto) {
    if (!campo.tableConfig) continue;
    const tc = campo.tableConfig;
    const source = tc.sourceField ?? defaultSourceField(campo.tipo);
    const nested = valores[campo.name];

    if (campo.tipo === "table_9peneiras") {
      // 1D: { retida_acumulada: { "5_8": 12.3, ... } }
      const map = readNestedRecord(nested, source);
      for (const row of tc.rows) {
        const alias = `${tc.aliasPrefix}_${row}`;
        aliases[alias] = map[row] ?? null;
      }
    } else if (campo.tipo === "table_replicates") {
      // 2D: { values: { cp1: { estabilidade: 12.3, ... }, ... } }
      const colsMap = readNestedRecord(nested, source);
      const cols = tc.cols ?? [];
      for (const col of cols) {
        const rowMap = readNestedRecord(colsMap[col], null);
        for (const row of tc.rows) {
          const alias = `${tc.aliasPrefix}_${col}_${row}`;
          aliases[alias] = rowMap[row] ?? null;
        }
      }
    }
    // polynomial_lookup: não projetado (sem aliases flat)
  }

  return aliases;
}

function defaultSourceField(tipo: TipoCampo): string {
  switch (tipo) {
    case "table_9peneiras":
      return "retida_acumulada";
    case "table_replicates":
      return "values";
    case "polynomial_lookup":
      return "points";
    default:
      return "";
  }
}

/**
 * Lê um campo aninhado de `value` como `Record<string, unknown>`. Se
 * `sourceField` for null, retorna o próprio `value` (já é o record).
 * Retorna `{}` se value não for um objeto válido (defensivo).
 */
function readNestedRecord(
  value: unknown,
  sourceField: string | null
): Record<string, unknown> {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;
  if (sourceField === null) return record;
  const inner = record[sourceField];
  if (typeof inner !== "object" || inner === null) return {};
  return inner as Record<string, unknown>;
}

// ----------------------------------------------------------------------------
// calcularLinhasLog — fichas de log repetitivo (table_log_rows, T-40.NN.5)
// ----------------------------------------------------------------------------

/**
 * Avalia as fórmulas por linha de um campo `table_log_rows` (ex.: FE18
 * temperatura, FE21 execução de pista, FE24 Merlin — N linhas/dia).
 *
 * Diferente de `calcular()` (1 resultado escalar por fórmula, para a
 * ficha inteira), aqui cada LINHA é avaliada independentemente contra
 * `LogRowColuna.formula_expr`. O contexto de cada linha é:
 *
 *   ctx_linha = { ...spec.atributos values (constantes da ficha),
 *                 ...linha (campos daquela linha) }
 *
 * Isso permite fórmulas que misturam dado de linha com constante de
 * ficha — ex.: FE24 `M = (H+K+L)*5*fator_correcao` onde `fator_correcao`
 * é um atributo único da ficha, não repetido por linha.
 *
 * Colunas sem `formula_expr` não são recalculadas — o valor de input do
 * usuário é preservado como está na linha original.
 *
 * @param colunas        `LogRowsConfig.colunas` do campo.
 * @param atributosValores Valores de `spec.atributos` (constantes da ficha).
 * @param linhas         Array de linhas — cada uma um Record de valores
 *                        brutos (inputs do usuário).
 * @param limites        Variáveis `lim_*` da ficha (limites de aceitação
 *                        configuráveis, T-227 S3a.2). Entram por último no
 *                        contexto: vencem atributo ou linha com o mesmo nome.
 *                        Ausente ou `null` -> a coluna que o usa sai `null`.
 * @returns Novo array de linhas com as colunas `formula_expr` recalculadas
 *          (colunas de input passam adiante inalteradas).
 */
export function calcularLinhasLog(
  colunas: LogRowsConfig["colunas"],
  atributosValores: Readonly<Record<string, unknown>>,
  linhas: readonly Readonly<Record<string, unknown>>[],
  limites: Readonly<Record<string, number | null>> = {}
): Record<string, unknown>[] {
  return linhas.map((linha) => {
    const ctx: Record<string, unknown> = {
      ...atributosValores,
      ...linha,
      ...limites,
    };
    const resultado: Record<string, unknown> = { ...linha };
    for (const coluna of colunas) {
      if (!coluna.formula_expr) continue;
      const valor = tryEvaluate(coluna.formula_expr, ctx);
      resultado[coluna.name] = valor;
      ctx[coluna.name] = valor;
      if (coluna.limite_expr) {
        const lim = tryEvaluate(coluna.limite_expr, ctx);
        if (typeof lim !== "string" && !limiteMaxPctConfigurado(lim)) {
          resultado[`${coluna.name}__sem_limite`] = true;
        }
      }
    }
    return resultado;
  });
}

// ----------------------------------------------------------------------------
// validar — executa as regras Validacao[] de cada campo
// ----------------------------------------------------------------------------

/**
 * Executa todas as regras de validação de `spec.atributos[]` e
 * `spec.resultado_bruto[]`, retornando a lista de inconsistências
 * (campo + severidade + mensagem) para erros/alertas/info.
 *
 * Regras que retornam `true` passam; `false` dispara a `mensagem` com
 * a `severidade`. Apenas falhas são incluídas no resultado.
 *
 * @param spec    Spec da ficha.
 * @param valores Mapa de valores (atributos + resultado_bruto + outputs).
 * @returns Lista de inconsistências detectadas (vazio se tudo passar).
 */
export function validar(
  spec: FichaSpec,
  valores: Readonly<Record<string, unknown>>
): Inconsistencia[] {
  const inconsistencias: Inconsistencia[] = [];

  // T-40.B Phase 2a: mesclar aliases projetados das tabelas para que
  // validações possam referenciar campos flat derivados de tabelas.
  const valoresComAliases: Record<string, unknown> = {
    ...valores,
    ...projectTableValues(spec, valores),
  };

  const allCampos: readonly Campo[] = [
    ...spec.atributos,
    ...spec.resultado_bruto,
  ];

  for (const campo of allCampos) {
    if (!campo.validations) continue;
    const value = valoresComAliases[campo.name];
    const vazio = value === null || value === undefined || value === "";
    for (const v of campo.validations) {
      // Faixa só se avalia com valor digitado: campo por preencher não é valor fora da faixa.
      if (vazio && v.tipo === "range") continue;
      const ctx: ValidationContext = {
        value,
        all_values: valoresComAliases,
        spec,
      };
      try {
        if (!v.regra(ctx)) {
          inconsistencias.push({
            campo: campo.name,
            severidade: v.severidade,
            mensagem: v.mensagem,
          });
        }
      } catch {
        // Regra malformada → tratada como alerta (defensivo).
        inconsistencias.push({
          campo: campo.name,
          severidade: "alerta",
          mensagem: `Regra de validação falhou ao executar`,
        });
      }
    }
  }

  return inconsistencias;
}

// ----------------------------------------------------------------------------
// getSpec — lookup do FichaSpec pelo fe_code (com merge de variante)
// ----------------------------------------------------------------------------

/**
 * Lookup do `FichaSpec` pelo código FE.
 *
 * Retorna `null` se o `fe_code` não estiver catalogado (ainda não
 * implementado em Wave 2/3/4). Nesse caso a UI exibe um formulário
 * genérico livre (jsonb sem schema rígido).
 *
 * Quando `variante` é fornecido e a spec possui `variantes[]` com o code
 * correspondente, aplica **deep-merge field-level por nome** dos arrays
 * `atributos`/`resultado_bruto`/`formulas` da variante sobre a base,
 * retornando um `FichaSpec` resolvido. Helper downstream (`calcular`/
 * `validar`/`buildZodSchema`) continua recebendo um `FichaSpec` flat —
 * sem necessidade de mudança nos consumers existentes.
 *
 * **Merge strategy:** para cada array (`atributos`/`resultado_bruto`/
 * `formulas`), itera sobre `variante.overrides[prop]`; itens cujo `name`
 * (campos) ou `output` (fórmulas) já existe no array base **substituem**
 * in-place; itens novos são **appendados** ao final.
 *
 * Silent fallback: spec sem `variantes` definido, `variante` undefined/vazio,
 * ou code não encontrado → retorna base spec inalterada. **Caminho de escrita
 * deve checar antes de recalcular** (T-192b): comparar `variante` com
 * `spec.variantes[].code` e recusar o que não existe — ver
 * `updateFichaBodyAction` da grade. Variante removida do catálogo cairia na
 * base sem aviso.
 *
 * @param fe_code  Código FE (case-insensitive — normalizado upper).
 * @param variante Código da variante (ex.: 'b_19'). Opcional.
 *                  Case-insensitive — comparado via `code === variante`.
 */
export function getSpec(fe_code: string, variante?: string): FichaSpec | null {
  const normalized = fe_code.trim().toUpperCase();
  const base = FICHA_CATALOG[normalized] ?? null;
  if (!base) return null;
  if (!variante || !base.variantes || base.variantes.length === 0) {
    return base;
  }
  const varianteTrim = variante.trim();
  const match = base.variantes.find((v) => v.code === varianteTrim);
  if (!match) return base;
  return resolveVariante(base, match);
}

/**
 * Semeia os `default` de campos `select` ausentes em `valores` (revisão
 * final T-187, SPECS §Qualidade-Formulas-R3). A célula de select exibe
 * `value ?? campo.default`; sem semear o estado, fórmulas que leem o select
 * (ex.: FE20 `faixa_granulometrica`, `metodo_teor`) viam `null` para sempre.
 * Só select: default de number não é exibido na UI e semeá-lo poria valor
 * não confirmado no cálculo (ex.: `teor_projeto`). Valor salvo — inclusive
 * `null` — prevalece. Não muta a entrada.
 */
export function comDefaultsDeSelect(
  campos: readonly Campo[],
  valores: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const defaults = Object.fromEntries(
    campos
      .filter((c) => c.tipo === "select" && c.default !== undefined && valores[c.name] === undefined)
      .map((c) => [c.name, c.default])
  );
  return { ...defaults, ...valores };
}

/**
 * Valores que entram no `calcular`/`validar` da ficha (T-227 S2.3): defaults
 * de select semeados, atributos + resultado bruto, e os `lim_*` configurados
 * POR ÚLTIMO — um `lim_*` forjado no corpo da ficha nunca sobrescreve o
 * limite configurado. Única fonte para a grade e para o recálculo.
 */
export function mesclarValoresCalculo(
  spec: { atributos: readonly Campo[]; resultado_bruto: readonly Campo[] } | null | undefined,
  atributos: Readonly<Record<string, unknown>>,
  resultadoBruto: Readonly<Record<string, unknown>>,
  limites: Readonly<Record<string, number>>
): Record<string, unknown> {
  return {
    ...(spec ? comDefaultsDeSelect(spec.atributos, atributos) : atributos),
    ...(spec ? comDefaultsDeSelect(spec.resultado_bruto, resultadoBruto) : resultadoBruto),
    ...limites,
  };
}

/**
 * Resolve se um campo está travado AGORA (estado "travada" da grade, T-80).
 * Puro — não lê nada além do que é passado, testável sem catálogo.
 *
 * `travado: true` — sempre travado.
 * `travado: { ateExistir }` — travado enquanto `values[ateExistir]` não tem
 * valor; libera assim que o pré-requisito é preenchido.
 * `travado` ausente/`false` — nunca travado (padrão).
 */
export function isCampoTravado(
  campo: Campo,
  values: Readonly<Record<string, unknown>>
): boolean {
  if (campo.travado === true) return true;
  if (campo.travado && typeof campo.travado === "object") {
    const prereq = values[campo.travado.ateExistir];
    return prereq === undefined || prereq === null;
  }
  return false;
}

/**
 * Aplica deep-merge field-level por nome dos `overrides` da variante sobre
 * a spec base, retornando um `FichaSpec` resolvido.
 *
 * Interno — chamado por `getSpec` quando a variante é resolvida.
 */
function resolveVariante(
  base: FichaSpec,
  variante: { readonly overrides: Partial<Pick<FichaSpec, "atributos" | "resultado_bruto" | "formulas">> }
): FichaSpec {
  return {
    ...base,
    atributos: mergeCampos(base.atributos, variante.overrides.atributos),
    resultado_bruto: mergeCampos(
      base.resultado_bruto,
      variante.overrides.resultado_bruto
    ),
    formulas: mergeFormulas(base.formulas, variante.overrides.formulas),
  };
}

/**
 * Merge de `Campo[]` por `name`. Itens override com `name` existente
 * substituem in-place; novos são appendados.
 */
function mergeCampos(
  base: readonly Campo[],
  override?: readonly Campo[]
): readonly Campo[] {
  if (!override || override.length === 0) return base;
  const result = [...base];
  for (const item of override) {
    const idx = result.findIndex((c) => c.name === item.name);
    if (idx >= 0) {
      result[idx] = item;
    } else {
      result.push(item);
    }
  }
  return result;
}

/**
 * Merge de `Formula[]` por `output`. Itens override com `output` existente
 * substituem in-place; novos são appendados.
 */
function mergeFormulas(
  base: readonly Formula[],
  override?: readonly Formula[]
): readonly Formula[] {
  if (!override || override.length === 0) return base;
  const result = [...base];
  for (const item of override) {
    const idx = result.findIndex((f) => f.output === item.output);
    if (idx >= 0) {
      result[idx] = item;
    } else {
      result.push(item);
    }
  }
  return result;
}

// ----------------------------------------------------------------------------
// buildZodSchema — gera schema zod dinâmico do resultado_bruto
// ----------------------------------------------------------------------------

/**
 * Gera um schema zod dinâmico baseado nos `resultado_bruto[]` da spec.
 *
 * Usado pelas actions de ficha (grade) para validar o resultado antes de gravar.
 *
 * Regras:
 *   - `number`    → `z.coerce.number()` com `min`, `max`, `step`, `decimals`.
 *                   `required: false` torna-o opcional (`.optional()`).
 *   - `text`      → `z.string()` com `pattern` regex se definido.
 *   - `date`      → `z.string().regex(/^\d{4}-\d{2}-\d{2}$/)`.
 *   - `select`    → `z.enum([...options.value])`.
 *   - `multiselect`→ `z.array(z.enum([...options.value]))`.
 *   - `boolean`   → `z.boolean()`.
 *   - `table_9peneiras` → z.object({ retida_acumulada: record<string, number> })
 *     (T-40.B Phase 2a).
 *   - `table_replicates` → z.object({ values: record<string, record<string, number>> })
 *     (T-40.B Phase 2a).
 *   - `polynomial_lookup` → z.object({ points: array<{x,y}>.min(2) })
 *     (T-40.B Phase 2a).
 *   - `formula_output` → `z.unknown()` (saída calculada — não é input).
 *
 * @param spec Spec da ficha.
 * @returns ZodObject com chave por `campo.name`.
 */
export function buildZodSchema(
  spec: FichaSpec,
  opcoes: OpcoesSchema = {}
): z.ZodObject<Record<string, z.ZodTypeAny>, z.core.$strip> {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const campo of spec.resultado_bruto) {
    shape[campo.name] = buildFieldSchema(campo, opcoes);
  }

  return z.object(shape);
}

/** Célula sem valor: ausente, `null` ou texto vazio. Zero e `false` são valores. */
function semValor(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

/**
 * Rascunho (T-204): descarta as células sem valor. A grade salva a cada
 * célula e a ficha nasce vazia; sem isto `z.coerce.number` gravaria `null`
 * e `""` como 0.
 */
export function semCamposVazios(
  valores: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(valores).filter(([, v]) => !semValor(v)));
}

/**
 * Campos de entrada obrigatórios ainda sem valor (T-204). O auto-save aceita
 * a ficha parcial; quem cobra a completude é a transição para `validado`.
 */
export function camposObrigatoriosVazios(
  spec: FichaSpec,
  resultadoBruto: Readonly<Record<string, unknown>>
): Campo[] {
  const vazios = spec.resultado_bruto.filter((c) => {
    if (c.required === false || c.tipo === "formula_output") return false;
    const v = resultadoBruto[c.name];
    // Tabela de registros: "preenchida" = ao menos 1 linha com algum dado de entrada.
    if (c.tipo === "table_log_rows" && c.logRowsConfig) {
      const colunas = c.logRowsConfig.colunas;
      return !Array.isArray(v) || v.every((l) => linhaLogVazia(colunas, l));
    }
    return semValor(v);
  });
  // "Ao menos uma fração/grupo completo" (FE12): avisa por um campo sintético, no mesmo formato.
  const g = spec.gruposCompletos;
  if (g && !g.grupos.some((nomes) => grupoCompleto(spec, nomes, resultadoBruto))) {
    vazios.push({ name: "_grupo_completo", label: g.rotulo, tipo: "number" });
  }
  return vazios;
}

/**
 * `semFaixa`: o esquema confere só tipo e casas decimais. A faixa (bloqueio) fica com
 * `validarFaixasFicha`, que tolera valor antigo que o usuário não alterou (ficha já salva).
 */
export interface OpcoesSchema {
  readonly semFaixa?: boolean;
}

/** Todos os campos do grupo preenchidos (registros: ao menos 1 linha com as colunas de entrada cheias). */
function grupoCompleto(
  spec: FichaSpec,
  nomes: readonly string[],
  bruto: Readonly<Record<string, unknown>>
): boolean {
  return nomes.every((nome) => {
    const campo = spec.resultado_bruto.find((c) => c.name === nome);
    const v = bruto[nome];
    if (campo?.tipo === "table_log_rows" && campo.logRowsConfig) {
      const entradas = campo.logRowsConfig.colunas.filter((c) => !c.formula_expr);
      return (
        Array.isArray(v) &&
        v.some((l) => typeof l === "object" && l !== null && entradas.every((c) => !semValor((l as Record<string, unknown>)[c.name])))
      );
    }
    return !semValor(v);
  });
}

/** Limite em pt-BR com as casas que ele tem (100 → "100", 1000.5 → "1.000,5"). */
function limitePtBr(v: number): string {
  return formatDecimal(v, String(v).split(".")[1]?.length ?? 0);
}
const msgMinimo = (v: number) => `Deve ser maior ou igual a ${limitePtBr(v)}`;
const msgMaximo = (v: number) => `Deve ser menor ou igual a ${limitePtBr(v)}`;

/**
 * Constrói o schema zod para um único campo.
 * Exportado apenas para testes isolados.
 */
export function buildFieldSchema(campo: Campo, opcoes: OpcoesSchema = {}): z.ZodTypeAny {
  let schema = buildBaseSchemaForTipo(campo.tipo, campo.options, opcoes.semFaixa);

  // Aplica restrições numéricas
  if (campo.tipo === "number") {
    let numSchema = schema as z.ZodNumber;
    if (!opcoes.semFaixa) {
      // Bloqueio (valor impossível). O aviso (fora do usual) não entra aqui: grava.
      // Sem grupo de grandeza o campo ainda recusa NaN, Infinity e módulo >= 1e9.
      if (campo.grandeza || campo.bloqueio) {
        const limites = limitesDe(campo);
        numSchema = numSchema.superRefine((v, ctx) => {
          const a = avaliarNumero(v, limites);
          if (a.estado === "bloqueio") ctx.addIssue({ code: "custom", message: a.mensagem });
        }) as unknown as z.ZodNumber;
      } else {
        // Campo avulso (sem grupo): `min`/`max` próprios valem como antes, e o teto absoluto sempre.
        if (campo.min !== undefined) numSchema = numSchema.min(campo.min, msgMinimo(campo.min));
        if (campo.max !== undefined) numSchema = numSchema.max(campo.max, msgMaximo(campo.max));
        numSchema = numSchema.superRefine((v, ctx) => {
          const a = avaliarNumero(v, null);
          if (a.estado === "bloqueio") ctx.addIssue({ code: "custom", message: a.mensagem });
        }) as unknown as z.ZodNumber;
      }
    }
    if (campo.decimals !== undefined && campo.decimals >= 0) {
      // Para decimals, usamos refine porque step múltiplo é raramente
      // necessário (decimals define o arredondamento na UI).
      // Nota: refine() converte ZodNumber → ZodEffects, por isso aplicamos
      // POR ÚLTIMO e armazenamos em `schema` (ZodTypeAny) em vez de numSchema.
      const decimals = campo.decimals;
      const factor = Math.pow(10, decimals);
      schema = numSchema.refine(
        (v: number) => Math.round(v * factor) / factor === v,
        `Máximo ${decimals} casas decimais`
      );
    } else {
      schema = numSchema;
    }
  }

  // Aplica pattern em text
  if (campo.tipo === "text" && campo.pattern) {
    const strSchema = schema as z.ZodString;
    schema = strSchema.regex(new RegExp(campo.pattern), `Formato inválido`);
  }

  // required false → opcional
  if (campo.required === false) {
    schema = schema.optional();
  }

  return schema;
}

function buildBaseSchemaForTipo(
  tipo: TipoCampo,
  options?: readonly { readonly value: string }[],
  semFaixa = false
): z.ZodTypeAny {
  switch (tipo) {
    case "number":
      // `message` do zod 3 só valia para erro de tipo (e entrada ausente); no
      // zod 4 ele cobriria também `.min()`/`.max()`. `msgTipo` mantém o escopo.
      return z.coerce.number({
        error: msgTipo("Deve ser um número", "Deve ser um número"),
      });
    case "text":
      return z.string({ error: msgTipo("Deve ser texto", "Deve ser texto") });
    case "date":
      return z
        .string()
        .regex(
          /^\d{4}-\d{2}-\d{2}$/,
          "Formato de data inválido (use YYYY-MM-DD)"
        );
    case "time":
      return z
        .string()
        .regex(/^\d{2}:\d{2}$/, "Formato de hora inválido (use HH:MM)");
    case "datetime":
      return z
        .string()
        .regex(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
          "Formato de data/hora inválido"
        );
    case "select":
      if (!options || options.length === 0) {
        return z.string();
      }
      return z.enum(options.map((o) => o.value) as [string, ...string[]]);
    case "multiselect":
      if (!options || options.length === 0) {
        return z.array(z.string());
      }
      return z.array(
        z.enum(options.map((o) => o.value) as [string, ...string[]])
      );
    case "boolean":
      return z.boolean();
    case "table_9peneiras":
      // T-40.B Phase 2a: granulometria 9 peneiras (5/8" a #200).
      // Shape: { retida_acumulada: { "5_8": 12.3, ... } }
      // LSE/LIE/Pas são derivados (só-leitura) — não validados aqui.
      return z
        .object({
          // A faixa das células (0–100 %) é do bloqueio por grandeza (`validarFaixasFicha`).
          retida_acumulada: z.record(
            z.string(),
            semFaixa ? z.number() : z.number().min(0, msgMinimo(0)).max(100, msgMaximo(100))
          ),
        })
        .optional();
    case "table_replicates":
      // T-40.B Phase 2a: N CPs × M leituras (Marshall estabilidade/fluxo/etc).
      // Shape: { values: { cp1: { estabilidade: 12.3, ... }, ... } }
      // média/desvio derivados — não validados aqui.
      return z
        .object({
          values: z.record(
            z.string(),
            z.record(z.string(), z.number())
          ),
        })
        .optional();
    case "table_log_rows":
      // T-40.NN.5: log repetitivo — array de linhas de tamanho dinâmico.
      // Cada linha é um record livre (chave = LogRowColuna.name); shape
      // fino por coluna não é validado aqui (linhas mistas number/text/
      // time). Colunas calculadas (formula_expr) chegam já preenchidas
      // pelo client via calcularLinhasLog — schema apenas garante array.
      return z.array(z.record(z.string(), z.unknown())).optional();
    case "polynomial_lookup":
      // T-40.B Phase 2a: lookup com regressão (FE07 Wave 2 usará).
      return z
        .object({
          points: z
            .array(z.object({ x: z.number(), y: z.number() }))
            .min(2),
        })
        .optional();
    case "formula_output":
      // Saída calculada — não é input, schema não se aplica. `.optional()`: no
      // zod 4 a chave `z.unknown()` passou a ser obrigatória; no zod 3 podia faltar.
      return z.unknown().optional();
    default: {
      const _exhaustive: never = tipo;
      return z.unknown();
    }
  }
}

/**
 * Mensagem de "falta preencher" ao validar, a partir de `camposObrigatoriosVazios`:
 *   - só uma tabela de registros: "Para validar, lance ao menos uma linha em <tabela>.";
 *   - só o grupo completo da spec (FE12): a frase própria da spec;
 *   - senão, lista com concordância ("Falta 1 campo obrigatório" / "Faltam N campos obrigatórios").
 */
export function mensagemCompletude(spec: FichaSpec, vazios: readonly Campo[], maxNomes = 5): string {
  if (vazios.length === 1) {
    const [c] = vazios;
    if (c.name === "_grupo_completo" && spec.gruposCompletos) return spec.gruposCompletos.mensagem;
    if (c.tipo === "table_log_rows") return `Para validar, lance ao menos uma linha em ${c.label}.`;
  }
  const resto = vazios.length - maxNomes;
  const nomes = vazios.slice(0, maxNomes).map((c) => c.label).join(", ") + (resto > 0 ? ` e mais ${resto}` : "");
  return vazios.length === 1
    ? `Falta 1 campo obrigatório para validar: ${nomes}.`
    : `Faltam ${vazios.length} campos obrigatórios para validar: ${nomes}.`;
}
