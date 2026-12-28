/**
 * Agregação client-side das camadas ANALÍTICAS do /mapas (T-155/T-156/T-157).
 *
 * Puro e sem Supabase — os pontos brutos já vieram do servidor
 * (`loadCamadasAnaliticas`); aqui só se filtra pelo range temporal global e
 * se agrega por bolha (contagem/soma) ou ponto de calor. Roda a cada mudança
 * do filtro (`useMemo` em MapaCamadas), não a cada keystroke no servidor.
 */

import { formatDecimal } from "@/lib/domain/format";
import type {
  CamadaNcId,
  FiltroTemporal,
  PontoAplicacao,
  PontoBolha,
  PontoCalor,
  PontoEnsaio,
  PontoNc,
  PontoNfe,
  PontoProducaoEtapa,
  PontoProducaoUsina,
  PontoRap,
} from "./types";

/**
 * Comparação léxica ISO (`yyyy-mm-dd`). Campos timestamptz (`criado_em`,
 * `ensaio.data`) chegam como "2026-07-15T10:30:00+00:00" — sem o slice, a
 * string mais longa compararia maior que qualquer fim "2026-07-15" e o dia
 * inteiro seria excluído. O slice extrai a data em UTC (SP fica 3h atrás:
 * evento 15/07 22:00 -03 vira "2026-07-16") — caso marginal aceitável para
 * um filtro gerencial; camadas `date` puras não são afetadas.
 */
function dentroDoFiltro(data: string, filtro: FiltroTemporal): boolean {
  const dia = data.slice(0, 10);
  if (filtro.inicio && dia < filtro.inicio) return false;
  if (filtro.fim && dia > filtro.fim) return false;
  return true;
}

function plural(n: number, singular: string, pluralStr: string): string {
  return `${n} ${n === 1 ? singular : pluralStr}`;
}

interface AcumuladorUsina {
  usinaNome: string;
  latitude: number;
  longitude: number;
  total: number;
  lotes: number;
}

export function agregarProducaoPorUsina(
  pontos: readonly PontoProducaoUsina[],
  filtro: FiltroTemporal
): PontoBolha[] {
  const porUsina = new Map<string, AcumuladorUsina>();

  for (const p of pontos) {
    if (!dentroDoFiltro(p.dataUsinagem, filtro)) continue;
    const atual = porUsina.get(p.usinaId);
    if (atual) {
      atual.total += p.quantidadeT;
      atual.lotes += 1;
    } else {
      porUsina.set(p.usinaId, {
        usinaNome: p.usinaNome,
        latitude: p.latitude,
        longitude: p.longitude,
        total: p.quantidadeT,
        lotes: 1,
      });
    }
  }

  return Array.from(porUsina.entries()).map(([usinaId, agg]) => ({
    id: usinaId,
    label: agg.usinaNome,
    detalhe: `${formatDecimal(agg.total, 1)} t · ${plural(agg.lotes, "lote", "lotes")}`,
    latitude: agg.latitude,
    longitude: agg.longitude,
    valor: agg.total,
    href: `/usinas/${usinaId}`,
  }));
}

interface AcumuladorPonto {
  label: string;
  latitude: number;
  longitude: number;
  total: number;
  eventos: number;
}

/**
 * Núcleo comum das bolhas de CONTAGEM por obra (NCs) — 1 bolha por obra,
 * `valor` = nº de NCs. Visibilidade limitada pela RLS de `tarefa` (a mais
 * restritiva do app: criador/admin/gestor/atribuído) — consistente com o
 * resto do app.
 */
const NC_TEXTO: Record<CamadaNcId, [um: string, varios: string]> = {
  ncs_tratamento: ["NC em tratamento", "NCs em tratamento"],
  ncs_encerradas: ["NC encerrada", "NCs encerradas"],
  ncs_canceladas: ["NC cancelada", "NCs canceladas"],
};

export function agregarNcsPorObra(
  pontos: readonly PontoNc[],
  filtro: FiltroTemporal,
  camada: CamadaNcId
): PontoBolha[] {
  const porObra = new Map<string, AcumuladorPonto>();
  for (const p of pontos) {
    if (!dentroDoFiltro(p.criadoEm, filtro)) continue;
    const atual = porObra.get(p.obraId);
    if (atual) {
      atual.total += 1;
    } else {
      porObra.set(p.obraId, {
        label: p.obraNome,
        latitude: p.latitude,
        longitude: p.longitude,
        total: 1,
        eventos: 0,
      });
    }
  }
  return Array.from(porObra.entries()).map(([obraId, agg]) => ({
    id: obraId,
    label: agg.label,
    detalhe: plural(agg.total, ...NC_TEXTO[camada]),
    latitude: agg.latitude,
    longitude: agg.longitude,
    valor: agg.total,
    href: null,
  }));
}

/** Bolha de volume de RAP fresado por pátio — `valor` = Σ volume_m3. */
export function agregarRapPorPatio(
  pontos: readonly PontoRap[],
  filtro: FiltroTemporal
): PontoBolha[] {
  const porPatio = new Map<string, AcumuladorPonto>();
  for (const p of pontos) {
    if (!dentroDoFiltro(p.data, filtro)) continue;
    const atual = porPatio.get(p.patioId);
    if (atual) {
      atual.total += p.volumeM3;
      atual.eventos += 1;
    } else {
      porPatio.set(p.patioId, {
        label: p.patioNome,
        latitude: p.latitude,
        longitude: p.longitude,
        total: p.volumeM3,
        eventos: 1,
      });
    }
  }
  return Array.from(porPatio.entries()).map(([patioId, agg]) => ({
    id: patioId,
    label: agg.label,
    detalhe: `${formatDecimal(agg.total, 1)} m³ · ${plural(agg.eventos, "registro", "registros")}`,
    latitude: agg.latitude,
    longitude: agg.longitude,
    valor: agg.total,
    href: null,
  }));
}

