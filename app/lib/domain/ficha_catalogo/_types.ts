/**
 * Tipos fundamentais do catálogo de Fichas de Ensaios (T-40.0).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.1
 *
 * Cada FE (FE01..FE37) será declarado em um arquivo próprio (`FE17_cap_50_70.ts`,
 * etc.) exportando um `FichaSpec`. O `index.ts` agrega o mapa `fe_code → spec`.
 *
 * **Modelo híbrido:** a tabela `ficha_en_saio` (mig 0017) persiste apenas
 * `resultado_bruto` + `atributos` como jsonb — o catálogo TS é a fonte de
 * verdade para campos, fórmulas, validações e tooltips. A UI é gerada
 * dinamicamente do catálogo via `buildZodSchema(spec)` em `_helpers.ts`.
 *
 * `familia` e `etapa` reusam os typeguards de `lib/ensaio/status.ts` (T-22)
 * — 5 familias canônicas (solos_agregados, misturas_asfalticas, ligantes,
 * concreto_portland, geral) × 3 etapas (usinagem, aplicacao, laboratorio).
 *
 * Não há CRUD admin — pattern code-as-config espelha `lib/domain/usinagem/`
 * (constants.ts) e `lib/domain/ensaio_catalogo.ts` (T-25+).
 */

import type { EnsaioEtapa, EnsaioFamilia } from "@/lib/ensaio/status";
import type { Faixa } from "./_grandezas";

// ----------------------------------------------------------------------------
// Familia e etapa (reusadas de ensaio/status.ts)
// ----------------------------------------------------------------------------

export type { EnsaioFamilia, EnsaioEtapa };

// ----------------------------------------------------------------------------
// Tipos de campo (renderização UI + validação zod)
// ----------------------------------------------------------------------------

/**
 * Tipo de cada campo do catálogo. Determina:
 *   - renderização na grade de fichas (input, select, textarea, tabela)
 *   - schema zod gerado por `buildZodSchema(spec)` em `_helpers.ts`
 *   - tipagem TypeScript inferida
 *
 * `formula_output` é só-leitura (resultado de fórmula — recalculado live).
 * `table_*` e `polynomial_lookup` são renderizados como placeholder neste
 * slice T-40.0 (FE17 não usa); tipagem fina fica para T-40.B (GradeFicha).
 */
export type TipoCampo =
  | "text"
  | "number"
  | "date"
  | "time"
  | "datetime"
  | "select"
  | "multiselect"
  | "boolean"
  | "table_9peneiras" // granulometria 9 peneiras (5/8" a #200)
  | "table_replicates" // N réplicas (média/desvio)
  | "table_log_rows" // log diário — N linhas dinâmicas, fórmula por linha (T-40.NN.5)
  | "polynomial_lookup" // lookup com regressão (FE07)
  | "formula_output"; // só-leitura — saída de fórmula

/** Severidade das inconsistências detectadas em runtime. */
export type Severidade = "erro" | "alerta" | "info";

// ----------------------------------------------------------------------------
// Option de select/multiselect
// ----------------------------------------------------------------------------

export interface CampoOption {
  readonly value: string;
  readonly label: string;
  readonly tooltip?: string;
}

// ----------------------------------------------------------------------------
// Contexto passado para as funções de validação
// ----------------------------------------------------------------------------

export interface ValidationContext {
  /** Valor atual do campo sendo validado. */
  readonly value: unknown;
  /** Todos os valores do resultado_bruto + atributos (chave → valor). */
  readonly all_values: Readonly<Record<string, unknown>>;
  /** Spec completa (para validações cross-campo). */
  readonly spec: FichaSpec;
}

// ----------------------------------------------------------------------------
// Validacao (regra de inconsistência em runtime)
// ----------------------------------------------------------------------------

export type TipoValidacao = "range" | "pattern" | "logic" | "consistency";

/**
 * Regra de validação executada em tempo real conforme o usuário digita.
 *
 * `regra` retorna `true` = passa; `false` = dispara `mensagem` com a
 * `severidade` indicada. Erros bloqueiam submit; alertas/info apenas
 * registram (painel lateral de alerts + borda na célula).
 */
export interface Validacao {
  readonly tipo: TipoValidacao;
  readonly severidade: Severidade;
  readonly mensagem: string;
  readonly regra: (ctx: ValidationContext) => boolean;
}

