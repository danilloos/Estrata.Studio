/**
 * Textos e itens das listas por nível da escolha de obra (T-281, desenho §5.3 e §5.5).
 * Funções puras: a lista, a trilha e o aviso falado só desenham o que sai daqui.
 */
import { formatDecimal } from "@/lib/domain/format";
import {
  COR_GRUPO_NEUTRA, LOTE_CONCESSAO, LOTE_SEM, TH_SEM, corDoGrupo, rotuloPacote,
  type EstadoNivel, type FaixaTh, type GrupoConcessao, type GrupoLote, type GrupoTh, type NivelEfetivo,
} from "@/lib/domain/obra/hierarquia";

export const MSG_SEM_OBRA_COM_FILTRO = "Nenhuma obra com estes filtros";
export const MSG_SEM_OBRA_CADASTRADA = "Nenhuma obra cadastrada";
export const ROTULO_TODAS_CONCESSOES = "Todas as concessões";

export interface ItemNivel {
  chave: string;
  titulo: string;
  descricao: string | null;
  /** Contagens, ou o motivo de o item estar desabilitado. */
  resumo: string;
  /** Cor da linha no mapa; null = sem cor (concessão). */
  cor: string | null;
  desabilitado: boolean;
}

export function plural(n: number, um: string, varios: string): string {
  return `${formatDecimal(n, 0)} ${n === 1 ? um : varios}`;
}

const obras = (n: number) => plural(n, "obra", "obras");
const acessos = (n: number) => plural(n, "acesso", "acessos");

/** Partes de contagem sem as que valem zero: "4 obras · 6 acessos", "1 acesso" (T-282, desenho B). */
function partes(...itens: [number, string][]): string {
  return itens.filter(([n]) => n > 0).map(([, texto]) => texto).join(" · ");
}

/** Habilitado se há obra ou acesso do pacote (T-282); sem nenhum, o motivo vem do que existe sem filtro. */
function resumoOuMotivo(visiveis: number, total: number, normal: string): { resumo: string; desabilitado: boolean } {
  if (visiveis > 0) return { resumo: normal, desabilitado: false };
  return { resumo: total > 0 ? MSG_SEM_OBRA_COM_FILTRO : MSG_SEM_OBRA_CADASTRADA, desabilitado: true };
}

export function itensConcessao(grupos: readonly GrupoConcessao[]): ItemNivel[] {
  return grupos.map((g) => ({
    chave: g.projeto_id, titulo: g.rotulo, descricao: null, cor: null,
    ...resumoOuMotivo(g.n_obras + g.n_pacote, g.n_obras + g.n_pacote, g.n_obras > 0 ? obras(g.n_obras) : acessos(g.n_pacote)),
  }));
}

/** `palavra` = como o cliente chama o lote ("Zona"). Os grupos já vêm de um só projeto. */
export function itensLote(grupos: readonly GrupoLote[], palavra: string): ItemNivel[] {
  const reais = grupos.filter((g) => g.chave !== LOTE_SEM && g.chave !== LOTE_CONCESSAO);
  return grupos.map((g) => {
    const indice = reais.indexOf(g);
    const real = indice >= 0;
    const normal = partes(
      [g.n_ths, plural(g.n_ths, "trecho homogêneo", "trechos homogêneos")],
      [g.n_obras, obras(g.n_obras)], [g.n_acessos + g.n_pacote, acessos(g.n_acessos + g.n_pacote)],
    );
    return {
      chave: g.chave,
      titulo: real ? `${palavra} ${g.codigo}` : g.rotulo,
      descricao: real ? g.descricao : null,
      cor: real ? corDoGrupo(indice) : COR_GRUPO_NEUTRA,
      ...resumoOuMotivo(g.n_obras + g.n_pacote, g.total_obras + g.total_pacote, normal),
    };
  });
}

/** "BR-116/BA km 270,0–289,9" por rodovia, na ordem em que aparecem. */
export function textoKmDoTh(faixas: readonly FaixaTh[]): string | null {
  const porRodovia = new Map<string, [number, number]>();
  for (const f of faixas) {
    const atual = porRodovia.get(f.rodovia);
    porRodovia.set(f.rodovia, atual ? [Math.min(atual[0], f.km_inicial), Math.max(atual[1], f.km_final)] : [f.km_inicial, f.km_final]);
  }
  if (porRodovia.size === 0) return null;
  return [...porRodovia].map(([r, [a, b]]) => `${r} km ${formatDecimal(a, 1)}–${formatDecimal(b, 1)}`).join(" · ");
}

