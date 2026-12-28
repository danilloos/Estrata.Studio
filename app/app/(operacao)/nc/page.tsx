import Link from "next/link";
import { exigirVerRelatorios, getActiveObraContext, podeContestarNc, podeGerirNc, podeMoverNc, requireUser } from "@/lib/auth";
import {
  contarConversaNc,
  contarNcsCanceladas,
  contarOutrosDecisoresNc,
  listContestacoesNc,
  listFichasReprovadasSemNc,
  listNcs,
  listPedidosCancelamentoNc,
  listRepeticoesNc,
} from "@/lib/tarefa/nc/queries";
import { OFFSET_BRASILIA, inicioDoMesLocal } from "@/lib/domain/format";
import { isAgrupamentoNc } from "@/lib/tarefa/nc/quadro";
import { listMembrosObra } from "@/lib/tarefa/queries";
import { NcBoard } from "./NcBoard";
import { NcFormPanel } from "./NcFormPanel";
import { FichasSemNc } from "./FichasSemNc";
import {
  abrirNcAction,
  contestarNcAction,
  conversaNcAction,
  decidirCancelamentoNcAction,
  linhaDoTempoNcAction,
  moverNcAction,
  ocorrenciasNcAction,
  pedirCancelamentoNcAction,
  repetirEnsaioNcAction,
  responderContestacaoNcAction,
  retirarCancelamentoNcAction,
  salvarNcAction,
  transferirResponsavelNcAction,
} from "./actions";

/**
 * /nc (T-218 f1) — quadro de não conformidades por etapa.
 *
 * Escopo e filtro por searchParams (links server-side, sem JS):
 *   ?obra=todas       → todas as obras que o usuário enxerga (D28)
 *   ?canceladas=1     → mostra a coluna Cancelada (D27)
 *   ?raia=<critério>  → agrupa por responsável, obra ou prioridade (D16)
 *   ?nc=<id>          → abre o painel da NC (e-mail, card em /minhas-tarefas, NC duplicada); procura em todas as obras
 *                       e nas canceladas, porque a NC do link pode não ser da obra ativa
 * Todo membro da obra vê todas as NCs (D29); a RLS limita o resto.
 */