// ----------------------------------------------------------------------------
// Campo (atributo ou resultado_bruto)
// ----------------------------------------------------------------------------

/**
 * Declaração de um campo da ficha (header extendido ou resultado bruto).
 *
 * Aparece em duas seções do `FichaSpec`:
 *   - `atributos[]` — header família-específico (material, equipamento, etc.)
 *   - `resultado_bruto[]` — entradas do usuário que alimentam as fórmulas
 *
 * Campos `formula_output` (saída calculada) NÃO aparecem aqui — vivem em
 * `FichaSpec.formulas[]` cuja `output` referencia o nome do campo derivado.
 */
export interface Campo {
  /** Chave no jsonb (`resultado_bruto[campo.name]`). */
  readonly name: string;
  /** Rótulo visível no form. */
  readonly label: string;
  readonly tipo: TipoCampo;
  readonly unidade?: string;
  readonly required?: boolean;
  readonly default?: unknown;
  /** Tipificação rigorosa (number): */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly decimals?: number;
  /**
   * Grupo de grandeza (`_grandezas.ts`): traz o limite de BLOQUEIO (valor impossível, o
   * servidor recusa) e a faixa de AVISO (fora do usual, grava e a tela pede conferência).
   * Com `grandeza`, `min`/`max` não valem mais como bloqueio.
   */
  readonly grandeza?: string;
  /** Sobrescreve o bloqueio do grupo (exceção justificada). */
  readonly bloqueio?: Faixa;
  /** Sobrescreve a faixa de aviso do grupo (ex.: limite de especificação antigo). */
  readonly aviso?: Faixa;
  /** Regex (text): */
  readonly pattern?: string;
  /** Ajuda curta (hover, ≤120 chars). */
  readonly tooltip?: string;
  /** Ajuda longa (popover com norma + exemplo). */
  readonly tooltip_long?: string;
  readonly placeholder?: string;
  /**
   * Dado do sistema, gravado por outro controle (ex.: `fe02_ref_id` da FE04,
   * escolhido no seletor de FE02): entra no cálculo, mas a grade não o desenha
   * (T-227 S3b).
   */
  readonly oculto?: boolean;
  /** Título do grupo na grade e no laudo; sem ele vale o prefixo do `name` (`_bandas.ts`). */
  readonly banda?: string;
  /** Regras de inconsistência executadas em runtime. */
  readonly validations?: readonly Validacao[];
  /** Dropdown (select/multiselect). */
  readonly options?: readonly CampoOption[];
  /** Se `formula_output`: id da fórmula que produz este campo (CalcPopover). */
  readonly formula_ref?: string;
  /**
   * Configuração para tipos complexos (`table_9peneiras`, `table_replicates`,
   * `polynomial_lookup`). Quando presente, `calcular()` e `validar()` projetam
   * os valores nested para aliases flat via `projectTableValues()` — as
   * fórmulas continuam referenciando nomes flat (ex.: `gr_peneira_5_8`)
   * sem precisar de parser extension.
   *
   * **T-40.B Phase 2a (2026-08-03).**
   */
  readonly tableConfig?: TableConfig;
  /**
   * Configuração para `table_log_rows` (T-40.NN.5) — fichas de log
   * repetitivo (N linhas/dia, ex.: FE18 registra até 28 medições de
   * temperatura por turno). Quando presente, `calcularLinhasLog()` em
   * `_helpers.ts` avalia `LogRowColuna.formula_expr` por linha, usando
   * como contexto os próprios campos da linha **mais** `spec.atributos`
   * (constantes da ficha inteira, ex.: fator de correção do Merlin).
   */
  readonly logRowsConfig?: LogRowsConfig;
  /**
   * Trava o campo para edição — estado "travada (hachura sutil)" da grade
   * (DS §Grade, T-80). Distinto de `formula_output` (derivado por fórmula):
   * travado é um valor que o usuário NÃO digita, por 3 motivos possíveis
   * (podem coexistir no catálogo, avaliados campo a campo):
   *   1. Constante da norma — valor fixo pela especificação do ensaio.
   *   2. Origem externa — hidratado por outro módulo (projeto_dosagem,
   *      equipamento), não digitado na ficha.
   *   3. Pré-requisito — `{ ateExistir: "outro_campo" }` mantém o campo
   *      travado até `outro_campo` receber valor.
   *
   * Auditoria do catálogo Wave 1/2 (T-80, 2026-08-20): nenhum campo hoje
   * qualifica como (1) ou (2) — todo campo com `default` é um valor
   * sugerido/lookup que o técnico confirma ou sobrescreve (ex.: densidade
   * da água por temperatura medida), não uma constante imutável; campos
   * `*_referencia` (ex.: `gmb_referencia`) são referência cruzada de OUTRO
   * ensaio digitada à mão — travar hoje quebraria o fluxo real, porque não
   * existe hidratação automática ainda. Mecanismo fica pronto para o
   * próximo FE/onda que precisar de verdade.
   */
  readonly travado?: boolean | { readonly ateExistir: string };
}