export function itensTh(ths: readonly GrupoTh[]): ItemNivel[] {
  return ths.map((t) => ({
    chave: t.chave, titulo: t.rotulo, descricao: textoKmDoTh(t.faixas),
    cor: t.chave === TH_SEM ? COR_GRUPO_NEUTRA : corDoGrupo(t.ordem),
    ...resumoOuMotivo(
      t.n_obras + t.n_pacote, t.total_obras + t.total_pacote,
      partes([t.n_obras, obras(t.n_obras)], [t.n_acessos + t.n_pacote, acessos(t.n_acessos + t.n_pacote)]),
    ),
  }));
}

/** Dica do mapa para um lote: "Zona Z05 · 3 trechos · 24 obras". */
export function dicaLote(g: GrupoLote, palavra: string): string {
  const real = g.chave !== LOTE_SEM && g.chave !== LOTE_CONCESSAO;
  const nome = real ? `${palavra} ${g.codigo}` : g.rotulo;
  const conta = g.n_obras > 0 || g.n_pacote === 0 ? obras(g.n_obras) : acessos(g.n_pacote);
  return g.n_ths > 0 ? `${nome} · ${plural(g.n_ths, "trecho", "trechos")} · ${conta}` : `${nome} · ${conta}`;
}

/** Dica do mapa para um TH: "TH20 · 7 obras". */
export function dicaTh(t: GrupoTh): string {
  return `${t.rotulo} · ${t.n_obras > 0 || t.n_pacote === 0 ? obras(t.n_obras) : acessos(t.n_pacote)}`;
}

/** Frase do aviso falado depois de trocar de nível: "TH20: 7 obras". */
export function avisoDoNivel(titulo: string, contagem: string): string {
  return `${titulo}: ${contagem}`;
}

export interface ItemTrilha {
  chave: string;
  rotulo: string;
  /** Para onde o botão leva; null = texto simples (o atual, ou um nível que não muda a tela). */
  ir: EstadoNivel | null;
}

export interface EntradaTrilha {
  nivel: NivelEfetivo;
  multiplasConcessoes: boolean;
  concessoes: readonly { id: string; nome: string }[];
  grupos: readonly GrupoLote[];
  /** Estado que a tela mostraria para este alvo (aplica o salto de níveis). */
  alvoEfetivo: (e: EstadoNivel) => EstadoNivel;
}

const igual = (a: EstadoNivel, b: EstadoNivel) =>
  a.concessao === b.concessao && a.lote === b.lote && a.th === b.th && a.pacote === b.pacote;

export function montarTrilha({ nivel, multiplasConcessoes, concessoes, grupos, alvoEfetivo }: EntradaTrilha): ItemTrilha[] {
  const { concessao, lote, th, pacote } = nivel.estado;
  const itens: { chave: string; rotulo: string; alvo: EstadoNivel }[] = [];
  if (multiplasConcessoes) {
    itens.push({ chave: "todas", rotulo: ROTULO_TODAS_CONCESSOES, alvo: { concessao: null, lote: null, th: null, pacote: false } });
  }
  if (concessao) {
    itens.push({
      chave: `c:${concessao}`, rotulo: concessoes.find((c) => c.id === concessao)?.nome ?? concessao,
      alvo: { concessao, lote: null, th: null, pacote: false },
    });
  }
  const grupoLote = grupos.find((g) => g.projeto_id === concessao && g.chave === lote);
  if (lote && grupoLote) {
    itens.push({ chave: `l:${lote}`, rotulo: grupoLote.rotulo, alvo: { concessao, lote, th: null, pacote: false } });
  }
  const grupoTh = grupoLote?.ths.find((t) => t.chave === th);
  if (th && grupoTh) {
    itens.push({ chave: `t:${th}`, rotulo: grupoTh.rotulo, alvo: { concessao, lote, th, pacote: false } });
    if (pacote) itens.push({ chave: `p:${th}`, rotulo: rotuloPacote(grupoTh.rotulo), alvo: { concessao, lote, th, pacote: true } });
  }
  return itens.map((i, n) => ({
    chave: i.chave, rotulo: i.rotulo,
    ir: n === itens.length - 1 || igual(alvoEfetivo(i.alvo), nivel.estado) ? null : i.alvo,
  }));
}
