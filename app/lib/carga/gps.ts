/**
 * Leitura do GPS do celular na emissão do ticket (T-250 fatia 4b, DECISÃO-74/81). Só roda no
 * navegador. O app só manda lat/lng/precisão; a distância até a usina é calculada no banco.
 */
import { NOME_PRODUTO } from "@/lib/brand";

export type LeituraGps =
  /** `lidoEm`: horário da leitura (epoch ms, DECISÃO-84). */
  | { ok: true; lat: number; lng: number; precisaoM: number; lidoEm?: number }
  | { ok: false; motivo: "negado" | "indisponivel" | "tempo" | "sem_suporte" };

/** DECISÃO-84: ao gravar, vale a leitura de até 2 minutos (a leitura começa quando o formulário abre). */
export const GPS_REUSO_MS = 120_000;

/** A leitura ainda vale para gravar? Sem horário, falha ou mais velha que 2 min = ler de novo. */
export function leituraRecente(g: LeituraGps | null, agoraMs: number): Extract<LeituraGps, { ok: true }> | null {
  if (!g || !g.ok || g.lidoEm == null) return null;
  return agoraMs - g.lidoEm <= GPS_REUSO_MS ? g : null;
}

/** Alta precisão, sem posição em cache, 20 s para o GPS fixar. */
export const GPS_OPCOES: PositionOptions = Object.freeze({ enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });

const MOTIVO_POR_CODIGO: Record<number, "negado" | "indisponivel" | "tempo"> = { 1: "negado", 2: "indisponivel", 3: "tempo" };

export function geolocalizacaoDoNavegador(): Geolocation | undefined {
  return typeof navigator !== "undefined" && navigator.geolocation ? navigator.geolocation : undefined;
}

export function lerLocalizacao(geo: Geolocation | undefined = geolocalizacaoDoNavegador()): Promise<LeituraGps> {
  if (!geo) return Promise.resolve({ ok: false, motivo: "sem_suporte" });
  return new Promise((resolve) => {
    geo.getCurrentPosition(
      (p) => resolve({
        ok: true, lat: p.coords.latitude, lng: p.coords.longitude, precisaoM: p.coords.accuracy,
        lidoEm: Number.isFinite(p.timestamp) ? p.timestamp : Date.now(),
      }),
      (e) => resolve({ ok: false, motivo: MOTIVO_POR_CODIGO[e.code] ?? "indisponivel" }),
      GPS_OPCOES
    );
  });
}

export const MSG_GPS: Readonly<Record<"negado" | "indisponivel" | "tempo" | "sem_suporte", string>> = Object.freeze({
  negado: `Libere a localização do navegador para o ${NOME_PRODUTO} (permissão negada).`,
  indisponivel: "Libere a localização: o celular não conseguiu sinal de GPS.",
  tempo: "Libere a localização: o GPS demorou demais para responder.",
  sem_suporte: "Libere a localização: este navegador não informa a posição.",
});
