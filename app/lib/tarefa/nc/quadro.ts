/**
 * Regras do quadro de NC: prazo em palavras, indicadores que filtram, busca e raias. Puro (sem `server-only`): o quadro
 * recebe as NCs do servidor e calcula tudo no navegador.
 *
 * O indicador e o filtro usam o MESMO predicado: o número do botão é sempre a quantidade de cartões que ele deixa na tela.
 */
import { hojeLocal, semAcento } from "@/lib/domain/format";
import { TAREFA_PRIORIDADE_LABEL, type TarefaPrioridade } from "@/lib/domain/tarefa";
import type { NcCard } from "./queries";
import { ORIGEM_NC_LABEL, isEtapaNc, type EtapaNc } from "./status";

/** O que a pessoa registra para a NC sair da etapa (as travas estão em `validarMovimentoNc`). */
export const CRITERIO_AVANCO_NC: Record<EtapaNc, string | null> = {
  aberta: "Para avançar: nada a registrar",
  disposicao: "Para avançar: escolher a disposição",
  analise_causa: "Para avançar: escrever a causa raiz",
  acao_corretiva: "Para avançar: escrever a ação corretiva",
  verificacao_eficacia: "Para encerrar: escrever a evidência",
  encerrada: null,
  cancelada: null,
};

export function ncEmTratamento(nc: Pick<NcCard, "etapa_nc">): boolean {
  return nc.etapa_nc !== "encerrada" && nc.etapa_nc !== "cancelada";
}

const dias = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

/** Prazo com até este número de dias aparece como próximo. */
const DIAS_PERTO = 2;

export interface PrazoNc {
  situacao: "vencido" | "perto" | "folga" | "sem_prazo";
  texto: string;
}

/** `null` quando não há prazo correndo (NC encerrada ou cancelada). */
export function prazoEmPalavras(nc: Pick<NcCard, "etapa_nc" | "prazo">, hoje: string): PrazoNc | null {
  if (!ncEmTratamento(nc)) return null;
  if (!nc.prazo) return { situacao: "sem_prazo", texto: "Sem prazo" };
  const d = dias(hoje, nc.prazo);
  if (d < 0) return { situacao: "vencido", texto: d === -1 ? "Venceu ontem" : `Venceu há ${-d} dias` };
  const texto = d === 0 ? "Vence hoje" : d === 1 ? "Vence amanhã" : `Vence em ${d} dias`;
  return { situacao: d <= DIAS_PERTO ? "perto" : "folga", texto };
}

/** Dias do calendário desde a abertura, no fuso padrão do sistema. */
export function diasEmAberto(nc: Pick<NcCard, "criado_em">, hoje: string): number {
  return Math.max(0, dias(hojeLocal(new Date(nc.criado_em)), hoje));
}

export const INDICADORES_NC = ["tratamento", "vencidas", "sem_responsavel", "prioridade", "comigo"] as const;
export type IndicadorNc = (typeof INDICADORES_NC)[number];

export const INDICADOR_NC_LABEL: Record<IndicadorNc, string> = {
  tratamento: "Em tratamento",
  vencidas: "Vencidas",
  sem_responsavel: "Sem responsável",
  prioridade: "Alta e urgente",
  comigo: "Comigo",
};

interface Contexto {
  hoje: string;
  userId: string | null;
}

function atende(nc: NcCard, i: IndicadorNc, { hoje, userId }: Contexto): boolean {
  if (!ncEmTratamento(nc)) return false;
  switch (i) {
    case "tratamento":
      return true;
    case "vencidas":
      return prazoEmPalavras(nc, hoje)?.situacao === "vencido";
    case "sem_responsavel":
      return nc.responsaveis.length === 0;
    case "prioridade":
      return nc.prioridade === "alta" || nc.prioridade === "urgente";
    case "comigo":
      return userId !== null && nc.responsaveis.some((r) => r.user_id === userId);
  }
}

