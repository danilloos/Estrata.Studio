/**
 * As quatro fichas de ensaio que se preenchem na pista. As contas e os limites são os do sistema (catálogo de fichas): aqui
 * só se lê o que a pessoa digitou e se escolhe a frase do resultado. O servidor refaz o cálculo quando a ficha chega.
 */
import type { ObraPacote, Pacote } from "@/lib/campo/acesso";
import { CAMPO_OP_SCHEMA, type FichaCampo } from "@/lib/campo/protocolo";
import { calcular, calcularLinhasLog, mesclarValoresCalculo } from "@/lib/domain/ficha_catalogo/_helpers";
import type { Campo, FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { FE04_COMPACTACAO_IN_SITU } from "@/lib/domain/ficha_catalogo/FE04_compactacao_in_situ";
import { FE21_EXECUCAO_PISTA } from "@/lib/domain/ficha_catalogo/FE21_execucao_pista";
import { FE33_DENSIMETRO_NN } from "@/lib/domain/ficha_catalogo/FE33_densimetro_nn";
import { FE38_TEXTURA } from "@/lib/domain/ficha_catalogo/FE38_textura";
import { lerNumero } from "@/lib/domain/malha/numeros";
import { aplicarFe02Ref } from "@/lib/ficha/fe02_ref";
import { validarFaixasFicha, type OcorrenciaFaixa } from "@/lib/ficha/validar_faixas";
import { codigoProvisorio, errosDe, type Erros, type Pronto } from "./registro";
import { dataIso } from "./testemunho";

export interface LinhaFicha {
  id: string;
  valores: Record<string, string>;
}

export interface FormFicha {
  tipo: "ficha";
  id: string;
  /** Hora do servidor em que a pessoa começou: vira a data do ensaio. */
  iniciadaEm: string;
  /** Concessão da obra; vazio quando a obra não tem. */
  projetoId: string;
  obraId: string;
  obraNome: string;
  fe: FichaCampo;
  projetoDosagemId: string;
  tracoNome: string;
  equipamentoId: string;
  /** Tudo fica como a pessoa digitou; vira número ao calcular e ao enviar. */
  atributos: Record<string, string>;
  /** Só o densímetro: leituras `l1` a `l5` e os números da calibração. */
  valores: Record<string, string>;
  /** Furos, caminhões ou pontos. */
  linhas: LinhaFicha[];
}

/** O que a tela inicial pede para abrir uma ficha nova. */
export interface NovaFicha {
  obraId: string;
  fe: FichaCampo;
}

export const TITULO_FICHA: Record<FichaCampo, string> = {
  FE04: "Frasco de areia",
  FE33: "Densímetro",
  FE21: "Execução do asfalto",
  FE38: "Textura",
};

const SPEC: Record<FichaCampo, FichaSpec> = {
  FE04: FE04_COMPACTACAO_IN_SITU,
  FE33: FE33_DENSIMETRO_NN,
  FE21: FE21_EXECUCAO_PISTA,
  FE38: FE38_TEXTURA,
};

/** Nome de uma linha da tabela; o densímetro não tem tabela de linhas. */
export const LINHA: Record<FichaCampo, { um: string; varios: string; nenhum: string }> = {
  FE04: { um: "Furo", varios: "Furos", nenhum: "Nenhum furo" },
  FE33: { um: "Ponto", varios: "Pontos", nenhum: "Nenhum ponto" },
  FE21: { um: "Caminhão", varios: "Caminhões", nenhum: "Nenhum caminhão" },
  FE38: { um: "Ponto", varios: "Pontos", nenhum: "Nenhum ponto" },
};

const LEITURAS = ["l1", "l2", "l3", "l4", "l5"];
const DIAMETROS = ["d1", "d2", "d3", "d4"];
const PENDULO = ["p1", "p2", "p3", "p4", "p5"];

/** Rótulo mais curto que o do site; o que não está aqui usa o do catálogo. */
const ROTULO: Record<string, string> = {
  tipo_mistura: "Tipo de mistura",
  estaca_referencia: "Estaca",
  calibracao_data: "Data da calibração do traço",
  offset_calibracao_gcm3: "Ajuste da calibração (g/cm³)",
  desvio_padrao_calibracao_gcm3: "Desvio-padrão da calibração (g/cm³)",
  gmb_projeto: "Densidade de projeto, Gmb",
  densidade_maxima_teorica_gmm: "Densidade máxima teórica, Gmm",
  massa_calibracao: "Valor do bloco padrão (g/cm³)",
  leitura_calibracao_diaria: "Leitura do dia no bloco (g/cm³)",
  leitura_umidade_pct: "Umidade (%)",
  dens_seca_max_ref: "Densidade seca máxima (g/cm³)",
  umidade_otima_ref: "Umidade ótima (%)",
  massa_areia_funil_g: "Areia no funil (g)",
  lado: "Lado",
  frasco_antes_g: "Frasco com areia, antes (g)",
  frasco_depois_g: "Frasco com areia, depois (g)",
  temp_projeto_c: "Temperatura de projeto (°C)",
  caminhao_placa: "Placa",
  ticket_numero: "Nº do ticket",
  peso_toneladas: "Peso (t)",
  hora_chegada: "Chegada",
  hora_descarga: "Descarga",
  hora_final: "Final",
  temp_caminhao: "Temperatura no caminhão (°C)",
  temp_acabadora: "Temperatura na acabadora (°C)",
  temp_rolagem_inicial: "Temperatura na rolagem inicial (°C)",
  temp_rolagem_final: "Temperatura na rolagem final (°C)",
  temp_ambiente: "Temperatura ambiente (°C)",
  temp_superficie_pista: "Temperatura da superfície (°C)",
  estaca_inicio: "Estaca inicial",
  estaca_final: "Estaca final",
  ponto: "Estaca ou km",
  volume_areia_mm3: "Volume de areia (mm³)",
  ...Object.fromEntries(LEITURAS.map((l, i) => [l, `Leitura ${i + 1} (g/cm³)`])),
  ...Object.fromEntries(DIAMETROS.map((d, i) => [d, `Diâmetro ${i + 1} (mm)`])),
  ...Object.fromEntries(PENDULO.map((p, i) => [p, `Leitura ${i + 1} do pêndulo`])),
};

/** O que a ficha não pode deixar em branco para sair do celular. Umidade do furo e o resto completam-se no site. */
const OBRIGATORIOS: Record<FichaCampo, { atributos: string[]; valores: string[]; linha: string[] }> = {
  FE04: {
    atributos: ["camada", "dens_seca_max_ref", "umidade_otima_ref", "dens_areia_g_cm3", "massa_areia_funil_g"],
    valores: [],
    linha: ["estaca", "frasco_antes_g", "frasco_depois_g", "solo_umido_g"],
  },
  FE33: {
    atributos: ["tipo_mistura", "calibracao_data", "estaca_referencia"],
    valores: [
      "gmb_projeto",
      "densidade_maxima_teorica_gmm",
      "offset_calibracao_gcm3",
      "massa_calibracao",
      "leitura_calibracao_diaria",
      ...LEITURAS,
      "leitura_umidade_pct",
    ],
    linha: [],
  },
  FE21: { atributos: ["rodovia", "pista", "camada", "temp_projeto_c"], valores: [], linha: ["caminhao_placa"] },
  FE38: { atributos: ["volume_areia_mm3"], valores: [], linha: ["ponto"] },
};

const tabela = (fe: FichaCampo) => SPEC[fe].resultado_bruto.find((c) => c.tipo === "table_log_rows");
export const maximoDeLinhas = (fe: FichaCampo) => tabela(fe)?.logRowsConfig?.maxLinhas ?? 0;
const colunas = (fe: FichaCampo) => (tabela(fe)?.logRowsConfig?.colunas ?? []).filter((c) => !c.formula_expr);
const campo = (fe: FichaCampo, nome: string): Pick<Campo, "name" | "label" | "tipo" | "decimals" | "options"> | undefined =>
  [...SPEC[fe].atributos, ...SPEC[fe].resultado_bruto].find((c) => c.name === nome) ?? colunas(fe).find((c) => c.name === nome);

export const rotulo = (fe: FichaCampo, nome: string) => ROTULO[nome] ?? campo(fe, nome)?.label ?? nome;
export const opcoes = (fe: FichaCampo, nome: string) => campo(fe, nome)?.options ?? [];

const emTexto = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
const casas = (n: unknown, quantas: number) => (typeof n === "number" ? n.toFixed(quantas).replace(".", ",") : "");
const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const tem = (v: string | undefined): v is string => !!v?.trim();

/** Em campo sem casa decimal, "2.200" é dois mil e duzentos: o ponto só pode ser de milhar. */
function numero(v: string | undefined, casasDecimais?: number): number | null {
  const t = v?.trim();
  return lerNumero(casasDecimais === 0 && t && /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replaceAll(".", "") : t);
}

// ---------------------------------------------------------------- começar

/** Só o que se repete de um dia para o outro no mesmo celular. */
type Lembrada = Pick<FormFicha, "obraId" | "projetoDosagemId" | "equipamentoId" | "atributos" | "valores">;
export interface Lembrado {
  obraId?: string;
  fichas?: Partial<Record<FichaCampo, Lembrada>>;
}

const LEMBRAR: Record<FichaCampo, { atributos: string[]; valores: string[] }> = {
  FE04: { atributos: ["dens_areia_g_cm3", "massa_areia_funil_g"], valores: [] },
  FE33: {
    atributos: ["tipo_mistura", "calibracao_data", "equipamento_id"],
    valores: ["gmb_projeto", "densidade_maxima_teorica_gmm", "offset_calibracao_gcm3", "desvio_padrao_calibracao_gcm3", "massa_calibracao"],
  },
  FE21: { atributos: [], valores: [] },
  FE38: { atributos: ["volume_areia_mm3"], valores: [] },
};
/** Vale para um traço só: sai quando o traço muda. */
const DO_TRACO = ["calibracao_data", "gmb_projeto", "densidade_maxima_teorica_gmm", "offset_calibracao_gcm3", "desvio_padrao_calibracao_gcm3"];

const so = (de: Record<string, string>, nomes: string[]) => Object.fromEntries(Object.entries(de).filter(([k]) => nomes.includes(k)));
const sem = (de: Record<string, string>, nomes: string[]) => Object.fromEntries(Object.entries(de).filter(([k]) => !nomes.includes(k)));

export function lembrar(antes: Lembrado, f: FormFicha): Lembrado {
  const { obraId, projetoDosagemId, equipamentoId } = f;
  const guarda = f.fe === "FE21" ? {} : { [f.fe]: { obraId, projetoDosagemId, equipamentoId, atributos: so(f.atributos, LEMBRAR[f.fe].atributos), valores: so(f.valores, LEMBRAR[f.fe].valores) } };
  return { obraId, fichas: { ...antes.fichas, ...guarda } };
}

const PADRAO: Record<FichaCampo, Pick<FormFicha, "atributos" | "valores">> = {
  FE04: { atributos: {}, valores: {} },
  FE33: { atributos: {}, valores: { leitura_umidade_pct: "0" } },
  FE21: { atributos: {}, valores: {} },
  FE38: { atributos: { volume_areia_mm3: "25000" }, valores: {} },
};

export function novaFicha(id: string, obra: ObraPacote, fe: FichaCampo, hora: Date, lembrado: Lembrado, equipamentos?: Pacote["equipamentos"]): FormFicha {
  const antes = lembrado.fichas?.[fe];
  const traco = obra.tracos.find((t) => t.id === antes?.projetoDosagemId);
  const tracoVale = antes?.obraId === obra.id && (traco || !antes.projetoDosagemId);
  const equipamento = antes?.equipamentoId && (!equipamentos || equipamentos.some((e) => e.id === antes.equipamentoId)) ? antes.equipamentoId : "";
  const fora = [...(tracoVale ? [] : DO_TRACO), ...(equipamento ? [] : ["equipamento_id"])];
  const f: FormFicha = {
    tipo: "ficha",
    id,
    iniciadaEm: hora.toISOString(),
    projetoId: obra.concessaoId ?? "",
    obraId: obra.id,
    obraNome: obra.nome,
    fe,
    projetoDosagemId: traco?.id ?? "",
    tracoNome: traco?.rotulo ?? "",
    equipamentoId: equipamento,
    atributos: { ...PADRAO[fe].atributos, ...sem(antes?.atributos ?? {}, fora) },
    valores: { ...PADRAO[fe].valores, ...sem(antes?.valores ?? {}, fora) },
    linhas: [],
  };
  if (traco?.gmm != null) f.valores.densidade_maxima_teorica_gmm = emTexto(traco.gmm);
  return f;
}

/** Outro ponto do densímetro com os mesmos dados: só a estaca e as leituras começam do zero. */
export function novoPonto(f: FormFicha, id: string, hora: Date): FormFicha {
  return {
    ...f,
    id,
    iniciadaEm: hora.toISOString(),
    atributos: sem(f.atributos, ["estaca_referencia"]),
    valores: { ...sem(f.valores, LEITURAS), ...PADRAO.FE33.valores },
  };
}

/** Escolhe o traço (ou nenhum, com `""`) e traz o que o sistema sabe dele. */
export function comTraco(f: FormFicha, id: string, obra: ObraPacote): FormFicha {
  if (id === f.projetoDosagemId) return f;
  const traco = obra.tracos.find((t) => t.id === id);
  const novo = { ...f, projetoDosagemId: traco?.id ?? "", tracoNome: traco?.rotulo ?? "" };
  if (f.fe === "FE21") return { ...novo, atributos: { ...f.atributos, temp_projeto_c: emTexto(traco?.temperaturaAlvo) } };
  if (f.fe !== "FE33") return novo;
  const limpo = Object.fromEntries(DO_TRACO.filter((k) => k !== "calibracao_data").map((k) => [k, ""]));
  return {
    ...novo,
    atributos: { ...f.atributos, calibracao_data: "" },
    valores: { ...f.valores, ...limpo, densidade_maxima_teorica_gmm: emTexto(traco?.gmm) },
  };
}

/** Ensaio de compactação de referência: os dois valores vêm juntos. Com `""`, a pessoa passa a digitar. */
export function comEnsaioDeCompactacao(f: FormFicha, id: string, obra: ObraPacote): FormFicha {
  const a = aplicarFe02Ref(f.atributos, id, obra.fe02.find((o) => o.id === id));
  const texto = (v: unknown) => (typeof v === "number" ? emTexto(v) : ((v as string | null) ?? ""));
  return { ...f, atributos: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, texto(v)])) };
}

