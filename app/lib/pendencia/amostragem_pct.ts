import { ENSAIO_CATALOGO } from "@/lib/domain/ensaio_catalogo";
import { inferFamiliaFromTipoLigante } from "./catalogo_ensaio_obrigatorio";
import type { PlanoControleRow } from "@/lib/plano_controle/schema";
import type { NfeListRow } from "@/lib/nfe/schema";
import type { LoteListRow } from "@/lib/lote/schema";
import type { EnsaioListRow } from "@/lib/ensaio/schema";
import type { EnsaioFamilia, EnsaioEtapa } from "@/lib/ensaio/status";
import type { PendenciaRow, PendenciaOrigemTipo } from "./schema";

/**
 * Fase 3 (plano dos 5 módulos) — gatilho de amostragem por PCT.
 *
 * Decisão (rodada de perguntas 2026-08-21/22): o "gatilho automático de
 * ensaio no recebimento/produção" **estende o mecanismo já existente**
 * (`computeAmarracoes`, T-24.B — pendência computada, sem persistência,
 * exige clique em "Delegar" pelo usuário) em vez de criar tarefa 100%
 * automática. A diferença desta 6ª origem para a amarração (T-24.B) é que
 * amarração é por-lote-individual (ensaio obrigatório em CADA lote);
 * amostragem-PCT é por-LOTE-DE-VOLUME-ACUMULADO (a regra real de amostragem é
 * "32 exemplares a cada 5.000 m²", não "1 por lote").
 *
 * **PCT gateia a frequência** (decisão explícita, opção mais robusta):
 * acumula quantidade (t) ou contagem de eventos desde o ÚLTIMO ensaio do
 * tipo exigido por aquele `fe_code`, e só emite pendência quando o
 * threshold da regra é cruzado. Sem tabela de contador nova — o acumulado
 * é recalculado a cada leitura (mesmo espírito "sem persistência,
 * recomputa sempre" de `computeAmarracoes`), somando entidades cujo
 * `criado_em` é posterior ao último ensaio já registrado daquele tipo.
 *
 * **Limitação deliberada desta fatia:** só `frequencia_unidade === 't'`
 * (toneladas) é computável hoje — `quantidade_t`/`quantidade_usinada_t`
 * são os únicos campos de quantidade já disponíveis nas listagens de
 * NF-e/Lote. Regras PCT em `m2`/`m3`/`dia` não têm fonte de dado
 * acumulável ainda (área de aplicação, volume, ou data de referência) —
 * ficam sem pendência computada (conservador: sem dado → sem pendência,
 * mesmo racional de `getEnsaiosObrigatorios` retornando `null`), até uma
 * fatia futura ligar essas fontes (`aplicacao_cbuq.area_m2`, etc.).
 * `quantidade_fixa` (contagem, ex. "32 exemplares") é sempre computável —
 * conta ocorrências de NF-e/lote, não depende de unidade.
 *
 * **Origem do dado (recebimento vs produção):** o `familia` resolvido do
 * `fe_code` (via `ENSAIO_CATALOGO`) decide a fonte — `ligantes` acumula a
 * partir de NF-e (`quantidade_t`, matched por `inferFamiliaFromTipoLigante
 * (nfe.ligante_nome)`); qualquer outra família acumula a partir de Lote
 * (`quantidade_usinada_t`, matched por `tipo_ligante`, `status !==
 * 'rascunho'`). Reusa a MESMA heurística de `catalogo_ensaio_obrigatorio.ts`
 * — não inventa uma segunda forma de inferir família.
 */

const ORIGEM_AMOSTRAGEM: PendenciaOrigemTipo = "amostragem";

interface FeCatalogInfo {
  familia: EnsaioFamilia;
  etapa: EnsaioEtapa;
  tipos: readonly string[];
}

/** Resolve família/etapa/tipos a partir do fe_code via ENSAIO_CATALOGO. */
function resolveFeCatalogInfo(feCode: string): FeCatalogInfo | null {
  const entries = ENSAIO_CATALOGO.filter((e) => e.fe_codes.includes(feCode));
  if (entries.length === 0) return null;
  return {
    familia: entries[0].familia,
    etapa: entries[0].etapa,
    tipos: [...new Set(entries.map((e) => e.tipo_slug))],
  };
}

/** Data (ISO) do ensaio mais recente que satisfaz (familia, etapa, tipo ∈ tipos). */
function lastEnsaioDate(
  ensaios: readonly EnsaioListRow[],
  info: FeCatalogInfo
): string | null {
  const tiposLower = info.tipos.map((t) => t.toLowerCase());
  let latest: string | null = null;
  for (const e of ensaios) {
    if (e.familia !== info.familia || e.etapa !== info.etapa) continue;
    if (!tiposLower.includes(e.tipo.trim().toLowerCase())) continue;
    if (latest === null || e.data > latest) latest = e.data;
  }
  return latest;
}

