/**
 * Catálogo de ensaios obrigatórios por (familia, etapa) — T-24.B.
 *
 * Esta é a 5ª origem de pendências: "Lote X (CBUQ) foi criado mas está
 * faltando ensaio obrigatório Y". A pendência é COMPUTADA on-the-fly em
 * `queries.ts::computeAmarracoes` — não há persistência em DB. Desaparece
 * automaticamente quando o ensaio vinculado é inserido.
 *
 * **Escopo (8 FEs com regra):** Wave 1 crítico FE20, FE22, FE19, FE34, FE02, FE17
 * + concreto FE07, FE08 (T-67); FE33 está no catálogo mas não gera regra (ver abaixo).
 * Demais FEs (Wave 2/3/4 — 19 fichas restantes) ficam para T-40, que
 * entregará `lib/domain/ficha_catalogo/` com specs completas (fórmulas,
 * campos, variantes). A assinatura `getEnsaiosObrigatorios(familia, etapa)`
 * é preservada — substituição drop-in.
 *
 * **Source-of-truth (T-25+):** os tipos e fe_codes destes regras são agora
 * **derivados** de `lib/domain/ensaio_catalogo.ts` (catálogo canônico Wave 1
 * com 11 entries / 9 FEs + metadados de norma/unidade). Este arquivo mantém
 * a interface canônica `(familia, etapa) → regra` consumida por
 * `queries.ts::computeAmarracoes`, mas os arrays `tipos`/`fe_codes` não são
 * mais literais — agrupam-se a partir do catálogo. Testes T-24.B
 * (`catalogo_ensaio_obrigatorio.test.ts`) são o regression gate: devem
 * permanecer verdes sem edição porque a ordem de inserção do catálogo
 * reproduz os arrays canônicos.
 *
 * **Controle de processo (T-187):** entries com `obrigatorio_lote: false` (FE33,
 * densímetro) são ignoradas na derivação — não geram pendência de lote; a
 * aceitação é pelo testemunho (FE22), política do cliente, asfalto 14.
 *
 * Autoridade para os tipos de ensaio:
 *   - `ensaio.tipo` é TEXT livre no DB (migration 0006) — não enum PG.
 *   - Os strings ("teor_de_ligante", "compactacao_isc_cbr", etc.) são
 *     convenção do catálogo canônico (`lib/domain/ensaio_catalogo.ts`);
 *     quando o usuário cadastra ensaios manualmente, o form
 *     (`EnsaioFormPanel`) aceita qualquer string (datalist com free-text
 *     fallback — T-25+). O match para resolução de pendência é por
 *     igualdade case-insensitive após normalização (lower + trim).
 *
 * Autoridade para familias/etapas:
 *   - `lib/ensaio/status.ts` (ENSAIO_FAMILIAS, ENSAIO_ETAPAS).
 *
 * `fe_codes` em cada regra é para rastreabilidade — aparece no `motivo` da
 * PendenciaRow para o usuário saber qual norma contratosual está por trás.
 */

import type { EnsaioEtapa, EnsaioFamilia } from "@/lib/ensaio/status";
import { ENSAIO_CATALOGO } from "@/lib/domain/ensaio_catalogo";

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/**
 * Regra de ensaios obrigatórios para um par (familia, etapa).
 *
 * `tipas` é o array de tipos de ensaio exigidos — cada um gera UMA pendência
 * se ausente no lote. A ordem é estável (alfabética ou por relevância) para
 * que os testes não fludem.
 */
export interface EnsaiosObrigatoriosRule {
  familia: EnsaioFamilia;
  etapa: EnsaioEtapa;
  /** Tipos de ensaio obrigatórios — chaves para match com `ensaio.tipo`. */
  tipos: readonly string[];
  /** Códigos FE de origem (rastreabilidade contratual). */
  fe_codes: readonly string[];
}

// ----------------------------------------------------------------------------
// Catálogo (6 regras / 8 FEs) — derivado de ensaio_catalogo.ts
// ----------------------------------------------------------------------------

/**
 * Deriva as regras `(familia, etapa) → {tipos, fe_codes}` a partir do
 * catálogo canônico (`ensaio_catalogo.ts`).
 *
 * Agrupa por (familia, etapa) preservando a ordem de inserção do catálogo
 * — esta ordem é o que mantém os testes T-24B verdes (`.toEqual([...])`
 * com igualdade exata e ordenada). `tipos` descarta duplicatas (mesmo
 * slug aparecendo em 2 entries do mesmo par — não acontece hoje mas é
 * defesa). `fe_codes` faz union (Set) mantendo a ordem de primeira
 * aparição.
 */