// ---------------------------------------------------------------- ler o que foi digitado

type Simples = Record<string, string | number>;
interface Lida {
  atributos: Simples;
  resultadoBruto: Record<string, string | number | Simples[] | { values: Record<string, Record<string, number>> }>;
  erros: Erros;
}

/** Texto vira número ou data. O que não dá para ler fica fora e entra em `erros`. */
function ler(f: FormFicha): Lida {
  const erros: Erros = {};
  const campos = (de: Record<string, string>, onde: string, prefixo: string): Simples => {
    const saida: Simples = {};
    for (const [nome, digitado] of Object.entries(de)) {
      if (!tem(digitado)) continue;
      const c = campo(f.fe, nome);
      if (nome === "calibracao_data") {
        const iso = dataIso(digitado);
        const dia = new Date(iso);
        if (Number.isNaN(dia.getTime()) || dia.toISOString().slice(0, 10) !== iso) erros[`${onde}.${nome}`] = "Escreva a data da calibração assim: 12/03/2026.";
        else saida[nome] = iso;
      } else if (c?.tipo === "number" || LEITURAS.includes(nome)) {
        const n = numero(digitado, c?.decimals);
        const frase = `confira o número de ${minuscula(rotulo(f.fe, nome))}.`;
        if (n === null) erros[`${onde}.${nome}`] = prefixo ? prefixo + frase : frase.charAt(0).toUpperCase() + frase.slice(1);
        // O sistema recusa casa a mais só nestes campos.
        else if (onde === "valores" && c?.decimals !== undefined && Math.abs(n * 10 ** c.decimals - Math.round(n * 10 ** c.decimals)) > 1e-6)
          erros[`${onde}.${nome}`] = `Use até ${c.decimals} casas depois da vírgula em ${minuscula(rotulo(f.fe, nome))}.`;
        else saida[nome] = n;
      } else saida[nome] = digitado.trim();
    }
    return saida;
  };
  const atributos = campos(f.atributos, "atributos", "");
  const valores = campos(f.valores, "valores", "");
  const linhas = f.linhas.map((l, i) => campos(l.valores, `linhas.${i}`, `${LINHA[f.fe].um} ${i + 1}: `));
  const lista = tabela(f.fe);
  if (lista) return { atributos, resultadoBruto: { [lista.name]: linhas }, erros };
  const ponto = Object.fromEntries(Object.entries(valores).filter(([k]) => LEITURAS.includes(k))) as Record<string, number>;
  const resto = Object.fromEntries(Object.entries(valores).filter(([k]) => !LEITURAS.includes(k)));
  return { atributos: { ...atributos, metodo_gc: "DENSIMETRO" }, resultadoBruto: { ...resto, leituras_tabela: { values: { ponto } } }, erros };
}