// ----------------------------------------------------------------------------
// LogRowsConfig — fichas de log repetitivo (table_log_rows, T-40.NN.5)
// ----------------------------------------------------------------------------

/**
 * Coluna de uma ficha de log repetitivo.
 *
 * `formula_expr`, quando presente, é avaliada por `_safe_eval` (mesma
 * whitelist de `Formula.formula_expr`) usando como contexto os valores
 * DAQUELA LINHA + `spec.atributos` (constantes da ficha, ex.: FE24
 * `fator_correcao`). Colunas sem `formula_expr` são inputs diretos do
 * usuário.
 */
export interface LogRowColuna {
  readonly name: string;
  readonly label: string;
  readonly tipo: "text" | "number" | "time" | "date";
  readonly unidade?: string;
  readonly decimals?: number;
  /** Grupo de grandeza dos limites (coluna `number` digitada). Ver `Campo.grandeza`. */
  readonly grandeza?: string;
  readonly bloqueio?: Faixa;
  readonly aviso?: Faixa;
  /** Expressão `_safe_eval` calculada a partir da própria linha + atributos. */
  readonly formula_expr?: string;
  readonly formula_tex?: string;
  /**
   * Coluna de status contra limite: expressão que devolve o limite máximo (%) aplicável à linha, ou o texto "na"
   * quando a linha não tem limite aplicável (ex.: solo). Limite ausente/100 % → `<coluna>__sem_limite = true`.
   */
  readonly limite_expr?: string;
  readonly norma?: string;
  readonly nota?: string;
  /** Ajuda curta no cabeçalho da coluna (title). */
  readonly tooltip?: string;
}

/**
 * Configuração de um campo `table_log_rows`.
 *
 * O valor persistido (`resultado_bruto[campo.name]`) é um array de linhas
 * (`Record<string, unknown>[]`) — tamanho dinâmico, controlado pelo
 * usuário (adicionar/remover linha na UI), ao contrário de
 * `table_replicates`/`table_9peneiras` cujo shape é fixo na spec.
 */
export interface LogRowsConfig {
  readonly colunas: readonly LogRowColuna[];
  /** Limite de linhas (ex.: FE18 tipicamente até 28 registros/dia). */
  readonly maxLinhas?: number;
}

/**
 * Configuração de campos table_* (T-40.B Phase 2a).
 *
 * Determina:
 *   - Quais rows/cols a tabela tem (renderização UI + iteration na projection)
 *   - Padrão de alias para projection (transparente para fórmulas)
 *   - Valor semântico de cada row (para UI dedicada)
 */