function deriveRegras(): readonly EnsaiosObrigatoriosRule[] {
  const groups = new Map<string, EnsaiosObrigatoriosRule>();
  for (const entry of ENSAIO_CATALOGO) {
    // Controle de processo (ex.: FE33) não gera pendência de lote — T-187.
    if (entry.obrigatorio_lote === false) continue;
    const key = `${entry.familia}|${entry.etapa}`;
    const existing = groups.get(key);
    if (existing) {
      if (!existing.tipos.includes(entry.tipo_slug)) {
        existing.tipos = [...existing.tipos, entry.tipo_slug];
      }
      for (const c of entry.fe_codes) {
        if (!existing.fe_codes.includes(c)) {
          existing.fe_codes = [...existing.fe_codes, c];
        }
      }
    } else {
      groups.set(key, {
        familia: entry.familia,
        etapa: entry.etapa,
        tipos: [entry.tipo_slug],
        fe_codes: [...entry.fe_codes],
      });
    }
  }
  return [...groups.values()];
}

export const REGRA_ENSAIOS_OBRIGATORIOS: readonly EnsaiosObrigatoriosRule[] =
  deriveRegras();

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

/**
 * Retorna a regra de ensaios obrigatórios para (familia, etapa), ou `null`
 * se não houver regra cadastrada. Comportamento conservativo: par sem regra
 * → não gera pendência (não inventa requisito).
 */
export function getEnsaiosObrigatorios(
  familia: EnsaioFamilia,
  etapa: EnsaioEtapa
): EnsaiosObrigatoriosRule | null {
  return (
    REGRA_ENSAIOS_OBRIGATORIOS.find(
      (r) => r.familia === familia && r.etapa === etapa
    ) ?? null
  );
}

/**
 * Lista de etapas que têm regra para uma familia — usado por
 * `computeAmarracoes` para iterar apenas etapas relevantes em vez de varrer
 * todas as 3. Para misturas_asfalticas retorna [usinagem, aplicacao,
 * laboratorio]; para ligantes retorna [laboratorio]; etc.
 */
export function etapasComRegraPara(familia: EnsaioFamilia): EnsaioEtapa[] {
  return REGRA_ENSAIOS_OBRIGATORIOS.filter((r) => r.familia === familia).map(
    (r) => r.etapa
  );
}

// ----------------------------------------------------------------------------
// Inferência de familia via `tipo_ligante` (projeto_dosagem)
// ----------------------------------------------------------------------------

/**
 * Inferência heurística e case-insensitive de `EnsaioFamilia` a partir do
 * campo `tipo_ligante` do projeto_dosagem (que é texto livre no DB).
 *
 * `LoteListRow.tipo_ligante` carrega strings como "CBUQ IV", "CAP 50/70",
 * "Emulsão RR-1C", "Solo arenoso", etc. Sem match → `null` (sem regra →
 * sem pendência — comportamento conservativo).
 *
 * **Por que heurística e não enum:** `tipo_ligante` é TEXT livre hoje; só
 * será normalizado para enum em T-30+ (quando houver catálogo de dosagens).
 * Enquanto isso, matches por substring são o caminho mais simples.
 *
 * Ordem das checagens importa: "mistura asfáltica" é checada antes de
 * "ligante" porque strings como "Mistura Asfáltica a Quente" carregam
 * "asfált" mas NÃO devem cair em `ligantes`.
 */
export function inferFamiliaFromTipoLigante(
  tipo: string | null | undefined
): EnsaioFamilia | null {
  if (!tipo) return null;
  const s = tipo.trim().toLowerCase();
  if (!s) return null;

  // Concreto portland — checar antes de solos (concreto tem "solo" às vezes?)
  if (s.includes("concreto")) return "concreto_portland";

  // Misturas asfálticas — checar antes de ligantes
  if (
    s.includes("cbuq") ||
    s.includes("mistura asfált") ||
    s.includes("mistura asfalt") ||
    s.includes("microrrevestimento") ||
    s.includes("pmq") ||
    s.includes("mra")
  ) {
    return "misturas_asfalticas";
  }

  // Ligantes — CAP, emulsões, asfalto-borracha, polímeros
  if (
    s.includes("cap") ||
    s.includes("ligante") ||
    s.includes("emulsão") ||
    s.includes("emulsao") ||
    s.includes("asfalto-borracha") ||
    s.includes("asfalto borracha") ||
    s.includes("polímero") ||
    s.includes("polimero") ||
    s.includes("asfalto")
  ) {
    return "ligantes";
  }

  // Solos / agregados
  if (
    s.includes("solo") ||
    s.includes("agregado") ||
    s.includes("brita") ||
    s.includes("areia") ||
    s.includes("brita") ||
    s.includes("pedra")
  ) {
    return "solos_agregados";
  }

  return null;
}