/** Onde o catálogo achou o valor, no nome que a tela usa: `L:furos[0].umidade_pct` vira `linhas.0.umidade_pct`. */
const onde = (posicao: string) =>
  posicao
    .replace(/^A:/, "atributos.")
    .replace(/^R:/, "valores.")
    .replace(/^CR:.*\./, "valores.")
    .replace(/^L:\w+\[(\d+)\]/, "linhas.$1");

function frases(f: FormFicha, lista: readonly OcorrenciaFaixa[]): Erros {
  return Object.fromEntries(
    lista.map((o) => {
      const chave = onde(o.posicao);
      const [grupo, i] = chave.split(".");
      const nome = rotulo(f.fe, chave.split(".").at(-1)!);
      return [chave, `${grupo === "linhas" ? `${LINHA[f.fe].um} ${Number(i) + 1}: ${minuscula(nome)}` : nome}. ${o.mensagem}`];
    }),
  );
}

/** Valor fora do usual: a pessoa confere, mas a ficha pode sair. */
export const avisosDaFicha = (f: FormFicha): Erros => frases(f, validarFaixasFicha(SPEC[f.fe], ler(f)).avisos);

const volumeDoFuro = (f: FormFicha, l: LinhaFicha) => {
  const [antes, depois, funil] = [l.valores.frasco_antes_g, l.valores.frasco_depois_g, f.atributos.massa_areia_funil_g].map((v) => numero(v, 0));
  return antes == null || depois == null || funil == null ? null : antes - depois - funil;
};

