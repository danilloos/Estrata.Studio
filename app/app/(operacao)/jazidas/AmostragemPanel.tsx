"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { QrCode } from "@/components/ui/QrCode";
import {
  AMOSTRA_FINALIDADES,
  AMOSTRA_FINALIDADE_LABEL,
  AMOSTRA_STATUS_LABEL,
  calcularGuardarAte,
  type AmostraFinalidade,
  type AmostraRow,
} from "@/lib/jazida_amostragem/schema";
import {
  criarAmostraAction,
  descartarAmostraAction,
  type AmostraActionState,
} from "./amostragem_actions";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { hojeLocal } from "@/lib/domain/format";
import { NovoIcon, SalvarIcon } from "@/components/icons/acao";

/**
 * AmostragemPanel (T-126) — amostras por horizonte aproveitável (3/camada,
 * ≥60kg, lacre — IN §Etapa 2). Etiqueta QR reusa `QrCode.tsx` (mesmo
 * componente genérico do `EtiquetaEquipamento.tsx`, T-69) — campos e
 * layout próprios da amostra, não o componente de equipamento em si.
 */
export interface CamadaAproveitavel {
  id: string;
  label: string;
}

export interface AmostragemPanelProps {
  jazidaId: string;
  camadasAproveitaveis: CamadaAproveitavel[];
  amostras: AmostraRow[];
}

