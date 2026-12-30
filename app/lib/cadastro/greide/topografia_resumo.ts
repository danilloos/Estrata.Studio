import type { PontoTerreno } from "./schema";

/** Passo do resumo da topografia (m) e distância máxima aceita entre o ponto e o múltiplo (m). */
export const PASSO_RESUMO_M = 100;
export const TOLERANCIA_RESUMO_M = 50;

export const ROTULO_BAIXAR_TOPOGRAFIA = "Baixar topografia do trecho (CSV)";

const metros = (km: number) => Math.round(km * 1000);

/**
 * Resumo da topografia: para cada múltiplo de 100 m dentro do trecho, o ponto real mais próximo (empate: o de menor km).
 * Sem ponto a até 50 m do múltiplo, a linha não existe. Não interpola nem inventa cota.
 */
export function resumoACada100m(pontos: PontoTerreno[], kmIni: number, kmFim: number): PontoTerreno[] {
  if (pontos.length === 0) return [];
  const ord = [...pontos].sort((a, b) => a.km - b.km);
  const m = ord.map((p) => metros(p.km));
  const ini = Math.min(metros(kmIni), metros(kmFim));
  const fim = Math.max(metros(kmIni), metros(kmFim));
  const out: PontoTerreno[] = [];
  let j = 0;
  for (let alvo = Math.ceil(ini / PASSO_RESUMO_M) * PASSO_RESUMO_M; alvo <= fim; alvo += PASSO_RESUMO_M) {
    while (j < m.length - 1 && Math.abs(m[j + 1] - alvo) < Math.abs(m[j] - alvo)) j++;
    if (Math.abs(m[j] - alvo) <= TOLERANCIA_RESUMO_M && out[out.length - 1] !== ord[j]) out.push(ord[j]);
  }
  return out;
}

/** Decimal pt-BR para planilha: vírgula, 3 casas, sem separador de milhar. */
const decimalCsv = (v: number) => v.toFixed(3).replace(".", ",");

/** CSV da topografia completa do trecho: `;`, vírgula decimal, CRLF e marca de ordem de bytes (o Excel abre com acento). */
export function csvTopografia(trecho: string, pontos: PontoTerreno[]): string {
  const linhas = ["Trecho SNV;Km;Cota (m)", ...pontos.map((p) => `${trecho};${decimalCsv(p.km)};${decimalCsv(p.cota)}`)];
  return `﻿${linhas.join("\r\n")}\r\n`;
}

export function nomeArquivoTopografia(trecho: string): string {
  return `topografia-${trecho.replace(/[^\w.-]/g, "_")}.csv`;
}
