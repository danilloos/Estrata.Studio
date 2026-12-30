/**
 * Tela — Acervo de sondagens (SPECS §Sondagens §7, T-193).
 *
 * Filtros em search params (`?tipo=&status=&rodovia=&km_de=&km_ate=&data_de=
 * &data_ate=&executora=`, ver `filtro.ts`), form GET sem JS. Header padrão
 * Studio (pill + H1 + par de botões D20).
 */

import { FiltrarIcon, LimparFiltrosIcon } from "@/components/icons/acao";
import { SoEscrita } from "@/lib/hooks/usePodeEscrever";
import Link from "next/link";
import { getActiveObraContext } from "@/lib/auth";
import { listSondagens, listUnidades } from "@/lib/sondagem/queries";
import { listPontosColetaParaMapa } from "@/lib/jazida/queries";
import { lerMarcosParaParticao } from "@/lib/malha/queries";
import { listarCodigosLivres } from "@/lib/testemunho/queries";
import { TIPO_ROTULO, STATUS_ROTULO, ORIGEM_DADO_ROTULO } from "@/lib/sondagem/status";
import { ORIGENS_DADO } from "@/lib/sondagem/schema";
import { TIPOS_SONDAGEM } from "@/lib/domain/sondagem/nbr6484";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { SondagemFormPanel } from "./SondagemFormPanel";
import { SondagensPainel } from "./SondagensPainel";
import { lerFiltro, texto, type Params } from "./filtro";
import { linhasDaMalha } from "./malha";

const AVISO_SEM_ORIGENS =
  "Não foi possível carregar o acervo completo: a lista de furo de origem do cadastro está vazia. Atualize a página.";

const campo = `${inputCls(false)} min-h-[44px]`;