export interface TableConfig {
  /**
   * Linhas da tabela.
   * - `table_9peneiras`: ["5_8", "1_2", "3_8", "4", "10", "40", "80", "100", "200"]
   * - `table_replicates`: ["estabilidade", "fluxo", "massa_ar", "massa_submersa"]
   */
  readonly rows: readonly string[];
  /**
   * Colunas da tabela.
   * - `table_9peneiras`: não usa (cada row é 1 valor)
   * - `table_replicates`: ["cp1", "cp2", "cp3"]
   */
  readonly cols?: readonly string[];
  /**
   * Prefixo do alias flat. Para `table_9peneiras` com prefix `gr_peneira` e
   * row `5_8`, o alias é `gr_peneira_5_8`. Para `table_replicates` com prefix
   * `ms`, col `cp1` e row `estabilidade`, o alias é `ms_cp1_estabilidade`.
   */
  readonly aliasPrefix: string;
  /**
   * Padrão de nomenclatura do alias (default: derivado do tipo).
   * - `table_9peneiras`: `{prefix}_{row}` (1D)
   * - `table_replicates`: `{prefix}_{col}_{row}` (2D, col primeiro)
   */
  readonly aliasPattern?: "1d_row" | "2d_col_row";
  /** Rótulo legível de cada linha (`rows`), com unidade; a grade, o Excel e o laudo usam em vez do código. */
  readonly rowLabels?: Readonly<Record<string, string>>;
  /** Rótulo legível de cada coluna (`cols`); sem ele, a grade e o Excel mostram o código em maiúsculas. */
  readonly colLabels?: Readonly<Record<string, string>>;
  /** `table_replicates`: oculta a coluna "Média" (colunas que não são réplicas, ex.: retido × faixa da FE09). */
  readonly semMedia?: boolean;
  /**
   * Campo aninhado de onde extrair o valor (default por tipo):
   * - `table_9peneiras`: `retida_acumulada`
   * - `table_replicates`: `values`
   */
  readonly sourceField?: string;
  /** Grupo de grandeza padrão das células digitáveis da tabela. */
  readonly grandeza?: string;
  /** Grupo por célula: chave `"<col>.<row>"` (`table_replicates`); vence `grandeza`. */
  readonly grandezas?: Readonly<Record<string, string>>;
}

// ----------------------------------------------------------------------------
// Fórmula (cálculo derivado)
// ----------------------------------------------------------------------------

/**
 * Fórmula matemática da ficha.
 *
 * `formula_expr` é avaliada por `_safe_eval.ts` (parser Pratt custom com
 * allowlist — sem `eval`/`Function`/`globalThis`). Sintaxe suportada:
 *   - números, identificadores `[A-Za-z_]\w*`
 *   - operadores `+ - * / % ** > < >= <= == != && || ! ?:`
 *   - funções whitelist: `abs, round, floor, ceil, min, max, sqrt, pow, avg,
 *     sum, stddev_pop, stddev_sample, log10, interp`
 *
 * `formula_tex` é a versão LaTeX para `CalcPopover` (renderizada como texto
 * monoespaço neste slice T-40.0; KaTeX rendering fica para T-40.B).
 *
 * `vars` lista as variáveis referenciadas (chaves em `resultado_bruto` ou
 * `atributos`). Usado para documentação + para resolver valores na execução.
 */
export interface Formula {
  readonly id: string;
  /** Nome do campo que esta fórmula produz (`resultado_calc[output]`). */
  readonly output: string;
  /** Rótulo legível da saída (Excel e laudo PDF mostram este texto, não o nome técnico). Opcional. */
  readonly label?: string;
  /** Máximo de casas decimais no Resumo da tela (só exibição; o valor gravado não muda). Sem ele, 4. */
  readonly decimals?: number;
  /** LaTeX para CalcPopover (opcional — fórmulas derivadas/estatísticas podem omitir). */
  readonly formula_tex?: string;
  /** Expressão JS-safe avaliada por _safe_eval. */
  readonly formula_expr: string;
  readonly vars: readonly { readonly campo: string; readonly descricao: string }[];
  readonly norma?: string;
  readonly nota?: string;
}

// ----------------------------------------------------------------------------
// Variante (FE20 — 10 abas por faixa)
// ----------------------------------------------------------------------------

/**
 * Variante de uma FE (ex.: FE20 tem 10 faixas granulométricas).
 *
 * `overrides` sobrepõe parcialmente `atributos`, `resultado_bruto` e/ou
 * `formulas` do `FichaSpec` base. Implementação simples via spread para
 * manter o shape final do catálogo previsível.
 */
export interface FichaSpecVariante {
  readonly code: string;
  readonly label: string;
  readonly overrides: Partial<
    Pick<FichaSpec, "atributos" | "resultado_bruto" | "formulas">
  >;
}

// ----------------------------------------------------------------------------
// Aba (T-40.B Phase 2b — Tabs nativas para specs multi-seção)
// ----------------------------------------------------------------------------

