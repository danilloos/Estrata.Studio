import "server-only";

import { ehSoLaboratorio } from "@/lib/auth";
import { classificarErroBanco } from "@/lib/db/erro";
import { listFeCodesHabilitadasPorObra } from "@/lib/fe_habilitada/queries";
import { resolverGmm } from "@/lib/ficha/gmm_ref";
import { listarGmmValidadas } from "@/lib/ficha/gmm_leitura";
import { lerTracos, rotuloDoTraco } from "@/lib/ficha/traco";
import { listarFe02Validadas } from "@/lib/ficha/valores_projeto";
import { getLimitesFichaFlatValues } from "@/lib/limite_aceite/ficha_gates";
import { lerLimitesDoUsuario } from "@/lib/limite_aceite/queries";
import { logger } from "@/lib/logger";
import type { createServerClient } from "@/lib/supabase-server";
import type { ObraPacote, Pacote } from "./acesso";
import { FICHAS_CAMPO } from "./protocolo";

/**
 * O que as fichas de ensaio precisam no aparelho sem sinal: obras em que a pessoa preenche ficha, ensaios ligados,
 * limites, misturas, ensaios de compactação e equipamentos. `null` = alguma leitura falhou: o pacote inteiro é refeito
 * depois, para o aparelho não ficar com uma lista pela metade.
 */
export async function fichasDoPacote(
  db: Awaited<ReturnType<typeof createServerClient>>
): Promise<Pick<Pacote, "obras" | "equipamentos"> | null> {
  const lab = await ehSoLaboratorio();
  const [lidas, aparelhos, alvos, limites] = await Promise.all([
    lab ? db.from("vw_laboratorio_obra").select("id, nome").order("nome") : db.from("obra").select("id, nome, projeto_id").is("excluido_em", null).order("nome"),
    lab
      ? db.from("vw_laboratorio_equipamento").select("id, codigo, descricao").eq("ativo", true).order("codigo")
      : db.from("equipamento").select("id, codigo, descricao, data_validade").is("excluido_em", null).eq("ativo", true).order("codigo"),
    db.from(lab ? "vw_laboratorio_projeto_dosagem" : "projeto_dosagem").select("id, temperatura_alvo"),
    lerLimitesDoUsuario(),
  ]);
  const erro = lidas.error ?? aparelhos.error ?? alvos.error;
  if (erro) {
    logger.warn({ err: erro, classe: classificarErroBanco(erro) }, "[movel.pacote] fichas");
    return null;
  }
  const todas = (lidas.data ?? []) as { id: string; nome: string; projeto_id?: string | null }[];
  const permissoes = await Promise.all(todas.map((o) => db.rpc("pode_preencher_ficha", { p_obra: o.id })));
  if (permissoes.some((p) => p.error)) return null;
  const obras = todas.filter((_, i) => permissoes[i]!.data);
  const ligadas = await listFeCodesHabilitadasPorObra(obras.map((o) => o.id));
  const alvo = new Map(((alvos.data ?? []) as { id: string; temperatura_alvo: number | string | null }[]).map((t) => [t.id, t.temperatura_alvo]));

  const montadas = await Promise.all(
    obras.map(async (o): Promise<ObraPacote | null> => {
      const ensaios = FICHAS_CAMPO.filter((fe) => ligadas[o.id]?.includes(fe));
      const [tracos, gmms, fe02, lims] = await Promise.all([
        lerTracos(o.id),
        listarGmmValidadas(o.id),
        listarFe02Validadas(o.id),
        Promise.all(ensaios.map((fe) => getLimitesFichaFlatValues(fe, o.id, undefined, limites))),
      ]);
      if (!tracos || !gmms) return null;
      return {
        id: o.id,
        nome: o.nome,
        concessaoId: o.projeto_id ?? null,
        ensaios,
        limites: Object.fromEntries(ensaios.map((fe, i) => [fe, lims[i]!])),
        tracos: tracos
          .filter((t) => t.ativo && t.status !== "obsoleto")
          .map((t) => ({
            id: t.id,
            rotulo: rotuloDoTraco(t),
            temperaturaAlvo: alvo.get(t.id) == null ? null : Number(alvo.get(t.id)),
            gmm: resolverGmm(null, t.id, gmms).opcao?.gmm ?? null,
          })),
        fe02,
      };
    })
  );
  if (montadas.some((o) => o === null)) return null;
  return {
    obras: montadas as ObraPacote[],
    equipamentos: ((aparelhos.data ?? []) as { id: string; codigo: string; descricao: string; data_validade?: string | null }[]).map((e) => ({
      id: e.id,
      codigo: e.codigo,
      descricao: e.descricao,
      validade: e.data_validade ?? null,
    })),
  };
}
