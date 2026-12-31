/**
 * Foto do registro: o que a estampa diz. A original fica só no aparelho, até o envio; a estampa é feita ao salvar, para
 * sair com o km e a posição finais. Só a foto estampada sobe (`FotoModule.kt` desenha).
 */
import { escolherLogo, linhaLocal } from "@/lib/domain/carga/estampa";
import { formatKm } from "@/lib/domain/format";
import { lerKm } from "@/lib/domain/malha/numeros";
import { codigoProvisorio, type FormJanela } from "./janela";
import { diaHoraBrasilia } from "./tema";

export interface Foto {
  id: string;
  /** Hora do servidor em que foi tirada. */
  tiradaEm: string;
}

export function linhasDaEstampa(f: FormJanela, foto: Foto, responsavel: string): string[] {
  const km = lerKm(f.km);
  return [
    `${diaHoraBrasilia(foto.tiradaEm)} (Brasília)`,
    `${f.rodovia || "Rodovia por informar"} km ${km === null ? "por informar" : formatKm(km)}`,
    linhaLocal(f.ponto && { lat: f.ponto.latitude, lng: f.ponto.longitude }),
    `Janela de pavimento ${codigoProvisorio("janela", f.id)}`,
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