/**
 * Aba declarada em `FichaSpec.abas` para specs com múltiplas seções paralelas
 * (ex.: FE02 tem Compactação + ISC/CBR/Expansão como 2 abas distintas).
 *
 * Quando `abas` é undefined, `GradeFicha` renderiza em painel único (legacy).
 * Quando definida, envolve o conteúdo em `<Tabs>` (Radix) e filtra campos por aba.
 *
 * **Filtragem é no nível de campo (não banda):** bandas cujos campos cruzam
 * fronteiras de aba renderizam parcialmente em cada aba (slice por campo).
 * Preserva o modelo mental Excel — agrupamentos visuais são cosmeticamente
 * independentes da segmentação estrutural por aba.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.2.
 *
 * **T-40.B Phase 2b (2026-08-04).**
 */
export interface AbaConfig {
  /** Identificador único dentro da FE (ex.: "compactacao", "isc_cbr_expansao"). */
  readonly id: string;
  /** Rótulo visível no Tab trigger (pt-BR, ex.: "Compactação"). */
  readonly label: string;
  /**
   * Lista de `Campo.name` que pertencem a esta aba. Atributos + resultado_bruto
   * + campos de tabela são filtrados por este conjunto.
   */
  readonly campos: readonly string[];
}

// ----------------------------------------------------------------------------
// FichaSpec (especificação completa de uma FE)
// ----------------------------------------------------------------------------

/**
 * Especificação canônica de uma Ficha de Ensaio.
 *
 * Cada arquivo `FE<NN>_<slug>.ts` exporta uma constante deste tipo. O
 * `index.ts` constrói um mapa `fe_code → FichaSpec` que a UI consulta
 * (via `getSpec(fe_code, variante?)` em `_helpers.ts`) para gerar o
 * formulário dinâmico, o schema zod, e os outputs calculados.
 *
 * `regras_r` liga ao motor de regras R1-R44 (spec Módulo 5 §3) — referência
 * declarativa; o motor vive em `lib/domain/regras_r/` (T-futuro).
 */
export interface FichaSpec {
  /** Código canônico da FE (ex.: 'FE17'). Pattern regex `^FE[0-9]{2}$`. */
  readonly fe_code: string;
  readonly familia: EnsaioFamilia;
  readonly titulo: string;
  readonly norma_principal: string;
  readonly descricao_brief: string;
  /** Regras R-* que esta FE dispara (motor declarativo — T-futuro). */
  readonly regras_r: readonly string[];
  /** Header família-específico (estende o header comum da tabela). */
  readonly atributos: readonly Campo[];
  /** Entradas do usuário que alimentam as fórmulas. */
  readonly resultado_bruto: readonly Campo[];
  /** Saídas calculadas. */
  readonly formulas: readonly Formula[];
  /** Variantes opcionais (ex.: FE20 tem 10 faixas). */
  readonly variantes?: readonly FichaSpecVariante[];
  /**
   * Abas opcionais — quando definida, `GradeFicha` envolve o conteúdo em
   * `<Tabs>` (Radix) e filtra campos por aba ativa. Specs sem `abas`
   * permanecem em painel único (legacy backward-compatible).
   *
   * **T-40.B Phase 2b (2026-08-04).**
   */
  readonly abas?: readonly AbaConfig[];
  /**
   * Lista de `formula.output` names destacados na sidebar direita
   * (`GradeSidebar`). Quando undefined OU vazio, sidebar não renderiza.
   *
   * **T-40.B Phase 2b (2026-08-04).**
   */
  readonly outputs_principais?: readonly string[];
  /**
   * Ao VALIDAR (rascunho segue livre), exige ao menos um grupo completo. Cada grupo é uma lista de
   * campos de `resultado_bruto`: número = preenchido; tabela de registros = ao menos uma linha com
   * todas as colunas de entrada preenchidas. Os demais grupos continuam opcionais.
   */
  readonly gruposCompletos?: {
    /** Nome do que falta, na lista de campos faltantes. */
    readonly rotulo: string;
    /** Frase completa quando é a única coisa que falta ("Para validar, preencha ..."). */
    readonly mensagem: string;
    readonly grupos: readonly (readonly string[])[];
  };
}

// ----------------------------------------------------------------------------
// Resultado de validação
// ----------------------------------------------------------------------------

/**
 * Inconsistência detectada em runtime. A UI exibe no painel lateral de
 * alerts e aplica borda colorida na célula correspondente.
 */
export interface Inconsistencia {
  readonly campo: string;
  readonly severidade: Severidade;
  readonly mensagem: string;
}
