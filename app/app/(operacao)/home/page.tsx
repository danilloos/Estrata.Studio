import { HomeMapFirst } from "@/components/home/HomeMapFirst";
import { AcessosDaObra, AvisoAcesso, AvisoPacote } from "@/components/home/AcessosDaObra";
import { redirect } from "next/navigation";
import { ehSoLaboratorio, getActiveObraId, podeVerLotes, podeVerRelatorios } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { getHomeAcessos, getHomeAlertas, getHomeCadeia, getHomeKpis, getHomeTrechos } from "@/lib/home/queries";
import {
  atalhosDaHome,
  AVISO_SEM_ACESSO_TELA,
  AVISO_SEM_RELATORIOS,
  TEXTO_AVISO_SEM_ACESSO_TELA,
  TEXTO_AVISO_SEM_RELATORIOS,
} from "@/lib/home/schema";
import { getObraNc } from "@/lib/mapas/queries";
import { countTarefasAtivasUsuario } from "@/lib/tarefa/queries";

/**
 * /home — Dashboard executivo map-first (Fase 8, 2026-08-26).
 *
 * Server Component. Todos os dados são reais (Fase 8.1 aposentou os mocks
 * de `lib/home-data.ts`) — layout map-first delegado a `HomeMapFirst`
 * (client, carrega `HomeMap`/maplibre-gl via `next/dynamic({ssr:false})`).
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const activeObraId = await getActiveObraId();

  if (!activeObraId) {
    // 0227: o laboratório não tem obra ativa; a entrada dele é a lista de fichas.
    if (await ehSoLaboratorio()) redirect("/fichas");
    return (
      <div className="px-4 py-5 lg:px-8 lg:py-7 max-w-[1280px]">
        <h1 className="font-display font-bold text-[26px] text-forest-ink leading-tight">Visão geral</h1>
        <p className="text-app-body text-lichen mt-2">Selecione uma obra para ver o resumo consolidado.</p>
      </div>
    );
  }

  const supabase = await createServerClient();
  // Campo: a taxa de NC é indicador de relatório; fiscal da usina e apontador não a recebem (nem a consulta roda).
  const verRelatorios = await podeVerRelatorios(activeObraId);
  // O atalho "Novo lote" leva a /lotes: some para quem a guarda dessa rota barra.
  const verLotes = await podeVerLotes(activeObraId);
  const [{ data: obra }, tarefasAtivas, kpis, cadeia, alertas, trechos, obraNc, acessos] = await Promise.all([
    supabase.from("obra").select("nome").eq("id", activeObraId).maybeSingle(),
    countTarefasAtivasUsuario(),
    getHomeKpis(activeObraId, verRelatorios),
    // Campo: o cartão "Ensaios" da cadeia (e a consulta dele) só para quem vê relatórios.
    getHomeCadeia(activeObraId, verRelatorios),
    getHomeAlertas(activeObraId),
    getHomeTrechos(activeObraId),
    getObraNc(activeObraId, verRelatorios),
    // T-281 G: acessos desta obra, ou a principal se a obra ativa é um acesso.
    getHomeAcessos(activeObraId),
  ]);
  const { pacote } = acessos;
  const temAcessos = acessos.acessos.length > 0 || acessos.principal !== null || !!pacote;
  // Q-04: `exigirVerRelatorios` manda para cá com `?aviso=sem-relatorios`; só quem de fato não vê relatórios lê o aviso.
  const aviso = (await searchParams)?.aviso;
  const avisoSemRelatorios = !verRelatorios && aviso === AVISO_SEM_RELATORIOS;
  // Campo: o detalhe do lote leva o apontador para cá com este aviso (qualquer perfil lê só o texto).
  const avisoSemAcessoTela = aviso === AVISO_SEM_ACESSO_TELA;

  return (
    <>
      {(temAcessos || avisoSemRelatorios || avisoSemAcessoTela) && (
        <div className="flex flex-col gap-3 px-4 pt-5 lg:px-8 lg:pt-7 max-w-[1600px] mx-auto">
          {avisoSemRelatorios && (
            <aside role="status" data-aviso-sem-relatorios className="rounded-card bg-section-overview px-4 py-3 text-forest-ink">
              <p className="text-app-body">{TEXTO_AVISO_SEM_RELATORIOS}</p>
            </aside>
          )}
          {avisoSemAcessoTela && (
            <aside role="status" data-aviso-sem-acesso-tela className="rounded-card bg-section-overview px-4 py-3 text-forest-ink">
              <p className="text-app-body">{TEXTO_AVISO_SEM_ACESSO_TELA}</p>
            </aside>
          )}
          {/* T-282: acesso do pacote do TH, acesso com principal, ou obra principal com seus acessos. */}
          {pacote ? (
            <div className="flex flex-col gap-3">
              <AvisoPacote rotulo={pacote.rotulo} provisoria={acessos.provisoria} />
              <AcessosDaObra titulo={`Outros acessos do ${pacote.codigo}`} acessos={pacote.irmaos} />
            </div>
          ) : acessos.principal ? (
            <AvisoAcesso principal={acessos.principal} provisoria={acessos.provisoria} />
          ) : (
            <AcessosDaObra acessos={acessos.acessos} />
          )}
        </div>
      )}
      <HomeMapFirst
        obraNome={obra?.nome ?? null}
        tarefasAtivas={tarefasAtivas}
        kpis={kpis}
        cadeia={cadeia}
        alertas={alertas}
        trechos={trechos}
        obraNc={obraNc}
        atalhos={atalhosDaHome(verRelatorios, verLotes)}
        verRelatorios={verRelatorios}
      />
    </>
  );
}