/** Bolha de recebimento de insumos (NF-e de ligante) por usina — `valor` = Σ quantidade_t. */
export function agregarNfePorUsina(
  pontos: readonly PontoNfe[],
  filtro: FiltroTemporal
): PontoBolha[] {
  const porUsina = new Map<string, AcumuladorPonto>();
  for (const p of pontos) {
    if (!dentroDoFiltro(p.dataNf, filtro)) continue;
    const atual = porUsina.get(p.usinaId);
    if (atual) {
      atual.total += p.quantidadeT;
      atual.eventos += 1;
    } else {
      porUsina.set(p.usinaId, {
        label: p.usinaNome,
        latitude: p.latitude,
        longitude: p.longitude,
        total: p.quantidadeT,
        eventos: 1,
      });
    }
  }
  return Array.from(porUsina.entries()).map(([usinaId, agg]) => ({
    id: usinaId,
    label: agg.label,
    detalhe: `${formatDecimal(agg.total, 1)} t · ${plural(agg.eventos, "NF-e", "NF-e")}`,
    latitude: agg.latitude,
    longitude: agg.longitude,
    valor: agg.total,
    href: `/usinas/${usinaId}`,
  }));
}

/** Bolha de ensaios por laboratório — `valor` = contagem de ensaios. */
export function agregarEnsaiosPorLaboratorio(
  pontos: readonly PontoEnsaio[],
  filtro: FiltroTemporal
): PontoBolha[] {
  const porLab = new Map<string, AcumuladorPonto>();
  for (const p of pontos) {
    if (!dentroDoFiltro(p.data, filtro)) continue;
    const atual = porLab.get(p.laboratorioId);
    if (atual) {
      atual.total += 1;
    } else {
      porLab.set(p.laboratorioId, {
        label: p.laboratorioNome,
        latitude: p.latitude,
        longitude: p.longitude,
        total: 1,
        eventos: 0,
      });
    }
  }
  return Array.from(porLab.entries()).map(([labId, agg]) => ({
    id: labId,
    label: agg.label,
    detalhe: plural(agg.total, "ensaio", "ensaios"),
    latitude: agg.latitude,
    longitude: agg.longitude,
    valor: agg.total,
    href: `/laboratorios/${labId}`,
  }));
}

/** Calor de aplicação de massa — peso = quantidade_t (decisão T-156: tonelagem pondera a densidade). */
export function agregarAplicacaoCalor(
  pontos: readonly PontoAplicacao[],
  filtro: FiltroTemporal
): PontoCalor[] {
  const saida: PontoCalor[] = [];
  for (const p of pontos) {
    if (!dentroDoFiltro(p.dataAplicacao, filtro)) continue;
    saida.push({
      id: p.id,
      latitude: p.latitude,
      longitude: p.longitude,
      peso: p.quantidadeT,
    });
  }
  return saida;
}

/** Calor de produção por empreiteira — peso = 1 por etapa (decisão T-157: contagem de etapas). */
export function agregarProducaoEmpreiteiraCalor(
  pontos: readonly PontoProducaoEtapa[],
  filtro: FiltroTemporal
): PontoCalor[] {
  const saida: PontoCalor[] = [];
  for (const p of pontos) {
    if (!dentroDoFiltro(p.mesReferencia, filtro)) continue;
    saida.push({ id: p.id, latitude: p.latitude, longitude: p.longitude, peso: 1 });
  }
  return saida;
}

/** Ordem de exibição das unidades no resumo do chip (t primeiro — leitura gerencial). */
const ORDEM_UNIDADES = ["t", "m3", "m2", "ml"] as const;

const ROTULO_UNIDADE: Record<string, string> = { t: "t", m3: "m³", m2: "m²", ml: "ml" };

/**
 * Resumo do período filtrado para o chip da camada de produção por
 * empreiteira (decisão T-157: "2,4 t · 350,0 m³ · 8 etapas" — formatDecimal
 * fixo em 1 casa, como o resto do app). Retorna null quando nenhuma etapa
 * cai no filtro (chip mostra só o label).
 */
export function resumirUnidades(
  pontos: readonly PontoProducaoEtapa[],
  filtro: FiltroTemporal
): string | null {
  const porUnidade = new Map<string, number>();
  let etapas = 0;
  for (const p of pontos) {
    if (!dentroDoFiltro(p.mesReferencia, filtro)) continue;
    etapas += 1;
    porUnidade.set(p.unidade, (porUnidade.get(p.unidade) ?? 0) + p.quantidade);
  }
  if (etapas === 0) return null;

  const partes = ORDEM_UNIDADES.filter((u) => porUnidade.has(u)).map(
    (u) => `${formatDecimal(porUnidade.get(u) as number, 1)} ${ROTULO_UNIDADE[u]}`
  );
  partes.push(plural(etapas, "etapa", "etapas"));
  return partes.join(" · ");
}
