"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { usePathname, useRouter } from "next/navigation";
import * as RadixDialog from "@radix-ui/react-dialog";
import clsx from "clsx";

import { FormPanel } from "@/components/ui/FormPanel";
import { formatDecimalVariavel, formatTimestamp } from "@/lib/domain/format";
import {
  LIMITE_CAMPOS_LABEL,
  SEM_TETO_PA_C,
  type LimiteTipo,
  type TipoCriterio,
} from "@/lib/limite_aceite/schema";
import type { CalibracaoRow, HistoricoLimiteItem, NivelLimite } from "@/lib/limite_aceite/queries";
import {
  salvarCampoLimiteAction,
  restaurarCampoLimiteAction,
  recalcularFichasAbertasAction,
  listarRecalculosAction,
  historicoLimiteAction,
  type LimiteActionState,
} from "./actions";

/**
 * CalibracaoPanel — tabela "Calibração de fichas" (T-227 S2.2, DECISÃO-47):
 * uma linha por parâmetro de limite de aceite, com o valor efetivo no escopo
 * (Cliente ou uma obra), de onde ele vem (norma, cliente, obra), edição com
 * justificativa, restauração ao nível de cima e histórico recolhido.
 * Escopo vive na URL (`?escopo=<obraId>`): a página lê e passa `obraId`.
 */

interface ObraOption {
  id: string;
  nome: string;
}

export interface RecalcularContexto {
  obraId: string | null;
  tipo: LimiteTipo;
}

const CRITERIO_LABEL: Record<TipoCriterio, string> = {
  minimo: "Mínimo",
  maximo: "Máximo",
  faixa: "Faixa (limite)",
  alvo_abs: "± valor absoluto",
  alvo_pct: "± % do alvo",
};
const NIVEL_LABEL: Record<NivelLimite, string> = { norma: "Norma", cliente: "Cliente", obra: "Obra" };
const AMBITO_LABEL = { campo: "Campo", laboratorio: "Laboratório" } as const;

const selectCls =
  "max-w-full px-3 py-2 rounded-input border border-data text-app-body text-forest-ink";
const inputCls = "w-full px-3 py-2 rounded-input border border-data text-app-body text-forest-ink";
const labelCls = "block text-app-label font-medium text-lichen mb-1";
const thCls = "px-2 py-2 text-left text-app-label font-semibold uppercase tracking-wide text-lichen";
const tdCls = "px-2 py-2 text-app-cell text-forest-ink align-top";

const POLL_MS = 5000;
type JobFaixa = { status: string; recalculadas: number; falhas: number; erro: string | null; total?: number };
const ativo = (j: JobFaixa | null) => j?.status === "pendente" || j?.status === "rodando";

function textoFaixa(j: JobFaixa): { texto: string; erro: boolean } {
  if (ativo(j)) {
    const n = j.total ?? 0;
    return { texto: n > 0 ? `Recalculando ${n} ${n === 1 ? "ficha" : "fichas"}…` : "Recalculando as fichas abertas…", erro: false };
  }
  if (j.status === "concluido") {
    const n = j.recalculadas;
    return {
      texto: `${n} ${n === 1 ? "ficha recalculada" : "fichas recalculadas"}, ${j.falhas} com falha`,
      erro: j.falhas > 0,
    };
  }
  if (j.status === "interrompido") return { texto: "Recálculo interrompido — peça de novo", erro: true };
  return { texto: `Falhou: ${j.erro ?? "erro desconhecido"}`, erro: true };
}

const chave = (r: Pick<CalibracaoRow, "tipo" | "campo">) => `${r.tipo}.${r.campo}`;
const rotuloCampo = (campo: string) => LIMITE_CAMPOS_LABEL[campo] ?? campo;
/** Só o teto do PA do CAP 50/70 usa o sentinela (outras linhas podem valer 1000 de verdade, ex.: viscosidade). */
const semTeto = (tipo: LimiteTipo, campo: string, v: number | null | undefined) =>
  tipo === "cap_50_70" && campo === "pa_max_c" && v === SEM_TETO_PA_C;

function parseNumero(texto: string): number {
  return Number(texto.trim().replace(",", "."));
}

