/**
 * O que cada um dos três formulários guarda no rascunho (lista branca) e como um rascunho guardado volta ao
 * formulário: valor que não cabe mais (opção que deixou de existir, tipo errado) é ignorado campo a campo.
 * Nunca entram: foto, arquivo, senha, localização capturada nem campo calculado (ver `campos.ts`).
 */
import { COMPONENTE_CLASSES, MISTURA_TIPO_OPTIONS } from "@/lib/projeto_dosagem/schema";
import { SERIE_031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { isTarefaPrioridade } from "@/lib/domain/tarefa";
import { ORIGENS_NC_MANUAIS } from "@/lib/tarefa/nc/status";
import { MOTIVOS_APLICACAO, TRECHO_FAIXAS, TRECHO_PISTAS, TRECHO_SENTIDOS, normalizarFaixa } from "@/lib/trecho/status";
import { TIPOS_ENSAIO_CAMPO } from "@/lib/ensaio_campo/status";
import { OBRA_STATUS, USER_ROLES } from "@/lib/admin/schema";

type Obj = Record<string, unknown>;

export const CAMPOS_DOSAGEM = ["numero", "tipo_ligante", "faixa", "temperatura_alvo", "mistura_tipo", "ativo", "componentes", "curva"] as const;
export const CAMPOS_NC = ["titulo", "descricao", "origem_nc", "referencia", "prioridade", "prazo"] as const;
/** `hora` só entra quando a pessoa a editou; sem foto do termômetro, sem foto da descarga, sem localização. */
export const CAMPOS_DESCARGA = [
  "hora", "rodovia", "km", "faixa", "temperatura_c", "termometro_id", "aplicacao_id", "nova", "periodo_medicao_id",
  "justificativa_obra", "justificativa_km",
] as const;
/** Sem latitude/longitude, sem chave de envio (o identificador do envio nasce na hora de enviar). */
export const CAMPOS_APLICACAO = [
  "rodovia", "km_inicial", "km_final", "sentido", "pista", "faixa", "lote_id", "usina_id", "periodo_medicao_id",
  "data_aplicacao", "motivo_aplicacao", "espessura_mm", "area_m2", "quantidade_t", "temperatura_c", "observacao",
] as const;
/** Saída de carga: sem foto do termômetro, sem foto do caminhão, sem localização, sem chave de envio nem código. */
export const CAMPOS_SAIDA = [
  "placa", "obra_id", "rodovia", "km", "sentido", "faixa", "peso_t", "ticket_balanca", "temperatura_c", "termometro_id",
  "justificativa_empreiteira", "justificativa_peso",
] as const;
export const CAMPOS_ENSAIO_CAMPO = [
  "rodovia", "km_inicial", "km_final", "sentido", "pista", "faixa", "tipo_ensaio", "data_ensaio", "aplicacao_id",
  "responsavel", "laboratorio", "observacao", "corpos_prova",
] as const;
/** Admin: cadastro de obra e convite de usuário. Nenhuma senha (o convite não tem). */
export const CAMPOS_OBRA = ["nome", "codigo", "contrato", "projeto_id", "status", "lote_concessao_id"] as const;
export const CAMPOS_USUARIO = ["nome", "email", "projeto_id", "role"] as const;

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

// ---------------------------------------------------------------------------- Campo e admin

/** Campo numérico de formulário: número ou o texto como foi digitado ("12,5"). */
const numOuTxt = (v: unknown): number | string | undefined => num(v) ?? txt(v);
/** Id que ainda existe na lista de opções. */
const idEm = (lista: readonly string[], v: unknown): string | undefined => (typeof v === "string" ? lista.find((x) => x === v) : undefined);

export function sanearAplicacao(v: Obj, o: { lotes: string[]; usinas: string[]; periodos: string[] }): Obj {
  return compacto({
    rodovia: txt(v.rodovia),
    km_inicial: numOuTxt(v.km_inicial),
    km_final: numOuTxt(v.km_final),
    sentido: dentro(TRECHO_SENTIDOS, v.sentido),
    pista: dentro(TRECHO_PISTAS, v.pista),
    faixa: dentro(TRECHO_FAIXAS, normalizarFaixa(v.faixa)),
    lote_id: idEm(o.lotes, v.lote_id),
    usina_id: idEm(o.usinas, v.usina_id),
    periodo_medicao_id: idEm(o.periodos, v.periodo_medicao_id),
    data_aplicacao: txt(v.data_aplicacao),
    motivo_aplicacao: dentro(MOTIVOS_APLICACAO, v.motivo_aplicacao),
    espessura_mm: numOuTxt(v.espessura_mm),
    area_m2: numOuTxt(v.area_m2),
    quantidade_t: numOuTxt(v.quantidade_t),
    temperatura_c: numOuTxt(v.temperatura_c),
    observacao: txt(v.observacao)?.slice(0, 2000),
  });
}

export function sanearSaida(v: Obj, o: { obras: string[]; termometros: string[] }): Obj {
  return compacto({
    placa: txt(v.placa)?.slice(0, 8),
    obra_id: idEm(o.obras, v.obra_id),
    rodovia: txt(v.rodovia),
    km: txt(v.km),
    sentido: dentro(TRECHO_SENTIDOS, v.sentido),
    faixa: dentro(TRECHO_FAIXAS, normalizarFaixa(v.faixa)),
    peso_t: txt(v.peso_t),
    ticket_balanca: txt(v.ticket_balanca)?.slice(0, 60),
    temperatura_c: txt(v.temperatura_c),
    termometro_id: idEm(o.termometros, v.termometro_id),
    justificativa_empreiteira: txt(v.justificativa_empreiteira),
    justificativa_peso: txt(v.justificativa_peso),
  });
}

export function sanearEnsaioCampo(v: Obj, o: { aplicacoes: string[] }): Obj {
  const cps = Array.isArray(v.corpos_prova)
    ? v.corpos_prova.filter(eObj).map((c) =>
        compacto({
          cp_numero: txt(c.cp_numero),
          data_extracao: txt(c.data_extracao),
          densidade_cp_extraido: numOuTxt(c.densidade_cp_extraido),
          densidade_dosagem_laboratorio: numOuTxt(c.densidade_dosagem_laboratorio),
          teor_aferido: numOuTxt(c.teor_aferido),
          observacao: txt(c.observacao),
        })
      )
    : undefined;
  return compacto({
    rodovia: txt(v.rodovia),
    km_inicial: numOuTxt(v.km_inicial),
    km_final: numOuTxt(v.km_final),
    sentido: dentro(TRECHO_SENTIDOS, v.sentido),
    pista: dentro(TRECHO_PISTAS, v.pista),
    faixa: dentro(TRECHO_FAIXAS, normalizarFaixa(v.faixa)),
    tipo_ensaio: dentro(TIPOS_ENSAIO_CAMPO, v.tipo_ensaio),
    data_ensaio: txt(v.data_ensaio),
    aplicacao_id: idEm(o.aplicacoes, v.aplicacao_id),
    responsavel: txt(v.responsavel),
    laboratorio: txt(v.laboratorio),
    observacao: txt(v.observacao)?.slice(0, 2000),
    corpos_prova: cps && cps.length > 0 ? cps : undefined,
  });
}

export function sanearObra(v: Obj, o: { projetos: string[]; lotes: string[] }): Obj {
  return compacto({
    nome: txt(v.nome),
    codigo: txt(v.codigo),
    contrato: txt(v.contrato),
    projeto_id: idEm(o.projetos, v.projeto_id),
    status: dentro(OBRA_STATUS, v.status),
    lote_concessao_id: idEm(o.lotes, v.lote_concessao_id),
  });
}

export function sanearUsuario(v: Obj, o: { projetos: string[] }): Obj {
  return compacto({
    nome: txt(v.nome),
    email: txt(v.email),
    projeto_id: idEm(o.projetos, v.projeto_id),
    role: dentro(USER_ROLES, v.role),
  });
}