export function paraFicha(f: FormFicha, executor: string): Pronto {
  const { erros, ...corpo } = ler(f);
  const pede = OBRIGATORIOS[f.fe];
  for (const grupo of ["atributos", "valores"] as const) {
    for (const nome of pede[grupo]) if (!tem(f[grupo][nome])) erros[`${grupo}.${nome}`] = `Falta ${minuscula(rotulo(f.fe, nome))}.`;
  }
  if (f.fe === "FE33" && !f.equipamentoId) erros.equipamentoId = "Escolha o densímetro.";
  if (tabela(f.fe) && f.linhas.length === 0) erros.linhas = `Adicione ao menos um ${LINHA[f.fe].um.toLowerCase()}.`;
  f.linhas.forEach((l, i) => {
    const falta = (nome: string, frase = `falta ${minuscula(rotulo(f.fe, nome))}.`) => {
      erros[`linhas.${i}.${nome}`] ??= `${LINHA[f.fe].um} ${i + 1}: ${frase}`;
    };
    for (const nome of pede.linha) if (!tem(l.valores[nome])) falta(nome);
    if (f.fe === "FE04" && (volumeDoFuro(f, l) ?? 1) <= 0) falta("frasco_depois_g", "a areia que ficou no furo deu zero ou menos. Confira o frasco antes, depois e o funil.");
    if (f.fe === "FE38") {
      const blocos = [DIAMETROS, PENDULO].filter((b) => b.some((n) => tem(l.valores[n])));
      if (blocos.length === 0) falta("d1", "preencha a mancha ou o pêndulo.");
      for (const n of blocos.flat()) if (!tem(l.valores[n])) falta(n);
    }
  });
  Object.assign(erros, frases(f, validarFaixasFicha(SPEC[f.fe], corpo).erros));
  if (Object.keys(erros).length) return { ok: false, erros };

  if (f.fe === "FE21") (corpo.resultadoBruto.registros as Simples[]).forEach((r, i) => (r.ordem_chegada = String(i + 1)));
  const r = CAMPO_OP_SCHEMA.safeParse({
    kind: "ficha_dados",
    fichaId: f.id,
    registradoEm: f.iniciadaEm,
    codigoProvisorio: codigoProvisorio("ficha", f.id),
    obraId: f.obraId,
    feCode: f.fe,
    projetoDosagemId: f.projetoDosagemId || undefined,
    equipamentoId: f.equipamentoId || undefined,
    // A execução na pista não tem laboratorista: quem preencheu fica no registro do envio.
    atributos: f.fe === "FE21" ? corpo.atributos : { executor, ...corpo.atributos },
    resultadoBruto: corpo.resultadoBruto,
  });
  return r.success ? { ok: true, op: r.data } : { ok: false, erros: errosDe(r.error.issues) };
}