/**
 * Computa pendências de amostragem por PCT — 6ª origem (Fase 3).
 *
 * `planos` deve vir já resolvido pela cascata tenant→obra (1 regra efetiva
 * por fe_code — ver `listPlanoControleEfetivo` em `lib/plano_controle/queries.ts`).
 */
export function computeAmostragemPendente(
  planos: readonly PlanoControleRow[],
  nfes: readonly NfeListRow[],
  lotes: readonly LoteListRow[],
  ensaios: readonly EnsaioListRow[]
): PendenciaRow[] {
  const rows: PendenciaRow[] = [];

  for (const plano of planos) {
    const info = resolveFeCatalogInfo(plano.fe_code);
    if (!info) continue; // fe_code sem regra de catálogo conhecida — não inventa requisito

    const desde = lastEnsaioDate(ensaios, info);
    const ehLigante = info.familia === "ligantes";

    const qualificadosNfe = ehLigante ? nfes.filter((n) => qualificaNfe(n, info.familia, desde)) : [];
    const qualificadosLote = !ehLigante ? lotes.filter((l) => qualificaLote(l, info.familia, desde)) : [];
    const ultimaData = maxCriadoEm(qualificadosNfe, qualificadosLote);

    if (plano.quantidade_fixa != null) {
      const count = ehLigante ? qualificadosNfe.length : qualificadosLote.length;
      if (count >= plano.quantidade_fixa && ultimaData) {
        rows.push(
          toPendenciaAmostragem(
            plano,
            info,
            `${count} ${ehLigante ? "NF-e(s)" : "lote(s)"} acumulado(s)`,
            plano.quantidade_fixa,
            ultimaData
          )
        );
      }
      continue;
    }

    // frequencia_valor + frequencia_unidade — só 't' é computável nesta fatia.
    if (plano.frequencia_valor != null && plano.frequencia_unidade === "t") {
      const total = ehLigante
        ? qualificadosNfe.reduce((acc, n) => acc + Number(n.quantidade_t), 0)
        : qualificadosLote.reduce((acc, l) => acc + Number(l.quantidade_usinada_t), 0);
      if (total >= plano.frequencia_valor && ultimaData) {
        rows.push(
          toPendenciaAmostragem(
            plano,
            info,
            `${total.toFixed(2)} t acumuladas`,
            plano.frequencia_valor,
            ultimaData,
            plano.frequencia_unidade
          )
        );
      }
    }
    // frequencia_unidade em m2/m3/dia: sem fonte de dado acumulável ainda — skip conservador.
  }

  return rows;
}

/** Data mais recente entre as entidades qualificadas — usado como `criado_em` (determinístico, sem `new Date()`). */
function maxCriadoEm(nfes: readonly NfeListRow[], lotes: readonly LoteListRow[]): string | null {
  const datas = [...nfes.map((n) => n.criado_em), ...lotes.map((l) => l.criado_em)];
  if (datas.length === 0) return null;
  return datas.reduce((max, d) => (d > max ? d : max));
}

function qualificaNfe(n: NfeListRow, familia: EnsaioFamilia, desde: string | null): boolean {
  if (inferFamiliaFromTipoLigante(n.ligante_nome) !== familia) return false;
  if (desde !== null && n.criado_em <= desde) return false;
  return true;
}

function qualificaLote(l: LoteListRow, familia: EnsaioFamilia, desde: string | null): boolean {
  if (l.status === "rascunho") return false;
  if (inferFamiliaFromTipoLigante(l.tipo_ligante) !== familia) return false;
  if (desde !== null && l.criado_em <= desde) return false;
  return true;
}

/**
 * `id` estável por (fe_code, obra_id) — React key + idempotência entre
 * reruns (não duplica se recomputado com os mesmos dados de entrada).
 * `criado_em` = data do evento mais recente que completou o acumulado
 * (determinístico — nunca `new Date()`, para a função ficar pura/testável).
 */
function toPendenciaAmostragem(
  plano: PlanoControleRow,
  info: FeCatalogInfo,
  acumuladoLabel: string,
  limite: number,
  criadoEm: string,
  unidade?: string
): PendenciaRow {
  return {
    id: `pct__${plano.fe_code}__${plano.obra_id ?? "default"}`,
    origem_tipo: ORIGEM_AMOSTRAGEM,
    titulo: plano.fe_code,
    motivo: `Amostragem devida (${info.tipos.join(", ")}) — ${acumuladoLabel}, limite PCT ${limite}${unidade ? ` ${unidade}` : ""}`,
    status_origem: "amostragem_devida",
    badge_status: "atencao",
    criado_em: criadoEm,
    href: "/ensaios",
  };
}
