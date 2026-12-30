// Pontos de cota do terreno a partir de um LandXML lido. Cálculo puro (sem banco, sem I/O).
import { amostrarEixo, cotaNaEstaca } from "./geometria";
import type { Alinhamento, DadosLandXml, PerfilTerreno } from "./tipos";

export interface PontoCota {
  alinhamento: string;
  /** Estaca em metros. */
  estaca: number;
  /** Norte, metros. */
  n: number;
  /** Leste, metros. */
  e: number;
  /** Cota do terreno, metros (3 casas). */
  cota: number;
}

export interface OpcoesPontos {
  /** Passo entre pontos, em metros. Padrão 20. */
  passoM?: number;
  /** Nome do perfil de terreno a usar quando o alinhamento tiver mais de um. */
  perfil?: string;
}

export interface ResumoAlinhamentoPontos {
  alinhamento: string;
  gerados: number;
  pulados: number;
}

/** De onde veio a cota: perfil de terreno do alinhamento ou superfície (modelo do terreno). */
export type OrigemCota = "perfil" | "superficie";

export interface ResultadoPontos {
  /** Só preenchido por `pontosDeCotaPorSuperficie` (`"superficie"`). */
  origem?: OrigemCota;
  pontos: PontoCota[];
  avisos: string[];
  resumo: ResumoAlinhamentoPontos[];
}

export interface CorpoPonto {
  n: number;
  e: number;
  cota: number;
}

export const PASSO_PADRAO_M = 20;

const arred3 = (v: number) => Math.round(v * 1000) / 1000;

function escolherPerfil(a: Alinhamento, nome: string | undefined, avisos: string[]): PerfilTerreno | null {
  if (a.perfisTerreno.length === 0) {
    avisos.push(`Alinhamento "${a.nome}": sem perfil de terreno; nenhum ponto gerado.`);
    return null;
  }
  if (nome !== undefined) {
    const achado = a.perfisTerreno.find((p) => p.nome === nome);
    if (!achado) {
      avisos.push(`Alinhamento "${a.nome}": perfil de terreno "${nome}" não encontrado; nenhum ponto gerado.`);
      return null;
    }
    return achado;
  }
  if (a.perfisTerreno.length > 1) {
    avisos.push(
      `Alinhamento "${a.nome}": ${a.perfisTerreno.length} perfis de terreno; usado o primeiro ("${a.perfisTerreno[0].nome}").`,
    );
  }
  return a.perfisTerreno[0];
}

/** Pontos {alinhamento, estaca, n, e, cota} a cada `passoM` mais o ponto final. */
export function pontosDeCota(dados: DadosLandXml, opcoes: OpcoesPontos = {}): ResultadoPontos {
  const passoM = opcoes.passoM ?? PASSO_PADRAO_M;
  const pontos: PontoCota[] = [];
  const avisos: string[] = [];
  const resumo: ResumoAlinhamentoPontos[] = [];

  if (!(passoM > 0) || !Number.isFinite(passoM)) {
    avisos.push(`Passo inválido (${passoM}); nenhum ponto gerado.`);
    return { pontos, avisos, resumo };
  }

  for (const a of dados.alinhamentos) {
    if (a.erro) {
      avisos.push(`Alinhamento "${a.nome}": não lido (${a.erro}); nenhum ponto gerado.`);
      resumo.push({ alinhamento: a.nome, gerados: 0, pulados: 0 });
      continue;
    }
    const perfil = escolherPerfil(a, opcoes.perfil, avisos);
    if (!perfil) {
      resumo.push({ alinhamento: a.nome, gerados: 0, pulados: 0 });
      continue;
    }
    let gerados = 0;
    let pulados = 0;
    for (const p of amostrarEixo(a, passoM)) {
      const cota = cotaNaEstaca(perfil, p.estaca);
      if (cota === null || !Number.isFinite(cota) || !Number.isFinite(p.norte) || !Number.isFinite(p.leste)) {
        pulados++;
        continue;
      }
      pontos.push({ alinhamento: a.nome, estaca: p.estaca, n: arred3(p.norte), e: arred3(p.leste), cota: arred3(cota) });
      gerados++;
    }
    resumo.push({ alinhamento: a.nome, gerados, pulados });
  }
  return { pontos, avisos, resumo };
}

/**
 * Pontos {alinhamento, estaca, n, e, cota} a cada `passoM` mais o ponto final, com a cota dada por `cota(n, e)`
 * (por exemplo `cotaNoPonto` sobre a superfície). Ponto sem cota é pulado e contado. Todos os alinhamentos saem na mesma lista.
 */
export function pontosDeCotaPorSuperficie(
  dados: DadosLandXml,
  cota: (n: number, e: number) => number | null,
  opcoes: { passoM?: number } = {},
): ResultadoPontos {
  const passoM = opcoes.passoM ?? PASSO_PADRAO_M;
  const pontos: PontoCota[] = [];
  const avisos: string[] = [];
  const resumo: ResumoAlinhamentoPontos[] = [];

  if (!(passoM > 0) || !Number.isFinite(passoM)) {
    avisos.push(`Passo inválido (${passoM}); nenhum ponto gerado.`);
    return { origem: "superficie", pontos, avisos, resumo };
  }
  for (const a of dados.alinhamentos) {
    if (a.erro) {
      avisos.push(`Alinhamento "${a.nome}": não lido (${a.erro}); nenhum ponto gerado.`);
      resumo.push({ alinhamento: a.nome, gerados: 0, pulados: 0 });
      continue;
    }
    let gerados = 0;
    let pulados = 0;
    for (const p of amostrarEixo(a, passoM)) {
      const c = Number.isFinite(p.norte) && Number.isFinite(p.leste) ? cota(p.norte, p.leste) : null;
      if (c === null || !Number.isFinite(c)) {
        pulados++;
        continue;
      }
      pontos.push({ alinhamento: a.nome, estaca: p.estaca, n: arred3(p.norte), e: arred3(p.leste), cota: arred3(c) });
      gerados++;
    }
    resumo.push({ alinhamento: a.nome, gerados, pulados });
  }
  return { origem: "superficie", pontos, avisos, resumo };
}

/** Corpo `p_pontos` do banco: array de {n, e, cota}, na mesma ordem dos pontos. */
export function corpoPontos(pontos: PontoCota[]): CorpoPonto[] {
  return pontos.map((p) => ({ n: p.n, e: p.e, cota: p.cota }));
}