// ---------------------------------------------------------------- resultado na hora

export interface Resultado {
  texto: string;
  ruim: boolean;
  dados: [string, string][];
}

const SEM_LIMITE = "Limite não cadastrado";
const res = (texto: string, ruim = false, dados: [string, string][] = []): Resultado => ({ texto, ruim, dados: dados.filter(([, v]) => v) });
const com = (n: unknown, quantas: number, unidade = "") => (typeof n === "number" ? casas(n, quantas) + unidade : "");
const limitesDe = (f: FormFicha, obra: ObraPacote) => obra.limites[f.fe] ?? {};

function linhaCalculada(f: FormFicha, i: number, obra: ObraPacote): Record<string, unknown> {
  const lista = tabela(f.fe)!;
  const { atributos, resultadoBruto } = ler({ ...f, linhas: [f.linhas[i]!] });
  return calcularLinhasLog(lista.logRowsConfig!.colunas, atributos, resultadoBruto[lista.name] as Simples[], limitesDe(f, obra))[0]!;
}

function furo(f: FormFicha, i: number, obra: ObraPacote): Resultado {
  const l = f.linhas[i]!.valores;
  if (!["frasco_antes_g", "frasco_depois_g", "solo_umido_g"].every((n) => tem(l[n]))) return res("Preencha as massas do furo");
  if (!tem(f.atributos.dens_areia_g_cm3) || !tem(f.atributos.massa_areia_funil_g)) return res("Falta a areia do frasco, na página da ficha");
  if ((volumeDoFuro(f, f.linhas[i]!) ?? 1) <= 0) return res("Confira as massas: não sobrou areia no furo", true);
  const c = linhaCalculada(f, i, obra);
  const desvio = c.delta_w_pp as number | null;
  const dados: [string, string][] = [
    ["Volume do furo", com(c.volume_furo, 0, " cm³")],
    ["Densidade úmida", com(c.dens_umida, 3, " g/cm³")],
    ["Densidade seca", com(c.dens_seca, 3, " g/cm³")],
    ["Grau de compactação", com(c.gc_pct, 1, " %")],
    ["Desvio da umidade", desvio == null ? "" : `${desvio > 0 ? "+" : ""}${casas(desvio, 1)} p.p.`],
  ];
  if (!tem(l.umidade_pct)) return res("Falta a umidade", false, dados);
  if (c.gc_pct == null || desvio == null) return res("Falta a referência de compactação, na página da ficha", false, dados);
  const camada = f.atributos.camada;
  if (!camada) return res("Falta a camada, na página da ficha", false, dados);
  if (c.furo_status == null) return res(SEM_LIMITE, false, dados);
  if (c.furo_status === 1) return res("Aprovado", false, dados);
  const lim = limitesDe(f, obra);
  const minimo = lim[`lim_gc_solo_${camada}_min_pct`]!;
  const motivos = [
    (c.gc_pct as number) < minimo && `compactação abaixo de ${emTexto(minimo)} %`,
    (desvio > lim[`lim_umid_comp_${camada}_acima_pp`]! || desvio < -lim[`lim_umid_comp_${camada}_abaixo_pp`]!) && "umidade fora do limite",
  ];
  return res(`Reprovado: ${motivos.filter(Boolean).join(" e ")}`, true, dados);
}

