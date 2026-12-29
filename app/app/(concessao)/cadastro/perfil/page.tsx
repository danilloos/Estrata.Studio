import Link from "next/link";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { escolherConcessao } from "@/lib/cadastro/concessao";
import { listarEixos, viradaVigenteEm } from "@/lib/cadastro/eixo/queries";
import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { carregarIntervaloPerfil, listarMarcosDoEixo, listarTrechosDoEixo } from "@/lib/cadastro/greide/queries";
import { TIPO_EIXO_ROTULO, TIPOS_EIXO_PRINCIPAL } from "@/lib/cadastro/status";
import {
  coberturaPorTrecho,
  faixasZonaTh,
  intervaloDoTh,
  limitesDaCobertura,
  opcoesTh,
  validarIntervalo,
  zonaThNoIntervalo,
  zonasPresentes,
} from "@/lib/domain/cadastro/perfil_intervalo";
import { carregarEstruturaPerfil } from "@/lib/sondagem/estrutura_queries";
import { CadastroAbas } from "@/components/cadastro/CadastroAbas";
import { PerfilFiltros } from "@/components/cadastro/PerfilFiltros";
import { PerfilRodovia } from "@/components/cadastro/PerfilRodovia";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * `/cadastro/perfil` — "Perfil da rodovia": o terreno primitivo levantado e o projeto a executar, num intervalo de marcos
 * (km da concessão). É a tela da aba do Cadastro Rodoviário e do item do menu lateral (a mesma). Todos os usuários da
 * concessão veem; só quem administra o cliente edita (`podeAdministrar`, a mesma função da action).
 *
 * O filtro (`eixo`, `de`, `ate`, `zona`, `th`) vai no URL. Sem filtro, abre nos primeiros 10 km; no máximo 30 km por consulta.
 * Zona e trecho homogêneo vêm dos atributos dos marcos; `th` sem km abre na faixa do trecho homogêneo, e valor que não existe
 * é ignorado. Lê só os trechos SNV que o intervalo toca.
 *
 * Terreno: onde a concessão tem superfície de terreno primitivo publicada, a linha vem dela (amostras a cada 20 m, medida a até 5 m do
 * eixo; sem medida, a linha se interrompe e a legenda avisa); senão, ou se a leitura falha ou não cobre o intervalo, vale o terreno
 * antigo (topografia por marco), e a legenda diz qual (`carregarIntervaloPerfil` recebe o id da concessão para isso).
 *
 * Abaixo do desenho, a estrutura do pavimento das janelas e dos testemunhos do mesmo intervalo (`carregarEstruturaPerfil`).
 */