export default async function NcPage(props: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // P-04: o quadro de NC é "Ver relatórios" — fiscal da usina e apontador voltam para /home.
  await exigirVerRelatorios();
  const sp = await props.searchParams;
  const ncInicialId = typeof sp?.nc === "string" ? sp.nc : null;
  const todasObras = sp?.obra === "todas" || ncInicialId !== null;
  const canceladas = sp?.canceladas === "1" || ncInicialId !== null;

  const raia = isAgrupamentoNc(sp?.raia) ? sp.raia : "nenhum";

  const [user, { obraId }] = await Promise.all([requireUser(), getActiveObraContext()]);
  const escopo = todasObras ? null : obraId;
  const [ncs, totalCanceladas, canceladasNoMes] = await Promise.all([
    listNcs({ obraId: escopo, incluirCanceladas: canceladas }),
    contarNcsCanceladas({ obraId: escopo }),
    contarNcsCanceladas({ obraId: escopo, desde: `${inicioDoMesLocal()}T00:00:00${OFFSET_BRASILIA}` }),
  ]);

  // Permissão calculada pelas mesmas funções das actions (SEC-5 item 4).
  const obras = [...new Set(ncs.map((n) => n.obra_id))];
  if (!obras.includes(obraId)) obras.push(obraId);
  const gestorPorObra = await Promise.all(obras.map(async (o) => ((await podeGerirNc(o)) ? o : null)));
  const obrasGestor = gestorPorObra.filter((o): o is string => o !== null);
  // 0242: quem gere a obra responde; quem só acompanha contesta.
  const obrasContesta = (
    await Promise.all(obras.map(async (o) => (!obrasGestor.includes(o) && (await podeContestarNc(o)) ? o : null)))
  ).filter((o): o is string => o !== null);
  const idsMovivel = (
    await Promise.all(
      ncs.map(async (n) =>
        obrasGestor.includes(n.obra_id) || n.responsaveis.some((r) => r.user_id === user.id)
          ? (await podeMoverNc(n.id))
            ? n.id
            : null
          : null
      )
    )
  ).filter((id): id is string => id !== null);

  // 0230: pedidos de cancelamento (leitura que tolera banco sem a tabela), quantos outros podem conferir cada pedido
  // esperando, a quem a NC pode ser passada e as fichas reprovadas sem NC em aberto (só gestor e administrador).
  const [pedidosMapa, contestacoesMapa, repeticoesMapa, conversasMapa] = await Promise.all([
    listPedidosCancelamentoNc(ncs.map((n) => n.id)),
    listContestacoesNc(ncs.map((n) => n.id)),
    listRepeticoesNc(ncs.map((n) => n.id)),
    contarConversaNc(ncs.map((n) => n.id)),
  ]);
  const pedidos = Object.fromEntries(pedidosMapa);
  const idsComPedido = ncs.filter((n) => pedidosMapa.get(n.id)?.pendente && obrasGestor.includes(n.obra_id)).map((n) => n.id);
  const outrosDecisores = Object.fromEntries(
    await Promise.all(idsComPedido.map(async (id) => [id, await contarOutrosDecisoresNc(id)] as const))
  );
  const membrosPorObra = Object.fromEntries(
    await Promise.all(
      obrasGestor.map(async (o) => [
        o,
        (await listMembrosObra(o))
          .filter((m) => m.ve_relatorios && m.role !== "leitor")
          .map((m) => ({ user_id: m.user_id, nome: m.nome })),
      ] as const)
    )
  );
  const semNc =
    obrasGestor.length === 0
      ? { fichas: [], erro: false, limitado: false }
      : await listFichasReprovadasSemNc({ obraId: escopo });
  const fichasSemNc = semNc.fichas.filter((f) => obrasGestor.includes(f.obraId));

  const linkCls = (ativo: boolean) =>
    `inline-flex min-h-11 items-center px-3 py-1.5 rounded-[10px] text-app-label font-semibold ${
      ativo ? "bg-forest-ink text-paper" : "text-forest-ink hover:bg-forest-ink/5"
    }`;
  const href = (obraTodas: boolean, canc: boolean) => {
    const q = new URLSearchParams();
    if (obraTodas) q.set("obra", "todas");
    if (canc) q.set("canceladas", "1");
    if (raia !== "nenhum") q.set("raia", raia);
    const s = q.toString();
    return s ? `/nc?${s}` : "/nc";
  };

  const abertas = ncs.filter((n) => n.etapa_nc !== "encerrada" && n.etapa_nc !== "cancelada").length;

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1600px] mx-auto">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Não conformidades</h1>
          <p className="mt-1 text-app-body text-lichen">
            {abertas} em tratamento,{" "}
            <Link href={href(todasObras, true)} className="font-semibold text-accent-700 underline underline-offset-2">
              {`${canceladasNoMes} ${canceladasNoMes === 1 ? "cancelada" : "canceladas"} neste mês`}
            </Link>
            . Clique no cartão para abrir ou arraste para mudar de etapa.
          </p>
        </div>
        <NcFormPanel action={abrirNcAction} />
      </header>

      <div className="flex flex-wrap items-center gap-2" data-testid="nc-filtros">
        <Link href={href(false, canceladas)} aria-current={!todasObras || undefined} className={linkCls(!todasObras)}>Obra corrente</Link>
        <Link href={href(true, canceladas)} aria-current={todasObras || undefined} className={linkCls(todasObras)}>Todas as obras</Link>
        <span className="mx-1 hidden h-5 w-px border-l border-data sm:block" aria-hidden />
        <Link href={href(todasObras, !canceladas)} className={linkCls(canceladas)} data-testid="nc-filtro-canceladas">
          Canceladas ({totalCanceladas})
        </Link>
      </div>

      <NcBoard
        ncs={ncs}
        mostrarCanceladas={canceladas}
        obrasGestor={obrasGestor}
        idsMovivel={idsMovivel}
        ncInicialId={ncInicialId}
        mover={moverNcAction}
        salvar={salvarNcAction}
        ocorrencias={ocorrenciasNcAction}
        linhaDoTempo={linhaDoTempoNcAction}
        contestacao={{
          userId: user.id,
          itens: Object.fromEntries(contestacoesMapa),
          obras: obrasContesta,
          contestar: contestarNcAction,
          responder: responderContestacaoNcAction,
        }}
        repeticoes={Object.fromEntries(repeticoesMapa)}
        repetir={repetirEnsaioNcAction}
        conversas={Object.fromEntries(conversasMapa)}
        conversa={conversaNcAction}
        agrupamentoInicial={raia}
        cancelamento={{
          userId: user.id,
          pedidos,
          outrosDecisores,
          membrosPorObra,
          pedir: pedirCancelamentoNcAction,
          decidir: decidirCancelamentoNcAction,
          retirar: retirarCancelamentoNcAction,
          transferir: transferirResponsavelNcAction,
        }}
      />

      <FichasSemNc fichas={fichasSemNc} mostrarObra={todasObras} erro={semNc.erro} limitado={semNc.limitado} />
    </div>
  );
}
