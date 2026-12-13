"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import type { JazidaMalhaRow } from "@/lib/jazida_amostragem/schema";
import { criarMalhaAction, type MalhaActionState } from "./amostragem_actions";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";

/**
 * MalhaEtapa2Panel (T-126) — cadastro da malha de investigação (1 poço
 * central + 4 satélites). O submit cria a malha E
 * os 5 `ponto_coleta` numa chamada (`createMalhaComPontos`) — as
 * coordenadas dos satélites são calculadas no SERVER (`calcularPontosSatelite`),
 * o form só informa o centro + raio.
 */
export interface MalhaEtapa2PanelProps {
  jazidaId: string;
  malhas: JazidaMalhaRow[];
}

export function MalhaEtapa2Panel({ jazidaId, malhas }: MalhaEtapa2PanelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [codigoBase, setCodigoBase] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const { avisoGps, antesDoGps } = useAvisoGps("jazida");
  const [raioM, setRaioM] = useState("30");
  const [observacao, setObservacao] = useState("");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<MalhaActionState | null>(null);

  async function usarGpsAtual() {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    await antesDoGps();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(String(pos.coords.latitude));
        setLongitude(String(pos.coords.longitude));
      },
      () => undefined,
      { timeout: 5000, maximumAge: 30_000 }
    );
  }

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await criarMalhaAction({
          jazida_id: jazidaId,
          codigo_base: codigoBase,
          latitude: Number(latitude),
          longitude: Number(longitude),
          raio_m: Number(raioM) || 30,
          observacao: observacao || undefined,
        });
        setState(result);
        if (result.ok) {
          router.refresh();
          setAberto(false);
          setCodigoBase("");
          setLatitude("");
          setLongitude("");
          setRaioM("30");
          setObservacao("");
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <section className="space-y-3" aria-label="Malha de investigação — Etapa 2" data-testid="malha-etapa2-panel">
      {avisoGps}
      <div className="flex items-center justify-between">
        <h2 className="font-display text-app-card text-forest-ink">Malha de investigação (Etapa 2)</h2>
        {/* T-165 f3: cadastro flutuante — antes abria inline, empurrando a lista. */}
        <FormPanel
          title="Nova malha de investigação"
          subtitle="1 poço central + 4 satélites. As coordenadas dos satélites são calculadas no servidor."
          ctaLabel="+ Nova malha"
          open={aberto}
          onOpenChange={setAberto}
        >
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-app-label text-lichen">
                  Código base (gera CENTRO/N/S/E/W)
                  <input
                    type="text"
                    value={codigoBase}
                    onChange={(e) => setCodigoBase(e.target.value)}
                    disabled={pending}
                    data-testid="malha-codigo-base"
                    placeholder="Ex.: M1"
                    className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
                  />
                </label>
                <label className="flex flex-col gap-1 text-app-label text-lichen">
                  Raio (m)
                  <input
                    type="text"
                    value={raioM}
                    onChange={(e) => setRaioM(e.target.value)}
                    disabled={pending}
                    className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-app-label text-lichen">Coordenadas do poço central</p>
                <button
                  type="button"
                  onClick={usarGpsAtual}
                  disabled={pending}
                  className="text-caption text-accent-700 underline disabled:opacity-60"
                >
                  📍 Usar GPS atual
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-app-label text-lichen">
                  Latitude
                  <input
                    type="text"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    disabled={pending}
                    data-testid="malha-latitude"
                    className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
                  />
                </label>
                <label className="flex flex-col gap-1 text-app-label text-lichen">
                  Longitude
                  <input
                    type="text"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    disabled={pending}
                    data-testid="malha-longitude"
                    className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-app-label text-lichen">
                Observação
                <textarea
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  disabled={pending}
                  rows={2}
                  className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
                />
              </label>
              {state && !state.ok && (
                <p role="alert" className="text-app-label text-status-block-dot">
                  {state.error}
                </p>
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onSalvar}
                  disabled={pending || !codigoBase.trim() || !latitude || !longitude}
                  data-testid="malha-salvar"
                  className="text-caption text-accent-700 underline disabled:opacity-60"
                >
                  {pending ? "Criando malha…" : "Criar malha (5 poços)"}
                </button>
                <button
                  type="button"
                  onClick={() => setAberto(false)}
                  disabled={pending}
                  className="text-caption text-lichen underline disabled:opacity-60"
                >
                  Cancelar
                </button>
              </div>
            </div>
        </FormPanel>
      </div>

      {malhas.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-lichen">Nenhuma malha registrada.</p>
        </div>
      ) : (
        <ul className="space-y-2 list-none p-0 m-0">
          {malhas.map((m) => (
            <li key={m.id} className="rounded-input border border-data p-3">
              <p className="text-app-body text-forest-ink">Raio {m.raio_m} m</p>
              {m.observacao && <p className="text-app-label text-lichen">{m.observacao}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