const TEMPERATURA_STATUS: Record<string, string> = {
  temp_caminhao: "temp_caminhao_status",
  temp_acabadora: "temp_acabadora_status",
  temp_rolagem_inicial: "temp_rolagem_inicial_status",
  temp_superficie_pista: "temp_superficie_status",
};

/** A frase abaixo de cada temperatura do caminhão. */
export function temperatura(f: FormFicha, i: number, nome: string, obra: ObraPacote): { texto: string; ruim: boolean } {
  const coluna = TEMPERATURA_STATUS[nome];
  if (!coluna) return { texto: "Só registro, sem limite", ruim: false };
  const lim = limitesDe(f, obra);
  let faixa: string;
  if (nome === "temp_superficie_pista") {
    const espessura = numero(f.atributos.espessura_camada_cm);
    const fina = espessura && espessura < (lim.lim_temp_superficie_espessura_fina_cm ?? 0);
    const piso = fina ? lim.lim_temp_superficie_min_fino_c : lim.lim_temp_superficie_min_c;
    if (piso === undefined) return { texto: SEM_LIMITE, ruim: false };
    faixa = `maior que ${emTexto(piso)} °C`;
  } else {
    const alvo = numero(f.atributos.temp_projeto_c, 0);
    if (alvo === null) return { texto: "Falta a temperatura de projeto", ruim: false };
    const tolerancia = lim.lim_temp_mistura_tol_c;
    if (tolerancia === undefined) return { texto: SEM_LIMITE, ruim: false };
    const piso = nome === "temp_rolagem_inicial" ? (lim.lim_temp_mistura_min_c ?? 0) : 0;
    faixa = `${emTexto(Math.max(alvo - tolerancia, piso))} a ${emTexto(alvo + tolerancia)} °C`;
  }
  const situacao = linhaCalculada(f, i, obra)[coluna];
  const superficie = nome === "temp_superficie_pista";
  if (situacao === 0) return { texto: superficie ? `Fora do limite: precisa ser ${faixa}` : `Fora do limite de ${faixa}`, ruim: true };
  if (situacao === 1) return { texto: superficie ? `Dentro do limite: ${faixa}` : `Dentro do limite de ${faixa}`, ruim: false };
  return { texto: `Limite: ${faixa}`, ruim: false };
}