export function AmostragemPanel({ jazidaId, camadasAproveitaveis, amostras }: AmostragemPanelProps) {
  const amostrasPorCamada = new Map<string, AmostraRow[]>();
  for (const a of amostras) {
    const lista = amostrasPorCamada.get(a.ponto_coleta_camada_id) ?? [];
    lista.push(a);
    amostrasPorCamada.set(a.ponto_coleta_camada_id, lista);
  }

  return (
    <section className="space-y-3" aria-label="Amostras" data-testid="amostragem-panel">
      <h2 className="font-display text-app-card text-forest-ink">Amostras (Etapa 2/4)</h2>
      {camadasAproveitaveis.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-lichen">
            Nenhuma camada aproveitável cadastrada — marque "horizonte aproveitável" numa
            camada em "Pontos e camadas" pra coletar amostras.
          </p>
        </div>
      ) : (
        <ul className="space-y-3 list-none p-0 m-0">
          {camadasAproveitaveis.map((camada) => (
            <li key={camada.id} className="rounded-card bg-paper elev-lattice p-4 space-y-2.5">
              <p className="text-app-body font-semibold text-forest-ink">{camada.label}</p>
              <AmostrasDaCamada
                jazidaId={jazidaId}
                camadaId={camada.id}
                amostras={amostrasPorCamada.get(camada.id) ?? []}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AmostrasDaCamada({
  jazidaId,
  camadaId,
  amostras,
}: {
  jazidaId: string;
  camadaId: string;
  amostras: AmostraRow[];
}) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [massaKg, setMassaKg] = useState("");
  const [numeroLacre, setNumeroLacre] = useState("");
  const [finalidade, setFinalidade] = useState<AmostraFinalidade>("contraprova");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<AmostraActionState | null>(null);
  const [etiquetaAberta, setEtiquetaAberta] = useState<AmostraRow | null>(null);
  const [descartando, setDescartando] = useState<string | null>(null);
  const [motivoDescarte, setMotivoDescarte] = useState("");

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await criarAmostraAction(jazidaId, {
          ponto_coleta_camada_id: camadaId,
          massa_kg: massaKg,
          numero_lacre: numeroLacre,
          finalidade,
        });
        setState(result);
        if (result.ok) {
          router.refresh();
          setCriando(false);
          setMassaKg("");
          setNumeroLacre("");
          setFinalidade("contraprova");
        }
      } finally {
        setPending(false);
      }
    })();
  }

  function onConfirmarDescarte(amostraId: string) {
    setPending(true);
    void (async () => {
      try {
        const result = await descartarAmostraAction(jazidaId, {
          amostra_id: amostraId,
          data_descarte: hojeLocal(),
          motivo_descarte: motivoDescarte,
        });
        if (result.ok) {
          router.refresh();
          setDescartando(null);
          setMotivoDescarte("");
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="space-y-2">
      {amostras.length === 0 ? (
        <p className="text-app-label text-lichen">Nenhuma amostra ainda.</p>
      ) : (
        <ul className="space-y-1.5 list-none p-0 m-0">
          {amostras.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-input border border-data px-2.5 py-2 text-app-label"
            >
              <div>
                <button
                  type="button"
                  onClick={() => setEtiquetaAberta(a)}
                  className="font-mono font-semibold text-forest-ink underline-offset-2 hover:underline"
                >
                  {a.codigo}
                </button>
                <span className="text-lichen ml-2">
                  {AMOSTRA_FINALIDADE_LABEL[a.finalidade]} · {AMOSTRA_STATUS_LABEL[a.status]}
                </span>
                {a.finalidade === "contraprova" && a.status === "guardada" && (
                  <span className="text-lichen ml-2">
                    guardar até {calcularGuardarAte(a.data_coleta)}
                  </span>
                )}
              </div>
              {a.status === "guardada" && (
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        `/ensaios?action=addEnsaio&ref_tipo=amostra&ref_id=${a.id}&ref_label=${encodeURIComponent(a.codigo)}`
                      )
                    }
                    data-testid={`amostra-ensaio-${a.id}`}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline"
                  >
                    <NovoIcon width={16} height={16} />
                    Registrar ensaio
                  </button>
                  {descartando === a.id ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={motivoDescarte}
                        onChange={(e) => setMotivoDescarte(e.target.value)}
                        placeholder="Motivo"
                        data-testid={`amostra-motivo-descarte-${a.id}`}
                        className="border border-data rounded-input px-2 py-1 text-app-label text-forest-ink w-32"
                      />
                      <button
                        type="button"
                        onClick={() => onConfirmarDescarte(a.id)}
                        disabled={pending || !motivoDescarte.trim()}
                        data-testid={`amostra-confirmar-descarte-${a.id}`}
                        className="text-caption text-status-block-dot underline disabled:opacity-60"
                      >
                        Confirmar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDescartando(a.id)}
                      data-testid={`amostra-descartar-${a.id}`}
                      className="text-caption text-lichen underline"
                    >
                      Descartar
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {criando ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            value={massaKg}
            onChange={(e) => setMassaKg(e.target.value)}
            placeholder="Massa (kg, mín. 60)"
            disabled={pending}
            data-testid={`amostra-massa-${camadaId}`}
            className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink"
          />
          <input
            type="text"
            value={numeroLacre}
            onChange={(e) => setNumeroLacre(e.target.value)}
            placeholder="Nº do lacre"
            disabled={pending}
            data-testid={`amostra-lacre-${camadaId}`}
            className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink"
          />
          <select
            value={finalidade}
            onChange={(e) => setFinalidade(e.target.value as AmostraFinalidade)}
            disabled={pending}
            className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink"
          >
            {AMOSTRA_FINALIDADES.map((f) => (
              <option key={f} value={f}>
                {AMOSTRA_FINALIDADE_LABEL[f]}
              </option>
            ))}
          </select>
          {state && !state.ok && (
            <p role="alert" className="text-app-label text-status-block-dot sm:col-span-3">
              {state.error}
            </p>
          )}
          <div className="sm:col-span-3 flex items-center gap-3">
            <button
              type="button"
              onClick={onSalvar}
              disabled={pending}
              data-testid={`amostra-salvar-${camadaId}`}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
            >
              <SalvarIcon width={16} height={16} />
              {pending ? "Salvando…" : "Salvar amostra"}
            </button>
            <button
              type="button"
              onClick={() => setCriando(false)}
              disabled={pending}
              className="text-caption text-lichen underline disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : !podeEscrever ? null : (
        <button
          type="button"
          onClick={() => setCriando(true)}
          data-testid={`amostra-nova-${camadaId}`}
          className="text-caption text-accent-700 underline"
        >
          + Nova amostra
        </button>
      )}

      {etiquetaAberta && (
        <EtiquetaAmostra amostra={etiquetaAberta} onClose={() => setEtiquetaAberta(null)} />
      )}
    </div>
  );
}

function EtiquetaAmostra({ amostra, onClose }: { amostra: AmostraRow; onClose: () => void }) {
  const qrValue = `${APP_URL}/amostras/${amostra.id}`;
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      titulo="Etiqueta da amostra"
      descricao="Imprima e cole no saco da amostra."
      maxW="lg"
    >
      <div className="space-y-4">
        <div
          className="print-area bg-paper border border-subtle rounded-lg p-6 flex flex-col items-center gap-3 text-center"
          data-testid="amostra-etiqueta"
        >
          <QrCode value={qrValue} label={amostra.codigo} size={200} ariaLabel={`QR Code da amostra ${amostra.codigo}`} />
          <p className="font-mono text-2xl font-bold text-forest-ink">{amostra.codigo}</p>
          <p className="text-app-body text-forest-ink">
            {AMOSTRA_FINALIDADE_LABEL[amostra.finalidade]}
            {amostra.numero_lacre ? ` — Lacre ${amostra.numero_lacre}` : ""}
          </p>
          {amostra.massa_kg !== null && (
            <p className="text-app-label text-lichen">Massa: {amostra.massa_kg} kg</p>
          )}
          <p className="text-app-label text-mist">{NOME_PRODUTO} — Frente CLJ</p>
        </div>
        <div className="flex justify-end gap-2 print:hidden">
          <button type="button" onClick={onClose} className="btn btn-outline btn-sm">
            Fechar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="amostra-btn-imprimir"
            className="btn btn-fill btn-sm"
          >
            Imprimir
          </button>
        </div>
      </div>
    </Modal>
  );
}