export function contarIndicadores(ncs: NcCard[], ctx: Contexto): Record<IndicadorNc, number> {
  return Object.fromEntries(
    INDICADORES_NC.map((i) => [i, ncs.filter((n) => atende(n, i, ctx)).length])
  ) as Record<IndicadorNc, number>;
}

/** Todas as palavras precisam aparecer, em qualquer campo do cartão, sem acento nem maiúscula. */
export function filtrarNcs(ncs: NcCard[], f: Contexto & { indicador: IndicadorNc | null; texto: string }): NcCard[] {
  const palavras = semAcento(f.texto).split(/\s+/).filter(Boolean);
  return ncs.filter((n) => {
    if (f.indicador && !atende(n, f.indicador, f)) return false;
    if (palavras.length === 0) return true;
    const alvo = semAcento(
      [n.numero, n.titulo, n.referencia, n.obra_nome, ORIGEM_NC_LABEL[n.origem_nc], ...n.responsaveis.map((r) => r.nome)].join(" ")
    );
    return palavras.every((p) => alvo.includes(p));
  });
}

export const AGRUPAMENTOS_NC = ["nenhum", "responsavel", "obra", "prioridade"] as const;
export type AgrupamentoNc = (typeof AGRUPAMENTOS_NC)[number];

export const AGRUPAMENTO_NC_LABEL: Record<AgrupamentoNc, string> = {
  nenhum: "Sem agrupar",
  responsavel: "Por responsável",
  obra: "Por obra",
  prioridade: "Por prioridade",
};

export function isAgrupamentoNc(v: unknown): v is AgrupamentoNc {
  return typeof v === "string" && (AGRUPAMENTOS_NC as readonly string[]).includes(v);
}

export interface RaiaNc {
  chave: string;
  titulo: string;
  ncs: NcCard[];
}

const ORDEM_PRIORIDADE = ["urgente", "alta", "media", "baixa"];

/** Faixas do quadro. NC com mais de um responsável fica na faixa do primeiro em ordem alfabética: um cartão por NC. */
export function montarRaias(ncs: NcCard[], por: AgrupamentoNc): RaiaNc[] {
  if (por === "nenhum") return [{ chave: "", titulo: "", ncs }];
  const raias = new Map<string, RaiaNc & { ordem: string }>();
  for (const n of ncs) {
    let chave = n.obra_id;
    let titulo = n.obra_nome;
    let ordem = titulo;
    if (por === "responsavel") {
      const r = [...n.responsaveis].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))[0];
      chave = r?.user_id ?? "sem";
      titulo = r?.nome ?? "Sem responsável";
      ordem = r ? titulo : "";
    } else if (por === "prioridade") {
      chave = n.prioridade;
      titulo = TAREFA_PRIORIDADE_LABEL[n.prioridade as TarefaPrioridade] ?? n.prioridade;
      ordem = String(ORDEM_PRIORIDADE.indexOf(n.prioridade));
    }
    const raia = raias.get(chave) ?? { chave, titulo, ordem, ncs: [] };
    raia.ncs.push(n);
    raias.set(chave, raia);
  }
  return [...raias.values()]
    .sort((a, b) => a.ordem.localeCompare(b.ordem, "pt-BR"))
    .map(({ chave, titulo, ncs: itens }) => ({ chave, titulo, ncs: itens }));
}

const SEPARADOR = "|";

/** Área de soltar: a etapa e, com raias, a raia. Sem raia é a própria etapa. */
export function idCelula(etapa: EtapaNc, raia: string): string {
  return raia === "" ? etapa : `${etapa}${SEPARADOR}${raia}`;
}

export function destinoDoArraste(id: string): EtapaNc | null {
  const etapa = id.split(SEPARADOR)[0];
  return isEtapaNc(etapa) ? etapa : null;
}

/** Primeira letra do primeiro e do último nome. */
export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  const letras = partes.length === 1 ? partes[0].charAt(0) : partes[0].charAt(0) + partes[partes.length - 1].charAt(0);
  return letras.toLocaleUpperCase("pt-BR");
}