/** Na ordem em que acontece na pista. */
const ETAPAS: [string, string][] = [
  ["hora_chegada", "a chegada"],
  ["temp_caminhao", "a temperatura no caminhão"],
  ["hora_descarga", "a descarga"],
  ["temp_acabadora", "a temperatura na acabadora"],
  ["temp_rolagem_inicial", "a rolagem inicial"],
  ["temp_rolagem_final", "a rolagem final"],
  ["hora_final", "a hora final"],
];

function caminhao(f: FormFicha, i: number, obra: ObraPacote): Resultado {
  const c = linhaCalculada(f, i, obra);
  const ruim = Object.values(TEMPERATURA_STATUS).some((s) => c[s] === 0);
  const falta = ETAPAS.find(([nome]) => !tem(f.linhas[i]!.valores[nome]));
  if (falta) return res(`Falta ${falta[1]}${ruim ? ". Temperatura fora do limite" : ""}`, ruim);
  return res(`Completo${ruim ? ", com temperatura fora do limite" : ""}`, ruim);
}

function pontoDeTextura(f: FormFicha, i: number, obra: ObraPacote): Resultado {
  const l = f.linhas[i]!.valores;
  const cheio = (b: string[]) => b.every((n) => tem(l[n]));
  const comecado = (b: string[]) => b.some((n) => tem(l[n]));
  if (!comecado(DIAMETROS) && !comecado(PENDULO)) return res("Preencha a mancha ou o pêndulo");
  const c = linhaCalculada(f, i, obra);
  const dados: [string, string][] = [
    ["Diâmetro médio", com(c.d_medio, 1, " mm")],
    ["Altura da mancha (HS)", com(c.hs_mm, 2, " mm")],
    ["Média do pêndulo", com(c.vrd_medio, 1)],
  ];
  if (comecado(DIAMETROS) && !cheio(DIAMETROS)) return res("Faltam diâmetros da mancha", false, dados);
  if (comecado(PENDULO) && !cheio(PENDULO)) return res("Faltam leituras do pêndulo", false, dados);
  const lim = limitesDe(f, obra);
  const [min, max, piso] = [lim.lim_tex_hs_min_mm, lim.lim_tex_hs_max_mm, lim.lim_tex_hs_abs_min_mm];
  // De 0 a 100 mm é como o sistema guarda "sem limite de mancha".
  const manchaLivre = cheio(DIAMETROS) && min === 0 && (max ?? 0) >= 100 && !piso;
  const motivos = [
    c.hs_status === 0 ? `mancha fora de ${emTexto(min)} a ${emTexto(max)} mm` : c.hs_abs_status === 0 && `mancha abaixo de ${emTexto(piso)} mm`,
    c.vrd_status === 0 && `pêndulo abaixo de ${emTexto(lim.lim_tex_vrd_min)}`,
  ].filter(Boolean);
  if (motivos.length) return res(`Reprovado: ${motivos.join(" e ")}`, true, dados);
  if ((cheio(DIAMETROS) && c.hs_status == null) || (cheio(PENDULO) && c.vrd_status == null)) return res(SEM_LIMITE, false, dados);
  const livre = "Mancha só para registro, sem limite";
  if (manchaLivre) return res(cheio(PENDULO) ? `Aprovado no pêndulo. ${livre}` : livre, false, dados);
  return res("Aprovado", false, dados);
}