export default async function SondagensPage(props: { searchParams: Promise<Params> }) {
  const sp = await props.searchParams;
  const { projetoId } = await getActiveObraContext();

  if (!projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="O acervo de sondagens é por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const { filtro, avisos: avisosFiltro } = lerFiltro(sp);
  const filtrando = Object.values(filtro).some((v) => v !== undefined);
  // Sem semear unidades aqui (ruling R12): o GET não escreve. O catálogo-padrão
  // nasce no primeiro cadastro (createSondagem) e a aba Camadas explica isso.
  const [lista, acervo, unidades, pontos, marcos, livres] = await Promise.all([
    listSondagens(projetoId, filtro),
    // Furo de origem não depende do filtro da lista: candidatos = acervo todo.
    filtrando ? listSondagens(projetoId) : null,
    listUnidades(projetoId),
    listPontosColetaParaMapa(),
    lerMarcosParaParticao(projetoId),
    listarCodigosLivres(projetoId),
  ]);
  // Sem a lista, o cadastro do testemunho só oferece "Gerar código pelo sistema"; o resto da tela segue.
  const codigosReservados = livres.ok ? livres.codigos : [];
  // Leitura que falhou é estado de erro, nunca "nenhuma sondagem" (lib/db/paginar.ts).
  const sondagens = lista.ok ? lista.sondagens : [];
  const origem = acervo ?? lista;
  const opcoesOrigem = (origem.ok ? origem.sondagens : []).map((s) => ({ id: s.id, codigo: s.codigo }));
  // Concessão sem malha (ou leitura falha) = coleção vazia: o mapa segue só com os pontos.
  const malha = linhasDaMalha(marcos);

  const perfilTrecho =
    filtro.rodovia && filtro.kmDe !== undefined && filtro.kmAte !== undefined
      ? `/sondagens/perfil?${new URLSearchParams({
          rodovia: filtro.rodovia,
          km_de: String(filtro.kmDe),
          km_ate: String(filtro.kmAte),
        })}`
      : null;

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Sondagens</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Furos de SPT, trado, poço, pavimento e rotativa da concessão, no mapa e no perfil longitudinal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/sondagens/testemunho/etiquetas" className="btn btn-outline btn-sm">
            Etiquetas de testemunho
          </Link>
          <Link href="/sondagens/testemunho/envios" className="btn btn-outline btn-sm">
            Envios ao laboratório
          </Link>
          <SoEscrita>
          <Link href="/sondagens/importar" className="btn btn-outline btn-sm">
            Importar planilha
          </Link>
          </SoEscrita>
          <SondagemFormPanel unidades={unidades} sondagens={opcoesOrigem} codigosReservados={codigosReservados} />
        </div>
      </header>

      {lista.ok && acervo && !acervo.ok && (
        <p role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text">
          {AVISO_SEM_ORIGENS}
        </p>
      )}

      {!lista.ok ? (
        <div className="rounded-card bg-section-registry elev-lattice">
          <ErrorState titulo="Não foi possível carregar o acervo" descricao={lista.error} />
        </div>
      ) : !filtrando && sondagens.length === 0 ? (
        <div className="rounded-card bg-section-registry elev-lattice">
          <EmptyState
            titulo="Nenhuma sondagem no acervo ainda"
            descricao="Cada furo entra com posição (km da malha ou coordenada), camadas e ensaios. Com dois ou mais furos na mesma rodovia, o perfil geológico longitudinal se monta sozinho."
            acao={
              <>
                <SondagemFormPanel unidades={unidades} sondagens={opcoesOrigem} codigosReservados={codigosReservados} ctaLabel="Cadastrar a primeira sondagem" />
                <SoEscrita>
                <Link href="/sondagens/importar" className="btn btn-outline btn-sm">
                  Importar planilha-modelo
                </Link>
                </SoEscrita>
              </>
            }
          />
        </div>
      ) : (
        <>
          <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Filtrar sondagens">
            <FieldGroup label="Tipo" htmlFor="f-tipo">
              <select id="f-tipo" name="tipo" defaultValue={filtro.tipo ?? ""} className={campo}>
                <option value="">Todos</option>
                {TIPOS_SONDAGEM.map((t) => (
                  <option key={t} value={t}>{TIPO_ROTULO[t]}</option>
                ))}
              </select>
            </FieldGroup>
            <FieldGroup label="Status" htmlFor="f-status">
              <select id="f-status" name="status" defaultValue={filtro.status ?? ""} className={campo}>
                <option value="">Todos</option>
                {(["rascunho", "conferida"] as const).map((s) => (
                  <option key={s} value={s}>{STATUS_ROTULO[s]}</option>
                ))}
              </select>
            </FieldGroup>
            <FieldGroup label="Origem" htmlFor="f-origem">
              <select id="f-origem" name="origem" defaultValue={filtro.origemDado ?? ""} className={campo}>
                <option value="">Todas</option>
                {ORIGENS_DADO.map((o) => (
                  <option key={o} value={o}>{ORIGEM_DADO_ROTULO[o]}</option>
                ))}
              </select>
            </FieldGroup>
            <FieldGroup label="Rodovia" htmlFor="f-rodovia">
              <input id="f-rodovia" name="rodovia" defaultValue={filtro.rodovia ?? ""} placeholder="BR-116/BA" className={`${campo} w-36`} />
            </FieldGroup>
            <FieldGroup label="Km de" htmlFor="f-km-de">
              <input id="f-km-de" name="km_de" defaultValue={texto(sp.km_de)} placeholder="50+000" inputMode="decimal" className={`${campo} w-28 font-mono`} />
            </FieldGroup>
            <FieldGroup label="Km até" htmlFor="f-km-ate">
              <input id="f-km-ate" name="km_ate" defaultValue={texto(sp.km_ate)} placeholder="60+000" inputMode="decimal" className={`${campo} w-28 font-mono`} />
            </FieldGroup>
            <FieldGroup label="Início de" htmlFor="f-data-de">
              <input id="f-data-de" name="data_de" type="date" defaultValue={texto(sp.data_de)} className={`${campo} font-mono`} />
            </FieldGroup>
            <FieldGroup label="Início até" htmlFor="f-data-ate">
              <input id="f-data-ate" name="data_ate" type="date" defaultValue={texto(sp.data_ate)} className={`${campo} font-mono`} />
            </FieldGroup>
            <FieldGroup label="Executora" htmlFor="f-executora">
              <input id="f-executora" name="executora" defaultValue={filtro.executora ?? ""} className={`${campo} w-40`} />
            </FieldGroup>
            <button type="submit" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap">
              <FiltrarIcon width={20} height={20} />
              Filtrar
            </button>
            {filtrando && (
              <Link href="/sondagens" className="text-app-label text-lichen underline underline-offset-2 min-h-[44px] inline-flex items-center gap-1.5">
                <LimparFiltrosIcon width={16} height={16} />
                Limpar filtros
              </Link>
            )}
            {perfilTrecho && (
              <Link href={perfilTrecho} className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center ml-auto">
                Perfil do trecho
              </Link>
            )}
          </form>
          {avisosFiltro.length > 0 && (
            <div role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text">
              <ul className="list-disc pl-4">
                {avisosFiltro.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <SondagensPainel sondagens={sondagens} pontos={pontos} malha={malha} />
        </>
      )}
    </div>
  );
}
