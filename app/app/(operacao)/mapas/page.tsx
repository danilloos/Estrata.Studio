/**
 * Tela — Mapas (geoanalítica T-154..T-156 + gestão Fase 6).
 *
 * Bloco 1 (T-154..T-157): camadas de ENTIDADE de todos os projetos
 * acessíveis (obras, trechos ativos/inativos, jazidas, usinas, pilhas de
 * RAP, laboratórios) + 9 camadas ANALÍTICAS (bolha de produção de usinas,
 * NCs por obra em três situações, volumes de RAP, calor de aplicação de massa, NF-e por
 * usina, calor de produção por empreiteira, ensaios por laboratório —
 * eventos brutos agregados client-side sob filtro temporal global) no
 * engine WebGL `MapaCamadas`; obra ativa vira centro/zoom inicial.
 *
 * Bloco 2 (Fase 6): 4 camadas de gestão da obra ativa (NC, produção de
 * CAP, estoque de ligante, fresagem) no `MapasConsolidado`.
 */

import { getActiveObraContext, podeVerRelatorios } from "@/lib/auth";
import {
  getObraNc,
  listPatiosFresagemVolume,
  listUsinasEstoque,
  listUsinasProducao,
} from "@/lib/mapas/queries";
import {
  loadCamadasAnaliticas,
  loadCamadasEntidade,
} from "@/lib/mapas/camadas_analiticas/queries";
import { normalizarDia, resolverJanela } from "@/lib/mapas/camadas_analiticas/janela";
import { MapaCamadas } from "@/components/mapas/MapaCamadas";
import { MapasConsolidado } from "./MapasConsolidado";

/**
 * T-49 — o filtro temporal vive na URL (`?de=&ate=`), não em estado local.
 *
 * Motivo: enquanto era estado do client, o servidor buscava o histórico
 * inteiro de todas as obras acessíveis e o filtro só escondia no navegador.
 * Com a janela na URL, o recorte vai junto no `gte`/`lt` de cada camada — e
 * de quebra o filtro fica compartilhável/bookmarkável.
 */
export default async function MapasPage({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string }>;
}) {
  const sp = await searchParams;
  // `normalizarDia` descarta qualquer coisa que não seja `yyyy-mm-dd` real —
  // searchParam é entrada não confiável.
  const janela = resolverJanela({
    inicio: normalizarDia(sp.de),
    fim: normalizarDia(sp.ate),
  });

  const { obraId } = await getActiveObraContext();
  const verRelatorios = await podeVerRelatorios(obraId);

  const [obraNc, producao, estoque, fresagem, camadasEntidade, camadasAnaliticas] =
    await Promise.all([
      getObraNc(obraId),
      listUsinasProducao(obraId),
      // O saldo de ligante é conta feita com as notas (0248): sem acesso a elas, a camada sai vazia, não negativa.
      verRelatorios ? listUsinasEstoque(obraId) : [],
      listPatiosFresagemVolume(obraId),
      loadCamadasEntidade(),
      loadCamadasAnaliticas(janela),
    ]);

  // Obra ativa como centro do mapa geoanalítico (spec item 50: só zoom
  // inicial/destaque — o escopo continua sendo todos os projetos acessíveis).
  const obraAtiva = camadasEntidade.obras.find((o) => o.id === obraId) ?? null;

  return (
    <div className="space-y-8 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Mapas</h1>
        <p className="text-app-body text-lichen mt-0.5">
          Obras, trechos, jazidas, usinas, pilhas de RAP, laboratórios e sondagens dos projetos
          acessíveis — gestão da obra ativa abaixo.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-sans font-semibold text-forest-ink text-base">
          Geoanalítica — entidades
        </h2>
        <MapaCamadas
          camadas={camadasEntidade}
          analiticas={camadasAnaliticas}
          janela={janela}
          center={obraAtiva ? [obraAtiva.longitude, obraAtiva.latitude] : null}
        />
      </section>

      <section className="space-y-3">
        <h2 className="font-sans font-semibold text-forest-ink text-base">
          Obra ativa
        </h2>
        <MapasConsolidado obraNc={obraNc} producao={producao} estoque={estoque} fresagem={fresagem} />
      </section>
    </div>
  );
}
