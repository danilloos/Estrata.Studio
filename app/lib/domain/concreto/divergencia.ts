import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { STATUS_FICHA_TRAVA_LIGACAO } from "./moldagem";

/**
 * Correção do cadastro da moldagem (migration 0235) × o que a ficha de rompimento gravou ao ser aberta. Cálculo puro: a regra
 * só marca o campo que uma correção mudou e que hoje difere da ficha; valores que já nasceram diferentes não são aviso.
 */

/** Uma linha do histórico da moldagem. `antes` e `depois` trazem só os campos que mudaram (nomes das colunas; `idades` por número). */
export interface RegistroHistorico {
  tipo: "correcao" | "cancelamento";
  motivo: string;
  antes: Record<string, unknown>;
  depois: Record<string, unknown>;
  feito_em: string;
  feito_por: string | null;
}

/** O que a ficha guardou do cilindro. Valor ausente (a FE08 não guarda fck) não entra na comparação. */
export interface ValoresGravadosNaFicha {
  status: string;
  data_moldagem: string | null;
  idade_dias: number | null;
  fck_mpa: number | null;
}

export interface CadastroDoCilindro {
  numero: number;
  data_moldagem: string;
  fck_mpa: number | string;
  idade_prevista_dias: number;
}

export type CampoDivergente = "data" | "fck" | "idade";

export interface Divergencia {
  campo: CampoDivergente;
  rotulo: string;
  cadastro: string;
  ficha: string;
  motivo: string;
  /** Frase pronta para a tela: o que difere, o motivo e o que fazer (ficha decidida não muda; aberta pede conferência). */
  aviso: string;
}

const dias = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;
const mpa = (n: number) => `${formatDecimalAte(n, 2)} MPa`;

function ultimaCorrecao(historico: readonly RegistroHistorico[], mudou: (r: RegistroHistorico) => boolean): RegistroHistorico | null {
  let ultima: RegistroHistorico | null = null;
  for (const r of historico) {
    if (r.tipo !== "correcao" || !mudou(r)) continue;
    if (ultima === null || r.feito_em >= ultima.feito_em) ultima = r;
  }
  return ultima;
}

const idadesDe = (o: Record<string, unknown>): Record<string, unknown> =>
  o.idades && typeof o.idades === "object" ? (o.idades as Record<string, unknown>) : {};

export function divergenciasDoCilindro(
  cadastro: CadastroDoCilindro,
  ficha: ValoresGravadosNaFicha,
  historico: readonly RegistroHistorico[]
): Divergencia[] {
  const decidida = (STATUS_FICHA_TRAVA_LIGACAO as readonly string[]).includes(ficha.status);
  const chave = String(cadastro.numero);
  const achadas: { campo: CampoDivergente; rotulo: string; cad: string; fic: string; ultima: RegistroHistorico }[] = [];

  const ud = ultimaCorrecao(historico, (r) => "data_moldagem" in r.depois);
  if (ud && ficha.data_moldagem !== null && cadastro.data_moldagem !== ficha.data_moldagem) {
    achadas.push({
      campo: "data",
      rotulo: "Data da moldagem",
      cad: formatDate(cadastro.data_moldagem) ?? "—",
      fic: formatDate(ficha.data_moldagem) ?? "—",
      ultima: ud,
    });
  }
  const uf = ultimaCorrecao(historico, (r) => "fck_mpa" in r.depois);
  if (uf && ficha.fck_mpa !== null && Number(cadastro.fck_mpa) !== ficha.fck_mpa) {
    achadas.push({ campo: "fck", rotulo: "fck", cad: mpa(Number(cadastro.fck_mpa)), fic: mpa(ficha.fck_mpa), ultima: uf });
  }
  const ui = ultimaCorrecao(historico, (r) => idadesDe(r.depois)[chave] !== idadesDe(r.antes)[chave]);
  if (ui && ficha.idade_dias !== null && cadastro.idade_prevista_dias !== ficha.idade_dias) {
    achadas.push({
      campo: "idade",
      rotulo: "Idade de rompimento",
      cad: dias(cadastro.idade_prevista_dias),
      fic: dias(ficha.idade_dias),
      ultima: ui,
    });
  }

  return achadas.map((a) => ({
    campo: a.campo,
    rotulo: a.rotulo,
    cadastro: a.cad,
    ficha: a.fic,
    motivo: a.ultima.motivo,
    aviso:
      `${a.rotulo}: o cadastro foi corrigido para ${a.cad} e a ficha tem ${a.fic}. Motivo da correção: ${a.ultima.motivo}. ` +
      (decidida ? "A ficha não muda." : "Confira e atualize a ficha."),
  }));
}

const vazio = (v: unknown) => v === null || v === undefined || v === "";

/** O que uma linha do histórico mudou, em frases ("Campo: de X para Y"), na ordem da tela. */
export function descreverMudanca(r: RegistroHistorico): string[] {
  if (r.tipo === "cancelamento") return ["Moldagem cancelada"];
  const campos: [string, string, (v: unknown) => string][] = [
    ["peca_concretada", "Peça concretada", String],
    ["data_moldagem", "Data da moldagem", (v) => formatDate(String(v)) ?? "—"],
    ["hora_moldagem", "Hora", (v) => String(v).slice(0, 5)],
    ["fck_mpa", "fck", (v) => mpa(Number(v))],
    ["nota_fiscal", "Nota fiscal ou caminhão", String],
    ["observacao", "Observação", String],
  ];
  const mostra = (v: unknown, f: (v: unknown) => string) => (vazio(v) ? "vazio" : f(v));
  const linhas: string[] = [];
  for (const [chave, rotulo, f] of campos) {
    if (chave in r.depois) linhas.push(`${rotulo}: de ${mostra(r.antes[chave], f)} para ${mostra(r.depois[chave], f)}`);
  }
  const antes = idadesDe(r.antes);
  const depois = idadesDe(r.depois);
  for (const n of Object.keys(depois).sort((a, b) => Number(a) - Number(b))) {
    if (depois[n] !== antes[n]) linhas.push(`Idade do cilindro ${n}: de ${dias(Number(antes[n]))} para ${dias(Number(depois[n]))}`);
  }
  return linhas;
}
