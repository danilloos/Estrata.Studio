/**
 * Ticket da carga impresso em térmica de 58 mm (T-250 fatia 8, SPECS §Lote-Usina L5/L40, DECISÃO-95).
 * Puro: monta os bytes ESC/POS; o envio (Web Bluetooth ou RawBT) fica em `lib/impressao/`.
 *
 * Layout (L5): cliente e "TICKET DE CARGA" (DECISÃO-96) → código grande no topo → dados da carga → placa grande → QR do ticket digital (L6)
 * → km de destino grande → 1 via com assinatura do fiscal, do motorista e do apontador.
 * Texto só em ASCII: as térmicas baratas (PT-210) variam de página de código; sem acento é legível em todas.
 */
import { formatDecimal, formatKm } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { dataHoraBrasilia } from "./estampa";

/** Colunas da fonte A numa térmica de 58 mm. A fonte dupla (código, placa, km) usa metade. */
export const COLUNAS_58MM = 32;
const COLUNAS_DUPLA = COLUNAS_58MM / 2;
const TAMANHO_MODULO_QR = 6;
const AVANCO_FINAL = 5;

export interface TicketImpressao {
  codigo: string;
  dataHora: string;
  placa: string;
  pesoT: number;
  temperaturaC: number;
  ticketBalanca: string;
  lote: string;
  usina: string;
  traco: string;
  cliente: string;
  obra: string;
  rodovia: string;
  km: number;
  /** Sentido e faixa já com o rótulo de tela (quem chama resolve o rótulo). */
  sentido: string;
  faixa: string;
  /** Link do ticket digital (`urlTicketCarga`), que vai no QR. */
  url: string;
}

const ESC = 0x1b;
const GS = 0x1d;

/** Sem acento e só ASCII imprimível; "·" vira "-". */
function ascii(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/·/g, "-")
    .replace(/[^\x20-\x7e]/g, "?");
}

/** Quebra por palavra em linhas de até `largura`; palavra maior que a linha é cortada. */
function quebrar(texto: string, largura: number = COLUNAS_58MM): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of ascii(texto).split(/\s+/).filter(Boolean)) {
    for (let p = palavra; p.length > 0; p = p.slice(largura)) {
      const pedaco = p.slice(0, largura);
      if (!atual) atual = pedaco;
      else if (atual.length + 1 + pedaco.length <= largura) atual += ` ${pedaco}`;
      else {
        linhas.push(atual);
        atual = pedaco;
      }
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

const ASSINATURA = "_".repeat(COLUNAS_58MM);
const ASSINANTES = ["Fiscal da usina", "Motorista", "Apontador (recebimento na pista)"];

function linhasDados(t: TicketImpressao): string[] {
  return [
    `Data ${dataHoraBrasilia(new Date(t.dataHora))}`,
    `Obra ${t.obra}`,
    `Usina ${t.usina}`,
    `Lote ${t.lote}`,
    `Traco ${t.traco}`,
    `Peso ${formatDecimal(t.pesoT, 3)} t`,
    `Temperatura ${Math.round(t.temperaturaC)} C`,
    `Balanca ${t.ticketBalanca}`,
    `Destino ${t.rodovia} - ${t.sentido} - ${t.faixa}`,
  ].flatMap((l) => {
    // Continuação recuada: o olho acha o começo de cada dado.
    const [primeira] = quebrar(l);
    return [primeira, ...quebrar(ascii(l).split(/\s+/).filter(Boolean).join(" ").slice(primeira.length), COLUNAS_58MM - 2).map((r) => `  ${r}`)];
  });
}

function linhasAssinatura(): string[] {
  return ASSINANTES.flatMap((quem) => ["", "", "", ASSINATURA, ...quebrar(quem)]);
}

/** Corpo do ticket (fonte normal): dados da carga e as 3 assinaturas, já quebrado em 32 colunas. */
export function linhasTicketImpresso(t: TicketImpressao): string[] {
  return [...linhasDados(t), ...linhasAssinatura()];
}

function bytesTexto(s: string): number[] {
  return Array.from(ascii(s), (c) => c.charCodeAt(0));
}

/** QR nativo ESC/POS (GS ( k): modelo 2, correção M. */
function bytesQr(dado: string): number[] {
  const conteudo = bytesTexto(dado);
  const tamanho = conteudo.length + 3;
  return [
    GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, TAMANHO_MODULO_QR,
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    GS, 0x28, 0x6b, tamanho & 0xff, (tamanho >> 8) & 0xff, 0x31, 0x50, 0x30, ...conteudo,
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

const CENTRO = [ESC, 0x61, 0x01];
const ESQUERDA = [ESC, 0x61, 0x00];
const DUPLA = [GS, 0x21, 0x11];
const NORMAL = [GS, 0x21, 0x00];

function grande(texto: string): number[] {
  return [...CENTRO, ...DUPLA, ...quebrar(texto, COLUNAS_DUPLA).flatMap((l) => [...bytesTexto(l), 0x0a]), ...NORMAL];
}

/** Bytes ESC/POS do ticket completo, prontos para enviar à impressora. */
export function montarTicketEscpos(t: TicketImpressao): Uint8Array {
  const linha = (l: string) => [...bytesTexto(l), 0x0a];
  return Uint8Array.from([
    ESC, 0x40,
    // DECISÃO-96: o ticket é documento do cliente (DECISÃO-102: o cliente é o controlador dos dados).
    ...CENTRO, ...[...quebrar(t.cliente.toUpperCase()), "TICKET DE CARGA"].flatMap((l) => [...bytesTexto(l), 0x0a]),
    ...grande(t.codigo),
    ...ESQUERDA, ...linhasDados(t).flatMap(linha),
    0x0a,
    ...grande(formatarPlaca(t.placa)),
    ...CENTRO, ...bytesQr(t.url), 0x0a,
    ...grande(`KM ${formatKm(t.km)}`),
    ...ESQUERDA, ...linhasAssinatura().flatMap(linha),
    ESC, 0x64, AVANCO_FINAL,
  ]);
}
