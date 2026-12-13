"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import {
  definirObraPrincipalAction,
  voltarAoAutomaticoAction,
  voltarParaProvisoriaAction,
} from "@/lib/admin/trecho/actions";
import { formatDecimal } from "@/lib/domain/format";
import { formatKmRange } from "@/lib/trecho/format";
import { textoCriterio, textoLocalizacao, type AcessoLinha } from "@/lib/admin/trecho/schema";
import { ConfirmarLocalizacao } from "./ConfirmarLocalizacao";

const TH = "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]";

/** Seção "Acessos e obra principal" (T-281, desenho §3.2). */
export function AcessosPrincipal({ acessos, podeEditar }: { acessos: AcessoLinha[]; podeEditar: boolean }) {
  const router = useRouter();
  const [soPacote, setSoPacote] = useState(false);
  const [soProvisorios, setSoProvisorios] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [voltando, setVoltando] = useState<AcessoLinha | null>(null);

  const visiveis = acessos.filter(
    (a) => (!soPacote || a.pacote !== null) && (!soProvisorios || a.localizacao.estado === "provisoria")
  );

  function voltarParaProvisoria() {
    if (!voltando) return;
    const alvo = voltando;
    executar(alvo.id, async () => {
      const r = await voltarParaProvisoriaAction(alvo.id);
      if (r.ok) setVoltando(null);
      return r;
    });
  }

  function executar(acessoId: string, acao: () => Promise<{ ok: boolean; error?: string }>) {
    setOcupado(acessoId);
    setErro(null);
    void (async () => {
      try {
        const r = await acao();
        if (!r.ok) setErro(r.error ?? "Não foi possível salvar.");
        else router.refresh();
      } finally {
        setOcupado(null);
      }
    })();
  }

  return (
    <section aria-labelledby="acessos-titulo" className="rounded-card bg-paper elev-lattice overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <h2 id="acessos-titulo" className="font-display text-app-h2 text-forest-ink">
          Acessos e obra principal
        </h2>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-app-label text-forest-ink">
            <input type="checkbox" checked={soPacote} onChange={(e) => setSoPacote(e.target.checked)} />
            Só os do pacote
          </label>
          <label className="flex items-center gap-2 text-app-label text-forest-ink">
            <input type="checkbox" checked={soProvisorios} onChange={(e) => setSoProvisorios(e.target.checked)} />
            Só os provisórios
          </label>
        </div>
      </div>
      {erro && !voltando && (
        <p className="px-4 pt-2 text-app-label text-status-block-text" role="alert">
          {erro}
        </p>
      )}
      <table className="mt-3 w-full border-collapse" data-testid="acessos-tabela">
        <thead>
          <tr className="bg-forest-ink text-parchment">
            <th className={TH}>Acesso</th>
            <th className={TH}>Trecho homogêneo</th>
            <th className={TH}>Obra principal</th>
            <th className={TH}>Como foi escolhida</th>
            <th className={`${TH} text-right`}>Distância</th>
            <th className={TH}>Localização</th>
            <th className={TH}>Ação</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-app-body text-lichen">
                {acessos.length === 0 ? "Nenhum acesso cadastrado nesta concessão." : "Nenhum acesso neste filtro."}
              </td>
            </tr>
          ) : (
            visiveis.map((a, i) => (
              <tr key={a.id} className={`data-border border-t-0 ${i % 2 === 1 ? "bg-[rgba(0,31,31,0.02)]" : ""}`}>
                <td className="px-4 py-2.5 text-app-cell text-forest-ink">
                  <div>{a.nome}</div>
                  <div className="font-mono text-mist">
                    {a.km.map((f) => `${f.rodovia} ${formatKmRange(f.km_inicial, f.km_final)}`).join("; ")}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-app-cell font-mono">{a.th_codigo ?? "—"}</td>
                <td className="px-4 py-2.5 text-app-cell text-forest-ink">{a.principal_nome ?? a.pacote ?? "—"}</td>
                <td className="px-4 py-2.5 text-app-cell text-lichen">
                  {textoCriterio(a.criterio, a.manual, a.th_codigo !== null)}
                </td>
                <td className="px-4 py-2.5 text-app-cell text-right tnum">
                  {a.distancia_km === null ? "—" : `${formatDecimal(a.distancia_km, 1)} km`}
                </td>
                <td className="px-4 py-2.5 text-app-cell text-forest-ink">
                  <div>{textoLocalizacao(a.localizacao)}</div>
                  {podeEditar && a.localizacao.estado === "provisoria" && (
                    <ConfirmarLocalizacao acessoId={a.id} nome={a.nome} />
                  )}
                  {podeEditar && a.localizacao.estado === "confirmada" && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm mt-2 min-h-[44px]"
                      disabled={ocupado === a.id}
                      onClick={() => {
                        setErro(null);
                        setVoltando(a);
                      }}
                    >
                      Voltar para provisória
                    </button>
                  )}
                </td>
                <td className="px-4 py-2.5 text-app-cell">
                  {podeEditar && (
                    <div className="flex flex-col items-start gap-1">
                      <select
                        aria-label={`Obra principal de ${a.nome}`}
                        value={a.principal_id ?? ""}
                        disabled={ocupado === a.id || a.candidatas.length === 0}
                        onChange={(e) => e.target.value && executar(a.id, () => definirObraPrincipalAction(a.id, e.target.value))}
                        className="px-2 py-1 rounded-input border border-data text-app-cell"
                      >
                        <option value="">Escolher…</option>
                        {a.candidatas.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                      </select>
                      {a.manual && (
                        <button
                          type="button"
                          className="text-app-label underline text-forest-ink"
                          disabled={ocupado === a.id}
                          onClick={() => executar(a.id, () => voltarAoAutomaticoAction(a.id))}
                        >
                          Voltar ao automático
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <Modal
        open={voltando !== null}
        onOpenChange={(a) => !a && ocupado === null && setVoltando(null)}
        titulo="Voltar a localização para provisória?"
        maxW="lg"
      >
        <p className="text-app-body text-forest-ink">{voltando?.nome}</p>
        <p className="mt-2 text-app-body text-lichen">
          A confirmação sai da tela. A data, a referência e quem confirmou ficam guardadas no registro de auditoria.
        </p>
        {erro && (
          <p className="mt-2 text-app-label text-status-block-text" role="alert">
            {erro}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-sm" disabled={ocupado !== null} onClick={() => setVoltando(null)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-fill btn-sm" disabled={ocupado !== null} onClick={voltarParaProvisoria}>
            Voltar para provisória
          </button>
        </div>
      </Modal>
    </section>
  );
}
