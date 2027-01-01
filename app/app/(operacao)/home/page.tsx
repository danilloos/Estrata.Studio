import { HomeMapFirst } from "@/components/home/HomeMapFirst";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { AcessosDaObra, AvisoAcesso, AvisoPacote } from "@/components/home/AcessosDaObra";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ehSoLaboratorio, getActiveObraId, podeCancelarRemessa, podeEscrever, podeValidarFicha, podeVerLotes, podeVerRelatorios } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { getHomeAcessos, getHomeAlertas, getHomeCadeia, getHomeKpis, getHomeTrechos } from "@/lib/home/queries";
import {
  atalhosDaHome,
  AVISO_SEM_ACESSO_TELA,
  AVISO_SEM_RELATORIOS,
  TEXTO_AVISO_SEM_ACESSO_TELA,
  TEXTO_AVISO_SEM_RELATORIOS,
} from "@/lib/home/schema";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { getObraNc } from "@/lib/mapas/queries";
import { countTarefasAtivasUsuario } from "@/lib/tarefa/queries";
import { contar } from "@/lib/domain/testemunho/envio";
import { avisosDeAmostra } from "@/lib/amostra_campo/queries";
import { avisosDeRecebimento } from "@/lib/testemunho/recebimento";
import { fichasComGmmMudada } from "@/lib/ficha/gmm_leitura";
import { contasComAviso } from "@/lib/ligante_conta/aviso";
import { textoAvisoSaldo } from "@/lib/ligante_conta/status";

/** Quantas fichas o aviso de densidade máxima mostra pelo código; as outras entram na contagem. */
const MAX_FICHAS_AVISO = 5;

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
        <h1 className="font-display text-app-h1 text-forest-ink">Visão geral</h1>
        <p className="text-app-body text-lichen mt-2">Selecione uma obra para ver o resumo consolidado.</p>
      </div>
    );
  }

  const supabase = await createServerClient();
  // Campo: a taxa de NC é indicador de relatório; fiscal da usina e apontador não a recebem (nem a consulta roda).
  const verRelatorios = await podeVerRelatorios(activeObraId);
  // O atalho "Novo lote" leva a /lotes: some para quem a guarda dessa rota barra.
  const [verLotes, escreve] = await Promise.all([podeVerLotes(activeObraId), podeEscrever(activeObraId)]);
  // Junto com as outras leituras: a obra, e o aviso de testemunho danificado ou ausente (0245), só para quem dá ciência.
  const lerObra = async () => {
    const { data } = await supabase.from("obra").select("nome, projeto_id").eq("id", activeObraId).maybeSingle();
    const projetoId = data?.projeto_id;
    const [testemunhos, amostras] = projetoId ? await Promise.all([avisosDeRecebimento(projetoId), avisosDeAmostra(projetoId)]) : [0, 0];
    const decide = testemunhos + amostras > 0 && (await podeCancelarRemessa(projetoId));
    return { nome: data?.nome ?? null, avisosTestemunho: decide ? testemunhos : 0, avisosAmostra: decide ? amostras : 0 };
  };
  const [{ nome: obraNome, avisosTestemunho, avisosAmostra }, tarefasAtivas, kpis, cadeia, alertas, trechos, obraNc, acessos, gmmMudada, avisoLigante, cadastros] = await Promise.all([
    lerObra(),
    countTarefasAtivasUsuario(),
    getHomeKpis(activeObraId, verRelatorios),
    // Campo: o cartão "Ensaios" da cadeia (e a consulta dele) só para quem vê relatórios.
    getHomeCadeia(activeObraId, verRelatorios),
    getHomeAlertas(activeObraId),
    getHomeTrechos(activeObraId),
    getObraNc(activeObraId, verRelatorios),
    // T-281 G: acessos desta obra, ou a principal se a obra ativa é um acesso.
    getHomeAcessos(activeObraId),
    // Densidade máxima corrigida depois da validação: só quem valida é avisado (DECISÃO-474).
    podeValidarFicha(activeObraId).then((pode) => (pode ? fichasComGmmMudada(activeObraId) : [])),
    // Saldo de ligante baixo ou negativo nas usinas que a sessão gere: só avisa, nunca bloqueia (DECISÃO-481).
    contasComAviso(),
    // Cadastro que trava o trabalho de quem está na sessão, com o atalho ou o nome de quem resolve (DECISÃO-524).
    cadastrosPendentes(activeObraId),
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
      {(temAcessos || avisosTestemunho > 0 || avisosAmostra > 0 || gmmMudada.length > 0 || avisoLigante || avisoSemRelatorios || avisoSemAcessoTela || cadastros?.length !== 0) && (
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
          <CadastrosPendentes pendencias={cadastros} obraId={activeObraId} titulo="Cadastros que faltam" />
          {avisosTestemunho > 0 && (
            <aside role="status" className="rounded-card bg-section-overview px-4 py-1 text-forest-ink">
              <Link href="/sondagens/testemunho/envios" className="inline-flex min-h-[44px] items-center text-app-body underline underline-offset-2">
                {contar(avisosTestemunho, "testemunho chegou danificado ou não chegou", "testemunhos chegaram danificados ou não chegaram")} ao laboratório. Ver envios
              </Link>
            </aside>
          )}
          {avisosAmostra > 0 && (
            <aside role="status" className="rounded-card bg-section-overview px-4 py-1 text-forest-ink">
              <Link href="/amostras" className="inline-flex min-h-[44px] items-center text-app-body underline underline-offset-2">
                {contar(avisosAmostra, "amostra chegou com problema ao laboratório e espera", "amostras chegaram com problema ao laboratório e esperam")} sua decisão. Ver amostras
              </Link>
            </aside>
          )}
          {avisoLigante && (
            <aside role="status" className="rounded-card bg-section-overview px-4 py-1 text-forest-ink">
              <Link href="/ligantes" className="inline-flex min-h-[44px] items-center text-app-body underline underline-offset-2">
                {avisoLigante === "indisponivel" ? "Não foi possível ler o saldo das contas de ligante." : textoAvisoSaldo(avisoLigante)} Ver ligantes
              </Link>
            </aside>
          )}
          {gmmMudada.length > 0 && (
            <aside role="status" className="rounded-card bg-section-overview px-4 pt-3 pb-1 text-app-body text-forest-ink">
              <p>
                {contar(gmmMudada.length, "ficha validada usa", "fichas validadas usam")} uma densidade máxima cujo ensaio de origem mudou depois ou está em
                correção. O resultado validado não foi alterado. Confira e, se precisar, repita o ensaio.
              </p>
              <ul className="flex flex-wrap gap-x-4">
                {gmmMudada.slice(0, MAX_FICHAS_AVISO).map((f) => (
                  <li key={f.id}>
                    <Link href={`/fichas/${f.id}`} className="inline-flex min-h-[44px] items-center underline underline-offset-2">
                      {f.codigo}
                    </Link>
                  </li>
                ))}
                {gmmMudada.length > MAX_FICHAS_AVISO && (
                  <li className="inline-flex min-h-[44px] items-center">{`e mais ${gmmMudada.length - MAX_FICHAS_AVISO}`}</li>
                )}
              </ul>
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
        obraNome={obraNome}
        tarefasAtivas={tarefasAtivas}
        kpis={kpis}
        cadeia={cadeia}
        alertas={alertas}
        trechos={trechos}
        obraNc={obraNc}
        atalhos={atalhosDaHome(verRelatorios, verLotes, escreve)}
        verRelatorios={verRelatorios}
      />
    </>
  );
}