/** Situação de um furo, de um caminhão ou de um ponto de textura. */
export function resultadoDaLinha(f: FormFicha, i: number, obra: ObraPacote): Resultado {
  if (f.fe === "FE04") return furo(f, i, obra);
  return f.fe === "FE21" ? caminhao(f, i, obra) : pontoDeTextura(f, i, obra);
}

/** Situação do ponto do densímetro. */
export function resultadoDoPonto(f: FormFicha, obra: ObraPacote): Resultado {
  if (!LEITURAS.every((l) => tem(f.valores[l]))) return res("Preencha as cinco leituras");
  const lim = limitesDe(f, obra);
  const { atributos, resultadoBruto } = ler(f);
  const c = calcular(SPEC.FE33, mesclarValoresCalculo(SPEC.FE33, atributos, resultadoBruto, lim));
  const dados: [string, string][] = [
    ["Média das leituras", com(c.leitura_densidade_umida, 3, " g/cm³")],
    ["Densidade de campo", com(c.densidade_campo_seca, 3)],
    ["Grau de compactação", com(c.gc_pct, 1, " %")],
    ["Vazios", com(c.vazios_pct, 1, " %")],
  ];
  if (c.calibracao_status === 0) return res("Calibração fora do limite", true, dados);
  if (!tem(f.valores.offset_calibracao_gcm3)) return res("Falta o ajuste da calibração", false, dados);
  if (!tem(f.valores.leitura_umidade_pct)) return res("Falta a umidade", false, dados);
  if (c.gc_pct == null) return res("Falta a densidade de projeto", false, dados);
  if (c.gc_status == null) return res(SEM_LIMITE, false, dados);
  const faixa = `${emTexto(lim.lim_meta_gc_min)} a ${emTexto(lim.lim_vol_gc_max)} %`;
  return c.gc_status === 1 ? res(`Aprovado: entre ${faixa.replace(" a ", " e ")}`, false, dados) : res(`Reprovado: fora de ${faixa}`, true, dados);
}

/** Uma linha na lista de registros. */
export function resumoDaFicha(f: FormFicha): string {
  const nome = LINHA[f.fe];
  const n = f.linhas.length;
  if (f.fe === "FE33") return `${f.obraNome}. ${tem(f.atributos.estaca_referencia) ? `Estaca ${f.atributos.estaca_referencia}` : "Sem estaca"}.`;
  if (n === 0) return `${f.obraNome}. ${nome.nenhum}.`;
  const semUmidade = f.fe === "FE04" ? f.linhas.filter((l) => !tem(l.valores.umidade_pct)).length : 0;
  return `${f.obraNome}. ${n} ${(n === 1 ? nome.um : nome.varios).toLowerCase()}${semUmidade ? `, ${semUmidade} sem umidade` : ""}.`;
}

/** A ficha por extenso, para o arquivo que a pessoa guarda fora do aplicativo. */
export function fichaPorExtenso(f: FormFicha): { campos: [string, string][]; linhas: string[] } {
  const valor = (nome: string, v: string) => opcoes(f.fe, nome).find((o) => o.value === v)?.label ?? v;
  const lista = (de: Record<string, string>) =>
    Object.entries(de)
      .filter(([nome, v]) => tem(v) && nome !== "fe02_ref_id")
      .map(([nome, v]): [string, string] => [rotulo(f.fe, nome), valor(nome, v)]);
  return {
    campos: [["Obra", f.obraNome], ["Ensaio", TITULO_FICHA[f.fe]], ...(f.tracoNome ? [["Traço", f.tracoNome] as [string, string]] : []), ...lista(f.atributos), ...lista(f.valores)],
    linhas: f.linhas.map((l, i) => `${LINHA[f.fe].um} ${i + 1}. ${lista(l.valores).map(([r, v]) => `${r}: ${v}`).join("; ")}`),
  };
}
