import { getClienteDoUsuario } from "@/lib/lgpd/politica_queries";
import { ANCORA_MOTORISTA, ROTA_PRIVACIDADE, rotaPoliticaCliente } from "@/lib/lgpd/termos";

export const dynamic = "force-dynamic";

/**
 * `/aceite/politica` (T-269): logado, leva à política do cliente do usuário (seção do motorista). É o link do
 * aviso de localização, que não sabe o cliente. Rota protegida pelo middleware; sem cliente cai na nota da VDC.
 */
export async function GET() {
  const cliente = await getClienteDoUsuario();
  const destino = cliente ? rotaPoliticaCliente(cliente.slug, ANCORA_MOTORISTA) : ROTA_PRIVACIDADE;
  // Location relativo: atrás do proxy do Render, `req.url` traz o host interno.
  return new Response(null, { status: 307, headers: { Location: destino } });
}
