import Link from "next/link";
import { getActiveObraContext } from "@/lib/auth";
import { listMinhasTarefas, listTarefasObra, listMembrosObra } from "@/lib/tarefa/queries";
import { caminhoInternoOuNull, type TarefaMinhaRow } from "@/lib/tarefa/schema";
import { isTarefaOrigemTipo } from "@/lib/domain/tarefa";
import { listPendencias } from "@/lib/pendencia/queries";
import { TarefasKanban } from "./TarefasKanban";
import { TarefasAbas } from "./TarefasAbas";
import { PendenciasListagem } from "../pendencias/PendenciasListagem";
import { carregarDetalheTarefaAction, moverTarefaAction } from "./actions";

/**
 * /minhas-tarefas (T-63 + rework 0043) — Kanban 4 colunas + modal flutuante.
 *
 * T-275 M2: "Tarefas" tem duas abas na URL (`?aba=pendencias`; padrão "Minhas").
 * "Pendências da obra" é a antiga /pendencias (derivada, sem persistência),
 * que agora redireciona para cá. Só os dados da aba ativa são carregados.
 *
 * Escopo via searchParams (?escopo=pessoal|obra): links server-side
 * (funcionam sem JS, padrão progressive enhancement do repo).
 *
 * Deep-links do modal (rework 0043):
 *   ?tarefa=<id>     → abre o modal na tarefa (destino dos e-mails de
 *                      menção/atribuição — substitui a antiga rota [id])
 *   ?modal=1         → abre o modal em modo criação
 *   ?origem_tipo=... → criação pré-preenchida (delegação de /pendencias)
 */
export default async function MinhasTarefasPage(
  props: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
  }
) {
  const searchParams = await props.searchParams;
  const aba = searchParams?.aba === "pendencias" ? "pendencias" : "minhas";

  const cabecalho = (
    <header>
      <div className="pill-category inline-block">Fazer agora</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Tarefas</h1>
    </header>
  );

  if (aba === "pendencias") {
    const { obraId } = await getActiveObraContext();
    const { rows, counts } = await listPendencias(obraId);
    return (
      <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        <TarefasAbas aba="pendencias">
          <p className="mb-4 text-app-body text-lichen">
            Itens que exigem ação — raio-X do que precisa de atenção agora.
          </p>
          <PendenciasListagem rows={rows} counts={counts} />
        </TarefasAbas>
      </div>
    );
  }

  const escopo = searchParams?.escopo === "obra" ? "obra" : "pessoal";
  const origemRaw = String(searchParams?.origem ?? "todas");
  const origemFiltro =
    origemRaw !== "todas" && isTarefaOrigemTipo(origemRaw) ? origemRaw : null;

  const tarefaInicialId = searchParams?.tarefa
    ? String(searchParams.tarefa)
    : null;
  const abrirCriacao = searchParams?.modal === "1";
  const origemTipoParam = String(searchParams?.origem_tipo ?? "");
  const origemPrefill =
    origemTipoParam && isTarefaOrigemTipo(origemTipoParam)
      ? {
          origem_tipo: origemTipoParam,
          origem_id: String(searchParams?.origem_id ?? ""),
          // T-214 A-01: só caminho interno; o resto é descartado.
          origem_href: caminhoInternoOuNull(searchParams?.origem_href) ?? "",
          titulo_sugerido: String(searchParams?.origem_titulo ?? ""),
          motivo: String(searchParams?.origem_motivo ?? ""),
        }
      : null;

  const { obraId } = await getActiveObraContext();
  const rows: TarefaMinhaRow[] =
    escopo === "obra"
      ? await listTarefasObra(obraId, { origem: origemFiltro ?? "todas" })
      : await listMinhasTarefas();
  const membros = await listMembrosObra(obraId);

  const filtradas = origemFiltro
    ? rows.filter((r) => r.origem_tipo === origemFiltro)
    : rows;

  const ativas = filtradas.filter(
    (r) => r.status === "aberta" || r.status === "em_andamento"
  ).length;

  const linkCls = (ativo: boolean) =>
    `inline-flex min-h-11 items-center lg:min-h-0 px-3 py-1.5 rounded-full text-app-label font-semibold border transition-colors ${
      ativo
        ? "bg-forest-ink/10 text-forest-ink border-forest-ink"
        : "bg-paper text-lichen border-data hover:bg-parchment"
    }`;

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {cabecalho}
      <TarefasAbas aba="minhas">
      <div className="space-y-4">
      <p className="text-app-body text-lichen">
        {ativas} ativa(s) · clique num card para abrir, arraste entre as
        colunas para mover.
      </p>

      <div className="flex flex-wrap items-center gap-2" data-testid="tarefa-filtros">
        <Link href="/minhas-tarefas" className={linkCls(escopo === "pessoal")}>
          Pessoal
        </Link>
        <Link
          href="/minhas-tarefas?escopo=obra"
          className={linkCls(escopo === "obra")}
        >
          Obra
        </Link>
        <span className="w-px h-5 border-l border-data mx-1" aria-hidden />
        <Link
          href={escopo === "obra" ? "/minhas-tarefas?escopo=obra" : "/minhas-tarefas"}
          className={linkCls(!origemFiltro)}
        >
          Todas as origens
        </Link>
        {(["nfe", "lote", "pilha", "ensaio", "amarracao", "manual"] as const)
          .filter((o) => o !== "manual" || escopo === "obra")
          .map((o) => (
            <Link
              key={o}
              href={`?escopo=${escopo}&origem=${o}`}
              className={linkCls(origemFiltro === o)}
            >
              {o === "amarracao" ? "Ensaio faltante" : o.toUpperCase()}
            </Link>
          ))}
      </div>

      <TarefasKanban
        rows={filtradas}
        moverAction={moverTarefaAction}
        carregarDetalhe={carregarDetalheTarefaAction}
        membros={membros}
        tarefaInicialId={tarefaInicialId}
        abrirCriacao={abrirCriacao}
        origemPrefill={origemPrefill}
      />
      </div>
      </TarefasAbas>
    </div>
  );
}
