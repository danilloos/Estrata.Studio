import { conferirCodigoCarga } from "@/lib/domain/carga/codigo";
import { getSlugDaCarga } from "@/lib/lgpd/politica_queries";
import { ANCORA_MOTORISTA, ROTA_PRIVACIDADE, rotaPoliticaCliente } from "@/lib/lgpd/termos";

export const dynamic = "force-dynamic";

/**
 * `/c/<código>/privacidade` (T-269): sem login, leva à política do cliente dono da carga (seção do motorista).
 * É o link da mensagem "Enviar ao motorista" e do ticket público. Código inválido ou carga inexistente: nota da
 * VDC. Não revela nada além do destino (o slug do cliente já é público).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const conf = conferirCodigoCarga(codigo);
  const slug = conf.ok ? await getSlugDaCarga(conf.codigo) : null;
  const destino = slug ? rotaPoliticaCliente(slug, ANCORA_MOTORISTA) : ROTA_PRIVACIDADE;
  // Location relativo: atrás do proxy do Render, `req.url` traz o host interno.
  return new Response(null, { status: 307, headers: { Location: destino } });
}