function EditarCampoForm({
  row,
  obraId,
  onSalvo,
}: {
  row: CalibracaoRow;
  obraId: string | null;
  onSalvo: () => void;
}) {
  const [valor, setValor] = useState(String(row.valorEfetivo).replace(".", ","));
  const [justificativa, setJustificativa] = useState("");
  const [state, setState] = useState<LimiteActionState>(null);
  const [pending, setPending] = useState(false);

  const numero = parseNumero(valor);
  const podeSalvar = justificativa.trim().length > 0 && valor.trim() !== "" && Number.isFinite(numero) && !pending;
  const erroCampo = (c: string) => (state && !state.ok ? state.fieldErrors?.[c] : undefined);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!podeSalvar) return;
    setPending(true);
    try {
      const r = await salvarCampoLimiteAction({
        obraId,
        tipo: row.tipo,
        campo: row.campo,
        valor: numero,
        justificativa: justificativa.trim(),
      });
      setState(r);
      if (r?.ok) onSalvo();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-3" data-testid="calibracao-form">
      <p className="text-app-label text-lichen wrap-break-word">
        {row.ensaio} — {rotuloCampo(row.campo)}. Norma: {semTeto(row.tipo, row.campo, row.valorNorma) ? "sem teto" : `${formatDecimalVariavel(row.valorNorma)} ${row.unidade}`} ({row.norma}).
      </p>
      <div>
        <label htmlFor={`cal-valor-${chave(row)}`} className={labelCls}>Novo valor</label>
        <input
          id={`cal-valor-${chave(row)}`}
          type="text"
          inputMode="decimal"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          className={clsx(inputCls, erroCampo(row.campo) && "border-status-block-dot")}
        />
        {erroCampo(row.campo) && <p className="text-app-label text-status-block-text">{erroCampo(row.campo)}</p>}
      </div>
      <div>
        <label htmlFor={`cal-just-${chave(row)}`} className={labelCls}>Justificativa</label>
        <textarea
          id={`cal-just-${chave(row)}`}
          rows={2}
          maxLength={2000}
          value={justificativa}
          onChange={(e) => setJustificativa(e.target.value)}
          className={clsx(inputCls, erroCampo("justificativa") && "border-status-block-dot")}
        />
        {erroCampo("justificativa") && <p className="text-app-label text-status-block-text">{erroCampo("justificativa")}</p>}
      </div>
      {state && !state.ok && state.error && (
        <p role="alert" className="text-app-body text-status-block-text">{state.error}</p>
      )}
      <button type="submit" disabled={!podeSalvar} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60">
        <SalvarIcon width={20} height={20} />
        Salvar
      </button>
    </form>
  );
}

function HistoricoLinha({ itens }: { itens: HistoricoLimiteItem[] | "carregando" }) {
  if (itens === "carregando") return <p className="text-app-label text-lichen">Carregando…</p>;
  if (itens.length === 0) return <p className="text-app-label text-lichen">Sem alterações registradas.</p>;
  return (
    <ul className="space-y-1">
      {itens.map((h) => (
        <li key={h.id} className="text-app-label text-forest-ink">
          <span className="font-mono text-mist">{formatTimestamp(h.ts) ?? h.ts}</span>{" "}
          <span className="font-semibold">{h.acao}</span>
          {h.justificativa && <span className="ml-2">{h.justificativa}</span>}
        </li>
      ))}
    </ul>
  );
}

