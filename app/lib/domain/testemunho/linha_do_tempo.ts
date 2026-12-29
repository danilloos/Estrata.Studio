import { dataHora } from "./extracao";
import { intervaloM, type EventoTestemunho } from "./laudo";
import { SITUACAO_PECA_ROTULO, type SituacaoPeca } from "./recebimento";

/** Linha do tempo da peça, da extração ao laboratório: junta os registros que o banco guarda separados. Regra pura. */

interface Fato {
  em: string;
  por: string | null;
}

export interface FatosDoTestemunho {
  extracao: Fato | null;
  fechamento: (Fato & { material: string | null }) | null;
  reaberturas: (Fato & { id: string; motivo: string; extraidoEm: string; tapadoEm: string | null })[];
  envios: (Fato & { id: string; codigo: string; laboratorio: string | null; transportadoPor: string })[];
  retiradas: (Fato & { id: string; envio: string; motivo: string; porCancelamento: boolean })[];
  recebimentos: (Fato & {
    id: string;
    envio: string;
    situacao: SituacaoPeca;
    observacao: string | null;
    motivoCorrecao: string | null;
    visto: Fato | null;
  })[];
  eventos: EventoTestemunho[];
}

export interface ItemLinhaDoTempo extends Fato {
  id: string;
  titulo: string;
  detalhes: string[];
}

const TITULO_EVENTO: Record<EventoTestemunho["tipo"], (letra: string) => string> = {
  ensaiar: () => "Gestor decidiu ensaiar assim mesmo",
  nova_extracao: () => "Gestor pediu nova extração",
  dispensar: (l) => `Camada ${l} não será ensaiada`,
  voltar_a_ensaiar: (l) => `Camada ${l} voltou a ser ensaiada`,
  profundidade: (l) => `Profundidade da camada ${l} corrigida`,
};

const instante = (em: string) => Date.parse(em);
const frases = (...f: (string | null | false)[]) => f.filter((x): x is string => Boolean(x));

function tituloRecebimento(situacao: SituacaoPeca, correcao: boolean): string {
  if (correcao) return `Laboratório corrigiu o registro: ${SITUACAO_PECA_ROTULO[situacao]}`;
  return situacao === "nao_chegou" ? "Não chegou ao laboratório" : `Laboratório conferiu: ${SITUACAO_PECA_ROTULO[situacao]}`;
}

/** Do mais novo ao mais antigo. No mesmo instante, a etapa posterior do processo vem primeiro. */
export function linhaDoTempo(f: FatosDoTestemunho): ItemLinhaDoTempo[] {
  // A decisão já dá a ciência no mesmo instante: uma linha basta.
  const cienciaDaDecisao = (r: { id: string; visto: Fato | null }) =>
    f.eventos.some((e) => e.recebimentoId === r.id && r.visto !== null && instante(e.em) === instante(r.visto.em));

  const itens: ItemLinhaDoTempo[] = [
    ...[...f.eventos]
      .sort((a, b) => b.numero - a.numero)
      .map((e) => ({
        id: `evento-${e.id}`,
        em: e.em,
        por: e.por,
        titulo: TITULO_EVENTO[e.tipo](e.sufixo ?? ""),
        detalhes: frases(
          e.antes && e.depois && `De ${intervaloM(e.antes.de, e.antes.ate)} para ${intervaloM(e.depois.de, e.depois.ate)}. A letra continua a mesma.`,
          e.motivo && `Motivo: ${e.motivo}`,
        ),
      })),
    ...f.recebimentos.flatMap((r) => (r.visto && !cienciaDaDecisao(r) ? [{ id: `ciencia-${r.id}`, ...r.visto, titulo: "Gestor deu ciência", detalhes: [`Envio ${r.envio}`] }] : [])),
    ...f.recebimentos.map((r) => ({
      id: `recebimento-${r.id}`,
      em: r.em,
      por: r.por,
      titulo: tituloRecebimento(r.situacao, r.motivoCorrecao !== null),
      detalhes: frases(`Envio ${r.envio}`, r.observacao, r.motivoCorrecao && `Motivo da correção: ${r.motivoCorrecao}`),
    })),
    ...f.retiradas.map((r) => ({
      id: `retirada-${r.id}`,
      em: r.em,
      por: r.por,
      titulo: r.porCancelamento ? `Envio ${r.envio} cancelado` : `Retirado do envio ${r.envio}`,
      detalhes: [`Motivo: ${r.motivo}`],
    })),
    ...f.envios.map((e) => ({
      id: `envio-${e.id}`,
      em: e.em,
      por: e.por,
      titulo: `Enviado ao laboratório no envio ${e.codigo}`,
      detalhes: frases(e.laboratorio && `Laboratório: ${e.laboratorio}`, `Levado por ${e.transportadoPor}`),
    })),
    ...f.reaberturas.map((r) => ({
      id: `reabertura-${r.id}`,
      em: r.em,
      por: r.por,
      titulo: "Reaberto",
      detalhes: [`Motivo: ${r.motivo}`, `Estava extraído em ${dataHora(r.extraidoEm)} e ${r.tapadoEm ? `fechado em ${dataHora(r.tapadoEm)}` : "sem fechamento"}`],
    })),
    ...(f.fechamento
      ? [{ id: "fechamento", em: f.fechamento.em, por: f.fechamento.por, titulo: "Furo fechado", detalhes: frases(f.fechamento.material && `Material: ${f.fechamento.material}`) }]
      : []),
    ...(f.extracao ? [{ id: "extracao", ...f.extracao, titulo: "Extraído", detalhes: [] }] : []),
  ];
  return itens.sort((a, b) => instante(b.em) - instante(a.em));
}
