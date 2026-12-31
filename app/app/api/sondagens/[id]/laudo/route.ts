/**
 * `GET /api/sondagens/[id]/laudo` — laudo do testemunho em PDF (0246).
 *
 * Sai na hora, com o que está gravado. Lê tudo pela sessão do usuário (a RLS decide o que ele vê) e confere de novo o que
 * falta: a página só mostra o botão quando pode sair, mas o endereço pode ser aberto direto.
 */
import { NextRequest, NextResponse } from "next/server";
import { podeVerRelatoriosConcessao, SEM_ACESSO_RELATORIOS } from "@/lib/auth";
import { sanitizeFilename } from "@/lib/export/nome_arquivo";
import { renderLaudoTestemunho } from "@/lib/export/pdf/render";
import { logger } from "@/lib/logger";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { listEnsaiosPorCamadas } from "@/lib/sondagem/ensaios";
import { getSondagem } from "@/lib/sondagem/queries";
import { createServerClient } from "@/lib/supabase-server";
import { lerHistorico } from "@/lib/testemunho/historico";
import { faltasDoTestemunho } from "@/lib/testemunho/laudo";
import { z } from "@/lib/zod";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LIMITE_POR_MINUTO = 10;
const SEM_CACHE = { "Cache-Control": "no-store" };
const ID_SCHEMA = z.string().guid();
const recusar = (status: number, error: string, faltas?: string[]) => NextResponse.json({ error, faltas }, { status, headers: SEM_CACHE });

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const id = ID_SCHEMA.safeParse((await props.params).id);
  if (!id.success) return recusar(400, "Identificador inválido");

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return recusar(401, "Não autenticado");
  if (estourouLimite(`testemunho-laudo:${user.id}`, LIMITE_POR_MINUTO, 60_000)) return respostaRateLimit();

  try {
    const s = await getSondagem(id.data);
    if (!s || s.tipo !== "testemunho") return recusar(404, "Testemunho não encontrado");
    if (!(await podeVerRelatoriosConcessao(s.projeto_id))) return recusar(403, SEM_ACESSO_RELATORIOS);

    const camadas = s.camadas.map((c) => ({ id: String(c.id), sufixo: c.sufixo ? String(c.sufixo) : null }));
    const [historico, ensaios, tenant] = await Promise.all([
      lerHistorico(s.id),
      listEnsaiosPorCamadas(camadas.map((c) => c.id)),
      supabase.from("tenant").select("nome, logo_url, cor_acento").maybeSingle(),
    ]);
    const cliente = tenant.data as { nome: string | null; logo_url: string | null; cor_acento: string | null } | null;
    const tenantNome = cliente?.nome?.trim();
    // Leitura incompleta não vira laudo: faltaria ensaio, decisão ou o nome da concessionária sem ninguém notar.
    if (!historico.ok || ensaios.falhou || !tenantNome) {
      logger.error({ err: tenant.error, historico: historico.ok, ensaios: !ensaios.falhou }, "[api.sondagens.laudo] leitura incompleta");
      return recusar(500, "Não foi possível gerar o laudo. Tente de novo.");
    }
    const faltas = faltasDoTestemunho(camadas, ensaios.porCamada, historico.historico);
    if (faltas.length > 0) return recusar(409, "O laudo ainda não pode sair.", faltas);

    const pdf = await renderLaudoTestemunho(
      {
        sondagem: s,
        historico: historico.historico,
        ensaios: ensaios.porCamada,
        geradoEm: new Date().toISOString(),
        tenantNome,
        corAcento: cliente?.cor_acento,
      },
      cliente?.logo_url,
    );
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        ...SEM_CACHE,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${sanitizeFilename(`laudo-${s.codigo}`, "pdf")}"`,
        "Content-Length": String(pdf.length),
      },
    });
  } catch (err) {
    logger.error({ err }, "[api.sondagens.laudo]");
    return recusar(500, "Não foi possível gerar o laudo. Tente de novo.");
  }
}
