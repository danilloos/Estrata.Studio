/**
 * Foto do registro: o que a estampa diz. A original fica só no aparelho, até o envio; a estampa é feita ao salvar, para
 * sair com o km e a posição finais. Só a foto estampada sobe (`FotoModule.kt` desenha).
 */
import type { FotoCampo } from "@/lib/campo/protocolo";
import { escolherLogo, linhaLocal } from "@/lib/domain/carga/estampa";
import { formatKm } from "@/lib/domain/format";
import { lerKm } from "@/lib/domain/malha/numeros";
import { TITULO_FICHA, type FormFicha } from "./ficha";
import type { FormJanela } from "./janela";
import { codigoProvisorio } from "./registro";
import { diaHoraBrasilia } from "./tema";
import { codigoDaPeca, type FormTestemunho } from "./testemunho";

export interface Foto {
  id: string;
  /** Hora do servidor em que foi tirada. */
  tiradaEm: string;
}

/** Os que têm local, camadas e foto. A ficha de ensaio ainda não leva foto. */
export type FormSondagem = FormJanela | FormTestemunho;
export type FormRegistro = FormSondagem | FormFicha;

export const nomeDoRegistro = (f: FormRegistro) => (f.tipo === "ficha" ? TITULO_FICHA[f.fe] : f.tipo === "janela" ? "Janela" : "Testemunho");

/** O código que a pessoa vê e escreve em campo, antes de o servidor responder. */
export const codigoEmCampo = (f: FormRegistro) => (f.tipo === "testemunho" ? codigoDaPeca(f) : codigoProvisorio(f.tipo, f.id));

/** Todas as que o aparelho guarda, mesmo as que não vão subir. */
export const fotosGuardadas = (f: FormRegistro): Foto[] => (f.tipo === "ficha" ? [] : f.tipo === "janela" ? f.fotos : [...f.fotos, ...f.fotosFuro]);

/** As que sobem, na ordem, com o lugar de cada uma no servidor. A do furo só vale com o furo fechado. */
export function fotosDe(f: FormSondagem): { foto: Foto; tipo: FotoCampo["tipo"] }[] {
  if (f.tipo === "janela") return f.fotos.map((foto) => ({ foto, tipo: "foto" }));
  return [
    ...f.fotos.map((foto) => ({ foto, tipo: "foto_pista_testemunho" as const })),
    ...(f.furo === "fechado" ? f.fotosFuro.map((foto) => ({ foto, tipo: "foto_tapamento" as const })) : []),
  ];
}

export function linhasDaEstampa(f: FormSondagem, foto: Foto, responsavel: string): string[] {
  const km = lerKm(f.km);
  return [
    `${diaHoraBrasilia(foto.tiradaEm)} (Brasília)`,
    `${f.rodovia || "Rodovia por informar"} km ${km === null ? "por informar" : formatKm(km)}`,
    linhaLocal(f.ponto && { lat: f.ponto.latitude, lng: f.ponto.longitude }),
    `${f.tipo === "janela" ? "Janela de pavimento" : "Testemunho"} ${codigoEmCampo(f)}`,
    `Responsável: ${responsavel}`,
  ];
}

export interface Marca {
  /** Vai no lugar da logo quando não há imagem. */
  nome: string;
  logo: string | null;
}

/** Só baixa logo do próprio site: o endereço vem do cadastro do cliente. */
export function marcaDaEstampa(concessao: { nome: string; logoUrl: string | null }, clienteLogo: string | null, site: string): Marca {
  const escolhida = escolherLogo({ projetoLogo: concessao.logoUrl, clienteLogo, concessao: concessao.nome });
  if (escolhida.tipo === "texto") return { nome: concessao.nome, logo: null };
  const url = /^\/(?!\/)/.test(escolhida.url) ? site + escolhida.url : escolhida.url;
  return { nome: concessao.nome, logo: url.startsWith(`${site}/`) ? url : null };
}
