/** O que a janela e o testemunho têm em comum no formulário: local, camadas, código do aparelho e a leitura dos erros. */
import type { CampoOp } from "@/lib/campo/protocolo";
import { lerKm, lerNumero } from "@/lib/domain/malha/numeros";
import {
  ESTADO_OUTRO,
  ESTADOS_VISUAIS,
  estadosDaCamada,
  FUNCAO_PAVIMENTO_ROTULO,
  MATERIAL_OUTRO,
  rotuloMaterial,
} from "@/lib/domain/sondagem/janela_pavimento";
import type { Foto } from "./foto";

export interface FormCamada {
  id: string;
  funcao: string;
  materialCod: string;
  materialTexto: string;
  tipoCamadaOutro: string;
  espessuraCm: string;
  descricao: string;
  estados: string[];
  estadoOutroTexto: string;
}

export interface Ponto {
  latitude: number;
  longitude: number;
  precisaoM: number;
}

export interface FormComum {
  id: string;
  /** Hora do servidor em que a pessoa começou. Corrigir depois não muda a data do levantamento. */
  iniciadaEm: string;
  projetoId: string;
  rodovia: string;
  km: string;
  pavSentido: string;
  pavFaixa: string;
  /** Só no acostamento. */
  lado: string;
  pavPista: string;
  pavTipoPista: string;
  ponto: Ponto | null;
  /** De cima para baixo. */
  camadas: FormCamada[];
  fotos: Foto[];
  observacao: string;
}

export function novoComum(id: string, concessao: { id: string; rodovias: string[] }, hora: Date): FormComum {
  return {
    id,
    iniciadaEm: hora.toISOString(),
    projetoId: concessao.id,
    rodovia: concessao.rodovias.length === 1 ? concessao.rodovias[0]! : "",
    km: "",
    pavSentido: "",
    pavFaixa: "",
    lado: "",
    pavPista: "",
    pavTipoPista: "",
    ponto: null,
    camadas: [],
    fotos: [],
    observacao: "",
  };
}

export function novaCamada(id: string): FormCamada {
  return { id, funcao: "", materialCod: "", materialTexto: "", tipoCamadaOutro: "", espessuraCm: "", descricao: "", estados: [], estadoOutroTexto: "" };
}

export function nomeDaCamada(c: FormCamada): string {
  const material = rotuloMaterial(c.materialCod, c.materialTexto);
  return [FUNCAO_PAVIMENTO_ROTULO[c.funcao] ?? "Camada", material].filter(Boolean).join(": ");
}

/** Troca de lugar com a camada de cima. */
export const subir = <T>(lista: readonly T[], i: number): T[] => [...lista.slice(0, i - 1), lista[i]!, lista[i - 1]!, ...lista.slice(i + 1)];

/** Marca ou desmarca. O código exclusivo ("sem defeito") nunca fica junto com outro. */
export function alternar(lista: readonly string[], codigo: string, exclusivo: string): string[] {
  if (lista.includes(codigo)) return lista.filter((c) => c !== codigo);
  return codigo === exclusivo ? [codigo] : [...lista.filter((c) => c !== exclusivo), codigo];
}

/** Muda a camada e tira o que deixou de valer com a nova função ou o novo material. */
export function comCamada(antes: FormCamada, muda: Partial<FormCamada>): FormCamada {
  const c = { ...antes, ...muda };
  if (c.materialCod !== MATERIAL_OUTRO) Object.assign(c, { materialTexto: "", tipoCamadaOutro: "" });
  const valem = [...estadosDaCamada(c.funcao, c.materialCod, c.tipoCamadaOutro).map((e) => e.codigo), ESTADO_OUTRO];
  c.estados = c.estados.filter((e) => valem.includes(e));
  if (!c.estados.includes(ESTADO_OUTRO)) c.estadoOutroTexto = "";
  return c;
}

/** Sem 0, 1, I e O: escrito à mão na peça, não se confunde. */
const LETRAS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export type TipoRegistro = "janela" | "testemunho" | "ficha";
const LETRA: Record<TipoRegistro, string> = { janela: "J", testemunho: "T", ficha: "F" };

