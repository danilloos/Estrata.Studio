/**
 * Estampa da foto do caminhão na saída (T-250 fatia 4b, DECISÃO-74/81, SPECS §Lote-Usina L26/L36).
 * Puro: monta o texto e escolhe a logo; o desenho no canvas fica em `components/carga/estamparFoto.ts`.
 */
import { formatDecimal, formatKm, FUSO_PADRAO } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";

export interface DadosEstampa {
  /** Momento da captura (data e hora saem em Brasília). */
  capturadaEm: Date;
  placa: string;
  usina: string;
  traco: string;
  pesoT: number | null;
  /** Sentido e faixa já com o rótulo de tela. */
  destino: { rodovia: string; km: number | null; sentido: string; faixa: string };
  localizacao: { lat: number; lng: number } | null;
}

const CASAS_COORDENADA = 6;

/** "Local lat, lng" com 6 casas ou "Sem localização" (saída e descarga, T-250 6). */
export function linhaLocal(localizacao: { lat: number; lng: number } | null): string {
  return localizacao
    ? `Local ${localizacao.lat.toFixed(CASAS_COORDENADA)}, ${localizacao.lng.toFixed(CASAS_COORDENADA)}`
    : "Sem localização";
}

export function dataHoraBrasilia(d: Date): string {
  const data = d.toLocaleDateString("pt-BR", { timeZone: FUSO_PADRAO, day: "2-digit", month: "2-digit", year: "numeric" });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: FUSO_PADRAO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${data} ${hora} (Brasília)`;
}

/** Linhas da estampa, na ordem da DECISÃO-74: data/hora, placa, usina, traço, peso, destino, localização. */
export function linhasEstampa(d: DadosEstampa): string[] {
  const km = d.destino.km === null ? "—" : formatKm(d.destino.km);
  const peso = d.pesoT === null ? "—" : `${formatDecimal(d.pesoT, 3)} t`;
  const local = linhaLocal(d.localizacao);
  return [
    dataHoraBrasilia(d.capturadaEm),
    `Placa ${formatarPlaca(d.placa)}`,
    `${d.usina} · Traço ${d.traco}`,
    `Peso ${peso}`,
    `Destino ${d.destino.rodovia} km ${km} · ${d.destino.sentido} · ${d.destino.faixa}`,
    local,
  ];
}

export type LogoEstampa = { tipo: "imagem"; url: string } | { tipo: "texto"; texto: string };

/** DECISÃO-81: logo da concessão; sem ela, a do cliente; sem as duas, o nome da concessão em texto. */
export function escolherLogo(args: { projetoLogo: string | null; clienteLogo: string | null; concessao: string }): LogoEstampa {
  const url = [args.projetoLogo, args.clienteLogo].map((u) => (u ?? "").trim()).find((u) => u !== "");
  return url ? { tipo: "imagem", url } : { tipo: "texto", texto: args.concessao };
}

/**
 * Só logo da MESMA origem entra no canvas: imagem de outra origem sem CORS deixa o canvas
 * "tainted" e `toBlob` falha. As logos do app saem por `/api/arquivos/publico/...` (mesma origem).
 */
export function logoDesenhavel(url: string, origem: string): boolean {
  const u = url.trim();
  if (u === "" || u.startsWith("//")) return false;
  try {
    const alvo = new URL(u, origem);
    return (alvo.protocol === "https:" || alvo.protocol === "http:") && alvo.origin === new URL(origem).origin;
  } catch {
    return false;
  }
}