export default async function PerfilPagina({
  searchParams,
}: {
  searchParams: Promise<{ concessao?: string; eixo?: string; de?: string; ate?: string; zona?: string; th?: string }>;
}) {
  const params = await searchParams;
  const ctx = await autorizar();
  const concessoes = await listProjetosOptions();
  const concessao = escolherConcessao(concessoes, params.concessao);
  const lista = concessao ? await listarEixos(concessao.id) : null;
  const virada = concessao ? await viradaVigenteEm(concessao.id) : null;
  const principais = lista?.ok ? lista.eixos.filter((e) => TIPOS_EIXO_PRINCIPAL.includes(e.tipo) && e.vig_fim === null) : [];
  const eixo = principais.length === 1 ? principais[0] : (principais.find((e) => e.id === params.eixo) ?? null);

  const trechos = eixo ? await listarTrechosDoEixo(eixo.id) : null;
  const trechosOk = trechos?.ok && trechos.trechos.length > 0 ? trechos.trechos : null;
  const marcos = eixo && concessao && trechosOk ? await listarMarcosDoEixo(concessao.id, eixo.rodovia, eixo.uf) : null;
  const limites = marcos?.ok && trechosOk ? limitesDaCobertura(coberturaPorTrecho(marcos.marcos, trechosOk.map((t) => t.trecho_snv))) : null;
  const faixas = marcos?.ok ? faixasZonaTh(marcos.marcos) : [];
  const zonas = zonasPresentes(faixas);
  const ths = opcoesTh(faixas);
  const zonaSel = params.zona && zonas.includes(params.zona) ? params.zona : "";
  const thEscolhido = ths.find((t) => t.codigo === params.th && (zonaSel === "" || t.zona === zonaSel));
  const semKm = (params.de ?? "").trim() === "" && (params.ate ?? "").trim() === "";
  const doTh = thEscolhido && semKm ? intervaloDoTh(thEscolhido) : null;
  const deTexto = doTh ? formatDecimalAte(doTh.de, 3) : params.de;
  const ateTexto = doTh ? formatDecimalAte(doTh.ate, 3) : params.ate;
  const filtro = limites ? validarIntervalo(deTexto, ateTexto, limites) : null;
  const [leitura, estrutura] =
    concessao && eixo && trechosOk && marcos?.ok && filtro?.ok
      ? await Promise.all([
          carregarIntervaloPerfil(eixo.id, trechosOk, marcos.marcos, filtro.de, filtro.ate, concessao.id),
          carregarEstruturaPerfil(concessao.id, eixo, filtro.de, filtro.ate),
        ])
      : [null, null];

  const href = (eixoId: string) => `/cadastro/perfil?concessao=${concessao?.id}&eixo=${eixoId}`;

  return (
    <div>
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Perfil da rodovia</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>
      {virada && (
        <p role="status" className="mt-4 text-app-label text-status-warn-text">
          O eixo desta concessão foi atualizado em {formatDate(virada)}. Os km mostrados já são os novos.
        </p>
      )}
      <CadastroAbas ativa="perfil" concessaoId={concessao?.id} />

      <div className="mt-6">
        {concessoes.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState titulo="Nenhuma concessão disponível" descricao="Seu acesso ainda não inclui nenhuma concessão." />
          </div>
        ) : !concessao ? (
          <div className="rounded-card bg-paper elev-lattice p-5">
            <p className="text-app-body text-lichen">Escolha a concessão.</p>
            <ul className="mt-2 space-y-1">
              {concessoes.map((c) => (
                <li key={c.id}>
                  <Link className="underline text-app-body" href={`/cadastro/perfil?concessao=${c.id}`}>
                    {c.nome}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : !lista || !lista.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler os eixos. Recarregue a página." />
          </div>
        ) : principais.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState
              titulo="Nenhum eixo principal cadastrado"
              descricao="O perfil vale para o eixo principal da rodovia. Gere os eixos na aba Eixos do Cadastro Rodoviário."
            />
          </div>
        ) : !eixo ? (
          <div className="rounded-card bg-paper elev-lattice p-5" data-testid="escolha-eixo">
            <p className="text-app-body text-lichen">Escolha o eixo principal da rodovia.</p>
            <ul className="mt-2 space-y-1">
              {principais.map((e) => (
                <li key={e.id}>
                  <Link className="underline text-app-body" href={href(e.id)}>
                    <span className="font-mono">{e.codigo}</span> · {e.rodovia}/{e.uf} · {TIPO_EIXO_ROTULO[e.tipo] ?? e.tipo}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : !trechos || !trechos.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler os trechos do eixo. Recarregue a página." />
          </div>
        ) : trechos.trechos.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState titulo="Eixo sem trecho SNV" descricao="Gere os eixos de novo na aba Eixos para criar os trechos." />
          </div>
        ) : !marcos || !marcos.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler os marcos da rodovia. Recarregue a página." />
          </div>
        ) : !limites || !filtro ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState
              titulo="Sem marco com km SNV"
              descricao="O perfil usa o km do marco. Importe os marcos com o km e o trecho SNV na malha."
            />
          </div>
        ) : (
          <>
            <PerfilFiltros
              key={`${eixo.id}-${deTexto}-${ateTexto}-${zonaSel}-${thEscolhido?.codigo ?? ""}`}
              concessaoId={concessao.id}
              eixos={principais}
              eixoId={eixo.id}
              de={filtro.ok ? { valor: filtro.de, texto: filtro.padrao ? undefined : deTexto } : { texto: deTexto }}
              ate={filtro.ok ? { valor: filtro.ate, texto: filtro.padrao ? undefined : ateTexto } : { texto: ateTexto }}
              erro={filtro.ok ? null : filtro.erro}
              trechosSnv={leitura?.ok ? leitura.dados.trechos.map((t) => t.trecho) : undefined}
              zonas={zonas}
              ths={ths}
              zonaSel={zonaSel}
              thSel={thEscolhido?.codigo ?? ""}
              zonasNoIntervalo={filtro.ok ? zonaThNoIntervalo(faixas, filtro.de, filtro.ate).zonas : undefined}
              thsNoIntervalo={filtro.ok ? zonaThNoIntervalo(faixas, filtro.de, filtro.ate).ths : undefined}
            />
            {!filtro.ok ? null : !leitura?.ok || !estrutura ? (
              <div className="rounded-card bg-paper elev-lattice">
                <ErrorState descricao="Não foi possível ler este intervalo. Tente de novo ou escolha um intervalo menor." />
              </div>
            ) : (
              <PerfilRodovia
                key={`${eixo.id}-${filtro.de}-${filtro.ate}`}
                eixoId={eixo.id}
                intervalo={leitura.dados}
                podeEditar={podeAdministrar(ctx)}
                estrutura={estrutura}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
