import type { TicketPublico } from "@/lib/carga/queries";

type Motivo = Extract<TicketPublico, { ok: false }>["motivo"];

/** Frases do ticket público (T-250 fatia 4a). Nunca dizem de quem é a carga. */
export const MENSAGEM_TICKET_PUBLICO: Readonly<Record<Motivo, string>> = Object.freeze({
  conferencia: "Código com erro de digitação: confira os 8 sinais (o último confere os outros).",
  limite: "Muitas consultas seguidas. Espere um minuto e tente de novo.",
  // Fatia 5 (DECISÃO-83): o código confere mas não há registro — a saída pode ter sido feita sem internet.
  nao_encontrado: "Carga ainda não sincronizada. Se o código está certo, o registro chega quando o celular da usina tiver sinal.",
  erro: "Não foi possível consultar agora. Tente de novo em instantes.",
});