/** Código que a pessoa lê e escreve em campo. Sai do id do registro: não depende de contador, que se perde ao reinstalar. */
export function codigoProvisorio(tipo: TipoRegistro, id: string): string {
  let bits = parseInt(id.slice(0, 8), 16);
  let texto = "";
  for (let i = 0; i < 6; i++) {
    texto += LETRAS[bits % 32];
    bits = Math.floor(bits / 32);
  }
  return `${LETRA[tipo]}-${texto}`;
}

/** Campo em branco não vai para a operação. */
export const ou = <T>(v: T | null | "") => (v === null || v === "" ? undefined : v);

/** Os campos comuns, na forma do protocolo. */
export function comumParaOp(tipo: TipoRegistro, f: FormComum) {
  return {
    sondagemId: f.id,
    registradoEm: f.iniciadaEm,
    codigoProvisorio: codigoProvisorio(tipo, f.id),
    projetoId: f.projetoId,
    rodovia: f.rodovia,
    km: ou(lerKm(f.km)),
    lado: f.pavFaixa === "acostamento" ? ou(f.lado) : undefined,
    pavPista: f.pavPista,
    pavTipoPista: f.pavTipoPista,
    pavFaixa: f.pavFaixa,
    pavSentido: f.pavSentido,
    latitude: f.ponto?.latitude,
    longitude: f.ponto?.longitude,
    observacao: ou(f.observacao.trim()),
    camadas: f.camadas.map((c, i) => ({
      id: c.id,
      ordem: i + 1,
      funcao: c.funcao,
      materialCod: c.materialCod,
      materialTexto: ou(c.materialTexto.trim()),
      tipoCamadaOutro: ou(c.tipoCamadaOutro),
      espessuraCm: ou(lerNumero(c.espessuraCm)),
      descricao: c.descricao.trim() || [FUNCAO_PAVIMENTO_ROTULO[c.funcao], rotuloMaterial(c.materialCod, c.materialTexto)].filter(Boolean).join(": "),
      estados: c.estados,
      estadoOutroTexto: ou(c.estadoOutroTexto.trim()),
      estadosVisuais: c.estados.filter((e) => ESTADOS_VISUAIS.includes(e)),
    })),
  };
}

/** Os erros vêm por campo: `km`, `camadas.1.espessuraCm`. */
export type Erros = Record<string, string>;
/** `conclusao` sobe por último, depois das fotos. */
export type Pronto = { ok: true; op: CampoOp; conclusao?: CampoOp } | { ok: false; erros: Erros };

/** Frase de cada campo que falta. As regras que cruzam campos já vêm escritas do protocolo. */
const FALTA: Erros = {
  rodovia: "Informe a rodovia.",
  km: "Informe o km, por exemplo 12+300.",
  pavSentido: "Escolha o sentido.",
  pavFaixa: "Escolha a faixa.",
  pavPista: "Escolha o tipo de via.",
  pavTipoPista: "Escolha pista simples ou dupla.",
  comprimentoCm: "Informe o comprimento em centímetros inteiros.",
  larguraCm: "Informe a largura em centímetros inteiros.",
  defeitos: "Marque os defeitos ou \"Sem defeito\".",
  camadas: "Adicione ao menos uma camada.",
  funcao: "Escolha a função da camada.",
  materialCod: "Escolha o material.",
  espessuraCm: "Informe a espessura em centímetros inteiros.",
  extraidoEm: "Marque a hora em que a peça saiu.",
  dataCamada: "Escreva a data assim: 12/03/2026.",
};

export function errosDe(issues: readonly { path: PropertyKey[]; code?: string; message: string }[]): Erros {
  const erros: Erros = {};
  for (const i of issues) {
    const campo = i.path.join(".");
    // Descrição vazia só acontece quando falta função e material, e esses já avisam.
    if (campo.endsWith(".descricao")) continue;
    const ultimo = String(i.path.at(-1));
    erros[campo] ??= i.code === "custom" ? i.message : (FALTA[ultimo] ?? "Confira este campo.");
  }
  return erros;
}
