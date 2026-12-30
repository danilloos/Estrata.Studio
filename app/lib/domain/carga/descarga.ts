/**
 * Descarga pela carga (T-250 fatia 6, DECISÃO-90, SPECS §Lote-Usina L39). Puro: leitura do código (QR do
 * ticket ou digitado), linhas da estampa da foto da descarga e situação da temperatura na chegada.
 */
import { formatDecimalVariavel, formatKm, formatDecimal, hojeLocal, OFFSET_BRASILIA } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { conferirCodigoCarga, type ConferenciaCodigo } from "./codigo";
import { dataHoraBrasilia, linhaLocal } from "./estampa";

/**
 * Código da carga a partir do que a câmera leu ou o apontador digitou. O QR é o link do ticket
 * (`.../c/XXXX-XXXX?destino=...`, L6); texto sem `/c/` é tratado como código digitado. A conferência Luhn
 * vem antes de qualquer consulta ao servidor.
 */
export function codigoDaLeitura(texto: string): ConferenciaCodigo {
  const bruto = (texto ?? "").trim();
  const m = /\/c\/([^/?#]+)/i.exec(bruto);
  if (!m) return conferirCodigoCarga(/^https?:\/\//i.test(bruto) ? "" : bruto);
  let trecho = m[1];
  try {
    trecho = decodeURIComponent(trecho);
  } catch {
    // percent-encoding malformado: confere o texto como veio (a conferência recusa)
  }
  return conferirCodigoCarga(trecho);
}

export interface DadosEstampaDescarga {
  /** Momento da captura (data e hora saem em Brasília). */
  capturadaEm: Date;
  placa: string;
  codigo: string;
  usina: string;
  traco: string;
  pesoT: number | null;
  /** Faixa já com o rótulo de tela. */
  descarga: { rodovia: string; km: number | null; faixa: string };
  temperaturaC: number | null;
  localizacao: { lat: number; lng: number } | null;
}

/** Linhas da estampa da foto da descarga: data/hora, placa, código, usina/traço, peso, local, chegada, GPS. */
export function linhasEstampaDescarga(d: DadosEstampaDescarga): string[] {
  const km = d.descarga.km === null ? "—" : formatKm(d.descarga.km);
  const peso = d.pesoT === null ? "—" : `${formatDecimal(d.pesoT, 3)} t`;
  const temp = d.temperaturaC === null ? "—" : `${formatDecimalVariavel(d.temperaturaC)} °C`;
  return [
    dataHoraBrasilia(d.capturadaEm),
    `Placa ${formatarPlaca(d.placa)}`,
    `Carga ${d.codigo}`,
    `${d.usina} · Traço ${d.traco}`,
    `Peso ${peso}`,
    `Descarga ${d.descarga.rodovia} km ${km} · ${d.descarga.faixa}`,
    `Chegada ${temp}`,
    linhaLocal(d.localizacao),
  ];
}

const CASAS_AREA = 1000;

/** 6b: área da aplicação ao fechar — a área informada ou comprimento × largura (m); nulo = sem dado válido. */
export function areaDaAplicacao(m: { area: number | null; comprimento: number | null; largura: number | null }): number | null {
  if (m.area !== null && Number.isFinite(m.area) && m.area > 0) return m.area;
  if (m.comprimento === null || m.largura === null) return null;
  const a = Math.round(m.comprimento * m.largura * CASAS_AREA) / CASAS_AREA;
  return Number.isFinite(a) && a > 0 ? a : null;
}

const FOLGA_FUTURO_MS = 5 * 60_000;
const DIA_MS = 24 * 60 * 60_000;
const HORA_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * 6c: data e hora da descarga a partir de UM instante (`agora`). Hora não editada = o próprio instante. Hora
 * digitada "HH:MM" = hoje em Brasília; se isso cair mais de 5 min no futuro (23:58 digitado às 00:02), é de
 * ontem. Nulo = hora inválida.
 */
export function dataHoraDaDescarga(horaDigitada: string | null, agora: Date): string | null {
  if (horaDigitada === null) return agora.toISOString();
  if (!HORA_REGEX.test(horaDigitada)) return null;
  const hoje = `${hojeLocal(agora)}T${horaDigitada}:00${OFFSET_BRASILIA}`;
  if (Date.parse(hoje) <= agora.getTime() + FOLGA_FUTURO_MS) return hoje;
  return `${hojeLocal(new Date(agora.getTime() - DIA_MS))}T${horaDigitada}:00${OFFSET_BRASILIA}`;
}

/**
 * Hora digitada à frente do relógio (mais que a folga de 5 min): devolve o instante digitado de HOJE para o
 * aparelho pedir confirmação. `dataHoraDaDescarga` grava essa hora como ontem; a virada da meia-noite
 * (23:58 digitado às 00:02, ontem a menos de 2 h) é legítima e não pede confirmação. Nulo = sem pergunta.
 */
export function horaDescargaNoFuturo(horaDigitada: string | null, agora: Date): string | null {
  if (horaDigitada === null || !HORA_REGEX.test(horaDigitada)) return null;
  const hoje = `${hojeLocal(agora)}T${horaDigitada}:00${OFFSET_BRASILIA}`;
  if (Date.parse(hoje) <= agora.getTime() + FOLGA_FUTURO_MS) return null;
  const ontem = Date.parse(`${hojeLocal(new Date(agora.getTime() - DIA_MS))}T${horaDigitada}:00${OFFSET_BRASILIA}`);
  return agora.getTime() - ontem <= 2 * 60 * 60_000 ? null : hoje;
}

export type SituacaoTemperatura = "dentro" | "abaixo" | "acima" | "desconhecida";

/** Faixa da chegada (mínima de compactação até o teto da saída); fora = carga recusada na pista. */
export function situacaoTemperatura(t: number | null, faixa: { min: number; max: number } | null): SituacaoTemperatura {
  if (t === null || !Number.isFinite(t) || !faixa) return "desconhecida";
  if (t < faixa.min) return "abaixo";
  if (t > faixa.max) return "acima";
  return "dentro";
}
