"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import {
  criarSegmentoWizardAction,
  removerSegmentoWizardAction,
} from "@/lib/admin/obra/segmento_actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import type { ObraComFaixas } from "@/lib/malha/queries";
import { formatKmRange } from "@/lib/trecho/format";
import { segmentoForaDaObra } from "@/lib/domain/malha/obras";
import {
  TRECHO_FAIXAS,
  TRECHO_FAIXA_LABEL,
  TRECHO_PISTAS,
  TRECHO_PISTA_LABEL,
  TRECHO_SENTIDOS,
  TRECHO_SENTIDO_LABEL,
  isTrechoSentido,
} from "@/lib/trecho/status";
import { inputClsData } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

/**
 * Segmentos de uma obra no wizard (T-169 f7): lista de `trecho` (rótulo
 * "Segmento" desde a T-166) com cadastro/remoção em painel flutuante. A
 * geometria é derivada da malha no servidor — aqui não existe campo de
 * coordenada (§5).
 */
export function SegmentosDaObra({
  obra,
  rodovias,
  cor,
}: {
  obra: Pick<ObraComFaixas, "id" | "nome" | "faixas" | "trechos">;
  rodovias: string[];
  cor: string;
}) {
  const router = useRouter();
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [erroRemocao, setErroRemocao] = useState<string | null>(null);

  async function remover(id: string) {
    setRemovendo(id);
    setErroRemocao(null);
    const r = await removerSegmentoWizardAction(id);
    setRemovendo(null);
    if (r.ok) router.refresh();
    else setErroRemocao(r.error ?? "Falha ao remover.");
  }

  return (
    <li className="rounded-card bg-paper elev-lattice p-4" data-testid={`segmentos-obra-${obra.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: cor }} />
          <span className="truncate font-medium text-app-card text-forest-ink">{obra.nome}</span>
          <span className="text-app-label text-mist">
            {obra.trechos.length === 0
              ? "sem segmento"
              : `${obra.trechos.length} ${obra.trechos.length === 1 ? "segmento" : "segmentos"}`}
          </span>
        </div>
        <NovoSegmentoPanel obraId={obra.id} nome={obra.nome} rodovias={rodovias} />
      </div>

      {obra.trechos.length === 0 ? (
        <p className="mt-2 text-app-label text-mist" data-testid="sem-segmento">
          Nenhum segmento — divida a obra em trechos homogêneos da malha.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse">
            <thead>
              <tr className="text-left text-app-eyebrow font-mono text-lichen">
                <th className="py-1 pr-3">Rodovia</th>
                <th className="py-1 pr-3">Trecho</th>
                <th className="py-1 pr-3">Sentido</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {obra.trechos.map((t) => (
                <tr key={t.id} className="data-border">
                  <td className="py-1.5 pr-3 text-app-cell">{t.rodovia}</td>
                  <td className="py-1.5 pr-3 text-app-cell font-mono">
                    {formatKmRange(t.km_inicial, t.km_final ?? t.km_inicial)}
                    {segmentoForaDaObra(t, obra.faixas) && (
                      <span
                        className="ml-2 whitespace-nowrap font-sans text-app-label font-semibold text-status-warn-text"
                        data-testid={`segmento-fora-obra-${t.id}`}
                        title="Segmento fora das faixas desta obra (§6.3)"
                      >
                        <span aria-hidden className="amostra amostra-andamento mr-1.5 align-[-1px]" />
                        fora da obra
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-app-cell">{t.sentido && isTrechoSentido(t.sentido) ? TRECHO_SENTIDO_LABEL[t.sentido] : (t.sentido ?? "—")}</td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label underline text-status-block-text disabled:opacity-50"
                      disabled={removendo === t.id}
                      onClick={() => void remover(t.id)}
                      aria-label={`Remover segmento ${t.rodovia} ${formatKmRange(t.km_inicial, t.km_final ?? t.km_inicial)} da obra ${obra.nome}`}
                    >
                      <ExcluirIcon width={16} height={16} />
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {erroRemocao && <p className={errorCls} role="alert">{erroRemocao}</p>}
    </li>
  );
}

function NovoSegmentoPanel({
  obraId,
  nome,
  rodovias,
}: {
  obraId: string;
  nome: string;
  rodovias: string[];
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [rodovia, setRodovia] = useState(rodovias[0] ?? "");
  const [kmInicial, setKmInicial] = useState("");
  const [kmFinal, setKmFinal] = useState("");
  const [sentido, setSentido] = useState<string>("crescente");
  const [pista, setPista] = useState<string>("principal");
  const [faixa, setFaixa] = useState<string>("faixa_1");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const r = await criarSegmentoWizardAction({
          obra_id: obraId,
          rodovia,
          km_inicial: kmInicial,
          km_final: kmFinal,
          sentido,
          pista,
          faixa,
        });
        setState(r);
        if (r.ok) {
          setKmInicial("");
          setKmFinal("");
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title={`Novo segmento — ${nome}`}
      subtitle="Trecho da malha ocupado pela obra. A geometria é derivada da malha — você só informa rodovia e km."
      ctaLabel="+ Segmento"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="obra-segmento"
      testId={`novo-segmento-${obraId}`}
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block">
          <span className={labelCls}>Rodovia</span>
          <select className={inputClsData} value={rodovia} onChange={(e) => setRodovia(e.target.value)}>
            {rodovias.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {erro("rodovia") && <p className={errorCls}>{erro("rodovia")}</p>}
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={labelCls}>Km inicial</span>
            <input
              className={inputClsData}
              value={kmInicial}
              onChange={(e) => setKmInicial(e.target.value)}
              placeholder="0+000"
              inputMode="decimal"
            />
            {erro("km_inicial") && <p className={errorCls}>{erro("km_inicial")}</p>}
          </label>
          <label className="block">
            <span className={labelCls}>Km final</span>
            <input
              className={inputClsData}
              value={kmFinal}
              onChange={(e) => setKmFinal(e.target.value)}
              placeholder="20+500"
              inputMode="decimal"
            />
            {erro("km_final") && <p className={errorCls}>{erro("km_final")}</p>}
          </label>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="block">
            <span className={labelCls}>Sentido</span>
            <select className={inputClsData} value={sentido} onChange={(e) => setSentido(e.target.value)}>
              {TRECHO_SENTIDOS.map((s) => (
                <option key={s} value={s}>
                  {TRECHO_SENTIDO_LABEL[s]}
                </option>
              ))}
            </select>
            {erro("sentido") && <p className={errorCls}>{erro("sentido")}</p>}
          </label>
          <label className="block">
            <span className={labelCls}>Pista</span>
            <select className={inputClsData} value={pista} onChange={(e) => setPista(e.target.value)}>
              {TRECHO_PISTAS.map((p) => (
                <option key={p} value={p}>
                  {TRECHO_PISTA_LABEL[p]}
                </option>
              ))}
            </select>
            {erro("pista") && <p className={errorCls}>{erro("pista")}</p>}
          </label>
          <label className="block">
            <span className={labelCls}>Faixa</span>
            <select className={inputClsData} value={faixa} onChange={(e) => setFaixa(e.target.value)}>
              {TRECHO_FAIXAS.map((f) => (
                <option key={f} value={f}>
                  {TRECHO_FAIXA_LABEL[f]}
                </option>
              ))}
            </select>
            {erro("faixa") && <p className={errorCls}>{erro("faixa")}</p>}
          </label>
        </div>
        {state && !state.ok && !state.fieldErrors && <p className={errorCls}>{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <SalvarIcon width={20} height={20} />
          {pending ? "Gravando…" : "Gravar segmento"}
        </button>
      </form>
    </FormPanel>
  );
}
