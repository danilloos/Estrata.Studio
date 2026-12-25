/**
 * Terreno do perfil lido da superfície topográfica carregada (cálculo puro).
 *
 * O banco amostra a superfície ao longo do eixo (a cada `PASSO_PERFIL_M` m) e devolve, por km, a cota medida mais próxima do
 * eixo até `RAIO_PERFIL_M` m, ou nada. Aqui se decide o que vira terreno na tela. Regra, sem exceção:
 *   - Sem superfície publicada, ou com superfície que não tem NENHUMA amostra com cota no intervalo: vale o terreno antigo
 *     (topografia da malha), sem marca de origem.
 *   - Com ao menos uma amostra com cota: o terreno do intervalo INTEIRO é o da superfície, e só dela. Amostra sem cota (nenhuma
 *     medida a até 5 m do eixo) não vira ponto e NÃO é preenchida com o terreno antigo nem interpolada: a linha é interrompida
 *     ali (`quebraAntes` no primeiro ponto depois do vão). A regra dos 0,2 km de `greide.ts` não entra: ela vale para o terreno
 *     antigo, e com amostras a cada 20 m ela ligaria os dois lados de um vão de 40 m.
 */

import type { PontoTerrenoIntervalo, TerrenoSuperficie } from "./perfil_intervalo";

/** Distância máxima do eixo, em metros, para uma medida valer no perfil. Igual ao raio padrão do banco (`superficie_perfil_no_eixo`). */
export const RAIO_PERFIL_M = 5;
/** Passo da amostragem ao longo do eixo, em metros. */
export const PASSO_PERFIL_M = 20;
/** `trecho` dos pontos que vêm da superfície: ela só conhece o km da concessão, então `kmSnv` repete o km do marco. */
export const SUPERFICIE_TRECHO = "superficie";

/** Um km amostrado no eixo; `cota` nula = nenhuma medida a até `RAIO_PERFIL_M` m. */
export interface AmostraSuperficie {
  km: number;
  cota: number | null;
}

export interface OrigemSuperficie {
  nome: string;
  /** Data do levantamento (AAAA-MM-DD); nula quando a superfície e os arquivos não a trazem. */
  dtLevantamento: string | null;
}

export interface TerrenoDoPerfil {
  terreno: PontoTerrenoIntervalo[];
  /** Ausente = o terreno é o antigo. */
  terrenoSuperficie?: TerrenoSuperficie;
}

export function mesclarTerrenoComSuperficie(p: {
  terreno: PontoTerrenoIntervalo[];
  amostras: readonly AmostraSuperficie[] | null;
  superficie: OrigemSuperficie;
}): TerrenoDoPerfil {
  const amostras = [...(p.amostras ?? [])].sort((a, b) => a.km - b.km);
  if (!amostras.some((a) => a.cota !== null)) return { terreno: p.terreno };
  const terreno: PontoTerrenoIntervalo[] = [];
  let vao = false;
  let temLacuna = false;
  for (const a of amostras) {
    if (a.cota === null) {
      vao = true;
      temLacuna = true;
      continue;
    }
    const ponto: PontoTerrenoIntervalo = { km: a.km, cota: a.cota, trecho: SUPERFICIE_TRECHO, kmSnv: a.km };
    // Vão no começo do intervalo não quebra nada (não há ponto antes dele).
    if (vao && terreno.length > 0) ponto.quebraAntes = true;
    vao = false;
    terreno.push(ponto);
  }
  return { terreno, terrenoSuperficie: { nome: p.superficie.nome, dtLevantamento: p.superficie.dtLevantamento, temLacuna } };
}
