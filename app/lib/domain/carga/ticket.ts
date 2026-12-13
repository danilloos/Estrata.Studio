/**
 * Link do ticket digital da carga (T-250, SPECS §Lote-Usina L6/L7). Puro: a base de URL
 * vem do chamador (`APP_URL`).
 * QR = `<base>/c/<código>?destino=<RODOVIA>-km-<km com 3 casas>`: qualquer câmera mostra o km.
 */

export function destinoNoLink(rodovia: string, km: number): string {
  return `${rodovia.toUpperCase().replace(/\s+/g, "")}-km-${km.toFixed(3)}`;
}

export function urlTicketCarga(base: string, codigo: string, rodovia: string, km: number): string {
  return `${base.replace(/\/+$/, "")}/c/${codigo}?destino=${destinoNoLink(rodovia, km)}`;
}

/**
 * Link da política de privacidade do cliente dono da carga, seção do motorista (T-269): `/c/<código>/privacidade`
 * no mesmo site do ticket; a rota resolve o cliente. Sem dado pessoal no link.
 */
export function urlPrivacidadeMotorista(urlTicket: string, codigo: string): string | null {
  try {
    return `${new URL(urlTicket).origin}/c/${codigo}/privacidade`;
  } catch {
    return null;
  }
}

export function mensagemMotorista(args: { codigo: string; placa: string; destino: string; url: string }): string {
  const base = `Ticket da carga ${args.codigo} (placa ${args.placa}). Destino: ${args.destino}. ${args.url}`;
  // T-259 (DECISÃO-87 D7): linha de privacidade no fim da mensagem enviada ao motorista.
  const priv = urlPrivacidadeMotorista(args.url, args.codigo);
  return priv ? `${base}\nSeus dados (nome e WhatsApp) são usados só para identificar esta carga. Saiba mais: ${priv}` : base;
}
