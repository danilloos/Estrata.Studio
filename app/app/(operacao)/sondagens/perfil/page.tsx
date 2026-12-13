/**
 * Tela — Perfil geológico longitudinal (SPECS §Sondagens §6/§7, T-193).
 *
 * URL: `?rodovia=&km_de=&km_ate=&corredor=` (trecho) ou `?ids=a,b,c`
 * (seleção no mapa), mais `exagero=` (1–50, padrão 10) e `vao=` (50–5000 m,
 * padrão 500). Furos lidos pelo client RLS; o motor puro `montarPerfil` roda
 * aqui no servidor e o cliente só desenha.
 */

import Link from "next/link";
import { getActiveObraContext } from "@/lib/auth";
import { carregarFurosPerfil } from "@/lib/sondagem/perfil_queries";
import { montarPerfil } from "@/lib/domain/sondagem/perfil";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BackLink } from "@/components/ui/BackLink";
import { texto, type Params } from "../filtro";
import { lerParametrosPerfil } from "./parametros";
import { PerfilControles } from "./PerfilControles";
import { PerfilTela } from "./PerfilTela";

const hoje = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Bahia" }).format(new Date());

function Avisos({ itens }: { itens: string[] }) {
  if (!itens.length) return null;
  return (
    <div role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text">
      <ul className="list-disc pl-4">
        {itens.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </div>
  );
}

/** Leitura que falhou: nível de erro (o desenho abaixo está incompleto), glifo ⬡ como no ErrorState. */
function ErrosDeLeitura({ itens }: { itens: string[] }) {
  if (!itens.length) return null;
  return (
    <div
      role="alert"
      data-perfil-erro
      className="flex gap-2.5 rounded-input border border-status-block-text/30 bg-status-block-bg px-3 py-2.5 text-app-body text-status-block-text"
    >
      <span aria-hidden className="leading-6">
        ⬡
      </span>
      <div>
        <p className="font-semibold">Perfil incompleto</p>
        <ul className="list-disc pl-4 text-app-label">
          {itens.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default async function PerfilLongitudinalPage(props: { searchParams: Promise<Params> }) {
  const sp = await props.searchParams;
  const { projetoId } = await getActiveObraContext();

  const cabecalho = (
    <header className="space-y-3">
      <BackLink href="/sondagens" label="Sondagens" />
      <div>
        <div className="pill-category inline-block">Acervo</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Perfil longitudinal</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Seção geológica ao longo da rodovia, interpolada entre furos vizinhos por unidade geotécnica. Ajuste a
          correlação clicando nas camadas.
        </p>
      </div>
    </header>
  );

  if (!projetoId) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="O perfil longitudinal usa o acervo de sondagens da concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const p = lerParametrosPerfil(sp);
  const ids = p.sel && "ids" in p.sel ? p.sel.ids : null;
  const controles = (
    <PerfilControles
      ids={ids}
      rodovia={texto(sp.rodovia)}
      kmDe={texto(sp.km_de)}
      kmAte={texto(sp.km_ate)}
      corredorM={p.corredorM}
      exagero={p.exagero}
      vaoMaxM={p.vaoMaxM}
    />
  );

  if (!p.sel) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        {controles}
        <Avisos itens={p.avisos} />
        <div className="rounded-card bg-section-registry elev-lattice">
          <EmptyState
            titulo="Escolha o trecho do perfil"
            descricao="Informe a rodovia e o intervalo de km acima, ou selecione dois ou mais furos no mapa do acervo (Shift+clique) e use “Perfil longitudinal”."
            acao={
              <Link href="/sondagens" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
                Selecionar furos no mapa
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const carga = await carregarFurosPerfil(projetoId, p.sel);
  const avisos = [...p.avisos, ...carga.avisos];

  if (carga.falhaFuros) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        {controles}
        <Avisos itens={p.avisos} />
        <div className="rounded-card bg-section-registry elev-lattice">
          <ErrorState titulo="Não foi possível montar o perfil" descricao={carga.erros.join(" ")} />
        </div>
      </div>
    );
  }

  if (carga.furos.length === 0) {
    const descricao = ids
      ? "Nenhum dos furos selecionados tem posição na malha (km). Cadastre o km ou a coordenada dentro da malha para que entrem no perfil."
      : `Nenhum furo com km entre ${texto(sp.km_de)} e ${texto(sp.km_ate)} na ${texto(sp.rodovia)}, dentro de ±${p.corredorM} m do eixo. Amplie o intervalo de km ou o corredor.`;
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        {controles}
        <ErrosDeLeitura itens={carga.erros} />
        <Avisos itens={avisos} />
        <div className="rounded-card bg-section-registry elev-lattice">
          <EmptyState
            titulo="Nenhum furo entra neste perfil"
            descricao={descricao}
            acao={
              <Link href="/sondagens" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
                Ver o acervo
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const perfil = montarPerfil(carga.furos, { vaoMaxM: p.vaoMaxM });
  const trecho = "ids" in p.sel ? null : p.sel;

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {cabecalho}
      {controles}
      <ErrosDeLeitura itens={carga.erros} />
      <Avisos itens={avisos} />
      <PerfilTela
        perfil={perfil}
        unidades={carga.unidades}
        detalhes={carga.detalhes}
        exagero={p.exagero}
        rodovia={carga.rodovia}
        kmDe={trecho?.kmDe}
        kmAte={trecho?.kmAte}
        vaoMaxM={p.vaoMaxM}
        geradoEm={hoje()}
        avisosCarga={[...carga.erros, ...carga.avisos]}
      />
    </div>
  );
}
