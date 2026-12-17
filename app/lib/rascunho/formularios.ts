/**
 * O que cada um dos três formulários guarda no rascunho (lista branca) e como um rascunho guardado volta ao
 * formulário: valor que não cabe mais (opção que deixou de existir, tipo errado) é ignorado campo a campo.
 * Nunca entram: foto, arquivo, senha, localização capturada nem campo calculado (ver `campos.ts`).
 */
import { COMPONENTE_CLASSES, MISTURA_TIPO_OPTIONS } from "@/lib/projeto_dosagem/schema";
import { SERIE_031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { isTarefaPrioridade } from "@/lib/domain/tarefa";
import { ORIGENS_NC_MANUAIS } from "@/lib/tarefa/nc/status";
import { MOTIVOS_APLICACAO, TRECHO_FAIXAS, normalizarFaixa } from "@/lib/trecho/status";

type Obj = Record<string, unknown>;

export const CAMPOS_DOSAGEM = ["numero", "tipo_ligante", "faixa", "temperatura_alvo", "mistura_tipo", "ativo", "componentes", "curva"] as const;
export const CAMPOS_NC = ["titulo", "descricao", "origem_nc", "referencia", "prioridade", "prazo"] as const;
/** `hora` só entra quando a pessoa a editou; sem foto do termômetro, sem foto da descarga, sem localização. */
export const CAMPOS_DESCARGA = [
  "hora", "rodovia", "km", "faixa", "temperatura_c", "termometro_id", "aplicacao_id", "nova", "periodo_medicao_id",
  "justificativa_obra", "justificativa_km",
] as const;

const eObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const txt = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const dentro = <T extends string>(lista: readonly T[], v: unknown): T | undefined => (typeof v === "string" ? lista.find((x) => x === v) : undefined);

/** Põe só as chaves com valor válido (undefined fica de fora). */
function compacto(o: Obj): Obj {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

// ---------------------------------------------------------------------------- Dosagem

export interface CatalogoDosagem {
  ligantes: string[];
  materiais: string[];
  origens: string[];
}

export function sanearDosagem(v: Obj, cat: CatalogoDosagem): Obj {
  const componentes = Array.isArray(v.componentes)
    ? v.componentes.filter(eObj).map((c) =>
        compacto({
          classe: dentro(COMPONENTE_CLASSES, c.classe) ?? "AGREGADO",
          ligante_id: dentro(cat.ligantes, c.ligante_id),
          material_petreo_id: dentro(cat.materiais, c.material_petreo_id),
          percentual: num(c.percentual),
          origem_id: dentro(cat.origens, c.origem_id),
        })
      )
    : undefined;
  const curva = eObj(v.curva)
    ? Object.fromEntries(Object.entries(v.curva).filter(([k, x]) => (SERIE_031 as readonly string[]).includes(k) && typeof x === "string"))
    : undefined;
  return compacto({
    numero: txt(v.numero),
    tipo_ligante: txt(v.tipo_ligante),
    faixa: txt(v.faixa),
    temperatura_alvo: num(v.temperatura_alvo),
    mistura_tipo: dentro(
      MISTURA_TIPO_OPTIONS.map((o) => o.value),
      v.mistura_tipo
    ),
    ativo: typeof v.ativo === "boolean" ? v.ativo : undefined,
    componentes: componentes && componentes.length > 0 ? componentes : undefined,
    curva,
  });
}

// ---------------------------------------------------------------------------- NC

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export function sanearNc(v: Obj): Record<string, string> {
  const prazo = txt(v.prazo);
  return compacto({
    titulo: txt(v.titulo),
    descricao: txt(v.descricao)?.slice(0, 2000),
    origem_nc: dentro(ORIGENS_NC_MANUAIS, v.origem_nc),
    referencia: txt(v.referencia),
    // Fonte única da lista: `lib/domain/tarefa.ts` (a NC é uma tarefa; o guard cobre as 4 prioridades).
    prioridade: typeof v.prioridade === "string" && isTarefaPrioridade(v.prioridade) ? v.prioridade : undefined,
    prazo: prazo && DATA_ISO.test(prazo) ? prazo : undefined,
  }) as Record<string, string>;
}

// ---------------------------------------------------------------------------- Descarga

export interface OpcoesDescarga {
  rodovias: string[];
  termometros: string[];
  aplicacoes: string[];
  trechos: string[];
  periodos: string[];
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Valor do `<select>` da aplicação para "Nova aplicação" (o mesmo `NOVA` do formulário). */
export const APLICACAO_NOVA = "nova";

export function sanearDescarga(v: Obj, o: OpcoesDescarga): Obj {
  const hora = txt(v.hora);
  const aplicacao = txt(v.aplicacao_id);
  const nova = eObj(v.nova)
    ? compacto({
        trecho_id: dentro(o.trechos, v.nova.trecho_id),
        motivo: dentro(MOTIVOS_APLICACAO, v.nova.motivo),
        espessura_mm: txt(v.nova.espessura_mm),
      })
    : undefined;
  return compacto({
    hora: hora && HORA.test(hora) ? hora : undefined,
    rodovia: dentro(o.rodovias, v.rodovia),
    km: txt(v.km),
    faixa: dentro(TRECHO_FAIXAS, normalizarFaixa(v.faixa)),
    temperatura_c: txt(v.temperatura_c),
    termometro_id: dentro(o.termometros, v.termometro_id),
    aplicacao_id: aplicacao === APLICACAO_NOVA || (aplicacao && o.aplicacoes.includes(aplicacao)) ? aplicacao : undefined,
    nova: nova && Object.keys(nova).length > 0 ? nova : undefined,
    periodo_medicao_id: dentro(o.periodos, v.periodo_medicao_id),
    justificativa_obra: txt(v.justificativa_obra),
    justificativa_km: txt(v.justificativa_km),
  });
}
