/** Formulário do testemunho em cinco passos (DECISÃO-362) e a passagem para as operações do servidor. */
import { CAMPO_OP_SCHEMA } from "@/lib/campo/protocolo";
import type { Foto } from "./foto";
import { codigoProvisorio, comumParaOp, errosDe, novoComum, ou, type Erros, type FormComum, type Pronto } from "./registro";

export interface FormTestemunho extends FormComum {
  tipo: "testemunho";
  /** Hora do servidor em que a peça saiu. */
  extraidoEm: string;
  /** Como a peça foi marcada: etiqueta impressa no escritório ou código do aparelho escrito à mão. */
  etiqueta: "" | "reservada" | "mao";
  codigoReservado: string;
  /** Como a pessoa escreve: 12/03/2026. */
  dataCamada: string;
  cargaNotaFiscal: string;
  tracoDosagem: string;
  furo: "" | "aberto" | "fechado";
  tapadoEm: string;
  tapamentoMaterial: string;
  /** `fotos` é a peça na pista; estas são o furo já fechado. */
  fotosFuro: Foto[];
}

export function novoTestemunho(id: string, concessao: { id: string; rodovias: string[] }, hora: Date): FormTestemunho {
  return {
    ...novoComum(id, concessao, hora),
    tipo: "testemunho",
    extraidoEm: "",
    etiqueta: "",
    codigoReservado: "",
    dataCamada: "",
    cargaNotaFiscal: "",
    tracoDosagem: "",
    furo: "",
    tapadoEm: "",
    tapamentoMaterial: "",
    fotosFuro: [],
  };
}

export const PASSOS = ["Local", "Extração", "Camadas", "Foto da peça", "Furo"] as const;

const PASSO_DO_CAMPO: Record<string, number> = {
  extraidoEm: 1,
  etiqueta: 1,
  codigoReservado: 1,
  camadas: 2,
  dataCamada: 2,
  cargaNotaFiscal: 2,
  tracoDosagem: 2,
  fotos: 3,
  furo: 4,
  tapadoEm: 4,
  tapamentoMaterial: 4,
};
export const passoDoErro = (campo: string): number => PASSO_DO_CAMPO[campo.split(".")[0]!] ?? 0;
/** Sem erro, o último passo: é onde fica o botão de salvar. */
export const primeiroPassoComErro = (erros: Erros): number => Math.min(PASSOS.length - 1, ...Object.keys(erros).map(passoDoErro));

/** Uma peça por camada, como o sistema nomeia: CPA-0007-A, CPA-0007-B. */
export const letraDaCamada = (i: number) => String.fromCharCode(65 + i);

const codigoReservado = (f: FormTestemunho) => (f.etiqueta === "reservada" ? f.codigoReservado.trim().toUpperCase() : "");

/**
 * O texto do QR, se for o de uma etiqueta reservada (`valorQr`, no site). As anteriores à migration 0233 são CP-0001. O QR da
 * peça já serrada termina com a letra da camada e não serve aqui: o registro é da peça inteira.
 */
export function codigoDoQr(texto: string): string | null {
  const lido = texto.trim().toUpperCase();
  return /^CPA?-\d{4,}$/.test(lido) ? lido : null;
}

/** O código que está na peça agora. */
export const codigoDaPeca = (f: FormTestemunho) => codigoReservado(f) || codigoProvisorio("testemunho", f.id);

/** Põe as barras enquanto a pessoa digita só os números. */
export const comBarras = (texto: string) =>
  texto.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");

/** "12/03/2026" vira "2026-03-12". O que não é data segue como está errado, para o protocolo recusar. */
export function dataIso(texto: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return texto.trim() && "não é data";
}

/** O que o protocolo não cobra, porque só existe na tela. */
function errosDaTela(f: FormTestemunho): Erros {
  const e: Erros = {};
  if (!f.etiqueta) e.etiqueta = "Diga como a peça foi marcada.";
  if (f.etiqueta === "reservada" && !codigoReservado(f)) e.codigoReservado = "Digite o código que está na etiqueta.";
  if (f.fotos.length === 0) e.fotos = "Tire a foto da peça na pista. Sem ela, o sistema não aceita a extração.";
  if (!f.furo) e.furo = "Diga se o furo já foi fechado.";
  if (f.furo === "fechado") {
    if (!f.tapadoEm) e.tapadoEm = "Marque a hora em que o furo foi fechado.";
    if (!f.tapamentoMaterial.trim()) e.tapamentoMaterial = "Informe o material usado para fechar o furo.";
  }
  return e;
}

export function paraTestemunho(f: FormTestemunho): Pronto {
  const fechado = f.furo === "fechado";
  const dados = CAMPO_OP_SCHEMA.safeParse({
    kind: "testemunho_dados",
    ...comumParaOp("testemunho", f),
    codigoReservado: ou(codigoReservado(f)),
    dataCamada: ou(dataIso(f.dataCamada)),
    cargaNotaFiscal: ou(f.cargaNotaFiscal.trim()),
    tracoDosagem: ou(f.tracoDosagem.trim()),
  });
  const conclusao = CAMPO_OP_SCHEMA.safeParse({
    kind: "testemunho_concluir",
    sondagemId: f.id,
    extraidoEm: f.extraidoEm,
    tapadoEm: fechado ? ou(f.tapadoEm) : undefined,
    tapamentoMaterial: fechado ? ou(f.tapamentoMaterial.trim()) : undefined,
  });
  const todos = { ...errosDe([...(dados.error?.issues ?? []), ...(conclusao.error?.issues ?? [])]), ...errosDaTela(f) };
  // Na ordem dos passos: é a ordem em que a pessoa vai corrigir.
  const erros = Object.fromEntries(Object.entries(todos).sort(([a], [b]) => passoDoErro(a) - passoDoErro(b)));
  if (!dados.success || !conclusao.success || Object.keys(erros).length > 0) return { ok: false, erros };
  return { ok: true, op: dados.data, conclusao: conclusao.data };
}