export function CalibracaoPanel({
  rows,
  obras,
  obraId,
}: {
  rows: CalibracaoRow[];
  obras: ObraOption[];
  obraId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [fichaFiltro, setFichaFiltro] = useState("");
  const [ambitoFiltro, setAmbitoFiltro] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [pergunta, setPergunta] = useState<RecalcularContexto | null>(null);
  const [historicos, setHistoricos] = useState<Record<string, HistoricoLimiteItem[] | "carregando">>({});
  const [erroRestaurar, setErroRestaurar] = useState<string | null>(null);
  const [erroRecalculo, setErroRecalculo] = useState<string | null>(null);
  const [job, setJob] = useState<JobFaixa | null>(null);

  // Faixa de andamento (C35): job mais recente do escopo; consulta a cada 5 s enquanto ativo.
  // `pedido` descarta resposta velha: só a consulta mais recente (ou o estado otimista) vale.
  const pedido = useRef(0);
  const atualizar = useCallback(async () => {
    const meu = ++pedido.current;
    try {
      const lista = await listarRecalculosAction({ obraId });
      if (meu === pedido.current) setJob(lista[0] ?? null);
    } catch {
      // falha de rede na consulta: mantém a faixa atual; a próxima consulta tenta de novo
    }
  }, [obraId]);
  useEffect(() => {
    void atualizar();
  }, [atualizar]);
  const emAndamento = ativo(job);
  useEffect(() => {
    if (!emAndamento) return;
    const t = setInterval(() => void atualizar(), POLL_MS);
    return () => clearInterval(t);
  }, [emAndamento, atualizar]);

  const fichas = useMemo(() => Array.from(new Set(rows.map((r) => r.fe_code))).sort(), [rows]);
  const visiveis = rows.filter(
    (r) => (!fichaFiltro || r.fe_code === fichaFiltro) && (!ambitoFiltro || r.ambito === ambitoFiltro)
  );

  function trocarEscopo(v: string) {
    router.push(v ? `${pathname}?escopo=${v}` : pathname);
  }

  async function recalcular(ctx: RecalcularContexto) {
    setErroRecalculo(null);
    let r;
    try {
      r = await recalcularFichasAbertasAction(ctx);
    } catch {
      return setErroRecalculo("Não foi possível pedir o recálculo. Tente de novo.");
    }
    if (!r.ok) return setErroRecalculo(r.error);
    pedido.current++; // invalida consulta em voo, que ainda não conhece este job
    setJob({ status: "pendente", recalculadas: 0, falhas: 0, erro: null, total: 0 });
  }

  async function restaurar(r: CalibracaoRow) {
    setErroRestaurar(null);
    const res = await restaurarCampoLimiteAction({ obraId, tipo: r.tipo, campo: r.campo });
    if (res?.ok) router.refresh();
    else setErroRestaurar((res && !res.ok && res.error) || "Falha ao restaurar.");
  }

  async function alternarHistorico(r: CalibracaoRow) {
    const k = chave(r);
    if (historicos[k]) {
      setHistoricos(({ [k]: _fora, ...resto }) => resto);
      return;
    }
    setHistoricos((h) => ({ ...h, [k]: "carregando" }));
    const itens = await historicoLimiteAction({ obraId, tipo: r.tipo });
    setHistoricos((h) => (k in h ? { ...h, [k]: itens } : h));
  }

  function aoSalvar(r: CalibracaoRow) {
    setEditando(null);
    setPergunta({ obraId, tipo: r.tipo });
    router.refresh();
  }

  return (
    <section className="rounded-card bg-paper elev-lattice p-5 space-y-4" data-testid="calibracao-panel">
      <div>
        <h2 className="font-display text-app-card text-forest-ink">Calibração de fichas</h2>
        <p className="mt-0.5 text-app-label text-lichen max-w-xl">
          Valor efetivo de cada critério de aceite. O cliente pode afrouxar a norma, com justificativa; a obra só
          pode apertar o limite do cliente.
        </p>
      </div>

      <div className="flex flex-wrap gap-4">
        <div className="max-w-full">
          <label htmlFor="cal-escopo" className={labelCls}>Escopo</label>
          <select id="cal-escopo" value={obraId ?? ""} onChange={(e) => trocarEscopo(e.target.value)} className={selectCls}>
            <option value="">Cliente</option>
            {obras.map((o) => (
              <option key={o.id} value={o.id}>{o.nome}</option>
            ))}
          </select>
        </div>
        <div className="max-w-full">
          <label htmlFor="cal-ficha" className={labelCls}>Ficha</label>
          <select id="cal-ficha" value={fichaFiltro} onChange={(e) => setFichaFiltro(e.target.value)} className={selectCls}>
            <option value="">Todas</option>
            {fichas.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
        <div className="max-w-full">
          <label htmlFor="cal-ambito" className={labelCls}>Campo ou laboratório</label>
          <select id="cal-ambito" value={ambitoFiltro} onChange={(e) => setAmbitoFiltro(e.target.value)} className={selectCls}>
            <option value="">Todos</option>
            <option value="campo">Campo</option>
            <option value="laboratorio">Laboratório</option>
          </select>
        </div>
      </div>

      {erroRestaurar && <p role="alert" className="text-app-body text-status-block-text">{erroRestaurar}</p>}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-subtle">
              {["Ficha", "Ensaio", "Norma", "Campo/Lab", "Parâmetro", "Unidade", "Valor", "Critério", "Valor da norma", "Nível", ""].map((h, i) => (
                <th key={i} scope="col" className={thCls}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((r) => {
              const k = chave(r);
              const hist = historicos[k];
              return (
                <RowGroup key={k}>
                  <tr className="border-b border-parchment" data-testid={`cal-row-${k}`}>
                    <td className={tdCls}>{r.fe_code}</td>
                    <td className={tdCls}>{r.ensaio}</td>
                    <td className={tdCls}>{r.norma}</td>
                    <td className={tdCls}>{AMBITO_LABEL[r.ambito]}</td>
                    <td className={tdCls}>{rotuloCampo(r.campo)}</td>
                    <td className={tdCls}>{r.unidade}</td>
                    <td className={clsx(tdCls, "font-mono font-semibold")}>{semTeto(r.tipo, r.campo, r.valorEfetivo) ? "sem teto" : formatDecimalVariavel(r.valorEfetivo)}</td>
                    <td className={tdCls}>{CRITERIO_LABEL[r.tipo_criterio]}</td>
                    <td className={clsx(tdCls, "font-mono text-mist")}>{semTeto(r.tipo, r.campo, r.valorNorma) ? "sem teto" : formatDecimalVariavel(r.valorNorma)}</td>
                    <td className={tdCls}>{NIVEL_LABEL[r.nivel]}</td>
                    <td className={clsx(tdCls, "whitespace-nowrap")}>
                      <div className="flex items-center gap-2">
                        <FormPanel
                          title={`Editar ${r.ensaio} — ${rotuloCampo(r.campo)}`}
                          ctaLabel="Editar"
                          ctaVariant="outline"
                          open={editando === k}
                          onOpenChange={(o) => setEditando(o ? k : null)}
                        >
                          <EditarCampoForm row={r} obraId={obraId} onSalvo={() => aoSalvar(r)} />
                        </FormPanel>
                        {r.nivel !== "norma" && (
                          <button type="button" onClick={() => void restaurar(r)} className="btn btn-outline btn-sm">
                            Restaurar
                          </button>
                        )}
                        <button
                          type="button"
                          aria-expanded={Boolean(hist)}
                          onClick={() => void alternarHistorico(r)}
                          className="text-app-label text-lichen hover:underline"
                        >
                          Histórico
                        </button>
                      </div>
                    </td>
                  </tr>
                  {hist && (
                    <tr className="border-b border-parchment bg-parchment/30">
                      <td colSpan={11} className="px-3 py-2">
                        <HistoricoLinha itens={hist} />
                      </td>
                    </tr>
                  )}
                </RowGroup>
              );
            })}
          </tbody>
        </table>
      </div>

      {erroRecalculo && <p role="alert" className="mt-2 text-app-body text-status-block-text">{erroRecalculo}</p>}
      {job && (() => {
        const f = textoFaixa(job);
        return (
          <p role={f.erro ? "alert" : "status"} className={`mt-2 text-app-body ${f.erro ? "text-status-block-text" : "text-lichen"}`}>
            {f.texto}
          </p>
        );
      })()}

      <RadixDialog.Root open={pergunta !== null} onOpenChange={(o) => !o && setPergunta(null)}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-90 bg-forest-ink/40" />
          <RadixDialog.Content
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-91 w-[480px] max-w-[96vw] bg-paper rounded-card elev-lattice p-5 space-y-4"
            aria-describedby={undefined}
          >
            <RadixDialog.Title className="font-display text-app-card text-forest-ink">
              Limite salvo. Aplicar às fichas já abertas?
            </RadixDialog.Title>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPergunta(null)}>
                Vale só para as fichas novas
              </button>
              <button
                type="button"
                className="btn btn-fill btn-sm"
                onClick={() => {
                  if (pergunta) void recalcular(pergunta);
                  setPergunta(null);
                }}
              >
                Recalcular as fichas abertas
              </button>
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </section>
  );
}

/** Agrupa as duas `<tr>` de uma linha (dados + histórico) sem elemento extra no DOM. */
function RowGroup({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
