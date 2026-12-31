/**
 * `GET /api/movel/pacote`: o que o aplicativo de campo guarda antes de sair do sinal. Só o que a RLS mostra ao usuário.
 * Listas fixas (materiais, defeitos, faixas) não vêm aqui: já estão no aplicativo.
 */
import { podeEscreverConcessao } from "@/lib/auth";
import type { Pacote } from "@/lib/campo/acesso";
import { fichasDoPacote } from "@/lib/campo/pacote_fichas";
import { comSessaoMovel, erroMovel, faltaAceite, responderMovel } from "@/lib/campo/sessao_movel";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface LinhaProjeto {
  id: string;
  nome: string;
  codigo: string | null;
  rodovias: string[] | null;
  logo_url: string | null;
}

export async function GET(req: Request): Promise<Response> {
  return comSessaoMovel(req, async (user) => {
    const recusa = await faltaAceite(user);
    if (recusa) return recusa;
    const db = await createServerClient();
    const [usuario, cliente, projetos, fichas] = await Promise.all([
      db.from("app_user").select("nome").eq("id", user.id).maybeSingle(),
      db.from("tenant").select("nome, logo_url").maybeSingle(),
      db.from("projeto").select("id, nome, codigo, rodovias, logo_url").is("excluido_em", null).order("nome"),
      fichasDoPacote(db),
    ]);
    const falha = usuario.error ?? cliente.error ?? projetos.error;
    if (falha || !cliente.data || !fichas) {
      logger.warn({ err: falha }, "[movel.pacote] leitura falhou");
      return erroMovel(503, "server_error", "Não foi possível montar os dados do turno. Tente de novo.");
    }
    const linhas = (projetos.data ?? []) as LinhaProjeto[];
    const podeGravar = await Promise.all(linhas.map((p) => podeEscreverConcessao(p.id)));
    const t = cliente.data as { nome: string; logo_url: string | null };
    const corpo: Omit<Pacote, "serverNow"> = {
      ok: true,
      usuario: { id: user.id, nome: (usuario.data as { nome: string | null } | null)?.nome || user.email || "Usuário" },
      cliente: { nome: t.nome, logoUrl: t.logo_url },
      concessoes: linhas.map((p, i) => ({
        id: p.id,
        nome: p.nome,
        codigo: p.codigo,
        logoUrl: p.logo_url,
        rodovias: p.rodovias ?? [],
        podeGravar: podeGravar[i],
      })),
      ...fichas,
    };
    return responderMovel(corpo);
  });
}
