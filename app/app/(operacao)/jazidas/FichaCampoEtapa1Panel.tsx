"use client";

import { useRef, useState } from "react";
import { Dropzone } from "@/components/ui/Dropzone";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { enqueueOfflineOp, isNetworkError, isOffline } from "@/lib/offline/submit";
import { buildPontoColetaOp, uuid } from "@/lib/offline/queue";
import { anexarPontoFotoAction } from "./actions";
import { criarFichaCampoAction } from "./ficha_campo_actions";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";

/**
 * FichaCampoEtapa1Panel (T-125) — ficha de campo digital mobile-first pra
 * Etapa 1 (pesquisa/pré-malha): cria `ponto_coleta`
 * + 1 camada + marca os 6 itens ambientais da matriz de evidências, com
 * fallback offline (mesmo padrão de `EnsaioCampoFormPanel.tsx`).
 *
 * **Escopo reduzido de propósito**: só 1 camada por envio (não múltiplas
 * como o `PontosColetaPanel` desktop permite) — a ficha mobile é pra
 * captura RÁPIDA em campo; detalhamento de camadas adicionais fica pra
 * tela desktop depois, editando o ponto criado aqui.
 *
 * `capturado_lat`/`capturado_lng` (via `useGeoCaptura`, silencioso no
 * submit) é METADADO DE AUDITORIA — onde o dispositivo estava. Diferente
 * de `latitude`/`longitude` (campo de negócio, preenchido pelo botão
 * "usar GPS atual" ou digitado à mão) — mesma distinção documentada em
 * `useGeoCaptura.ts`.
 */

const AMBIENTAIS: readonly { itemKey: string; label: string }[] = [
  { itemKey: "anexo_1", label: "Anexo 1" },
  { itemKey: "anexo_3", label: "Anexo 3" },
  { itemKey: "anexo_5", label: "Anexo 5" },
  { itemKey: "ambiental_app", label: "APP (Área de Preservação Permanente)" },
  { itemKey: "ambiental_cavernas", label: "Cavernas" },
  { itemKey: "ambiental_corpos_agua", label: "Corpos d'água" },
];

export interface FichaCampoEtapa1PanelProps {
  jazidaId: string;
}

export function FichaCampoEtapa1Panel({ jazidaId }: FichaCampoEtapa1PanelProps) {
  const capturarGeo = useGeoCaptura();
  const { avisoGps, antesDoGps } = useAvisoGps("jazida");

  // Um identificador de envio por arquivo escolhido: toque duplo ou reenvio do mesmo arquivo grava uma foto só.
  const enviosRef = useRef(new WeakMap<File, string>());
  const [codigo, setCodigo] = useState("");
  const [dataColeta, setDataColeta] = useState("");
  const [campanha, setCampanha] = useState("");
  const [tipoPonto, setTipoPonto] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [profundidadeM, setProfundidadeM] = useState("");
  const [nivelAguaM, setNivelAguaM] = useState("");
  const [observacao, setObservacao] = useState("");
  const [cotaInicialM, setCotaInicialM] = useState("");
  const [cotaFinalM, setCotaFinalM] = useState("");
  const [espessuraM, setEspessuraM] = useState("");
  const [horizonteAproveitavel, setHorizonteAproveitavel] = useState(false);
  const [descricaoCamada, setDescricaoCamada] = useState("");
  const [ambientais, setAmbientais] = useState<Record<string, boolean>>({});

  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [pontoCriadoId, setPontoCriadoId] = useState<string | null>(null);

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

  function toggleAmbiental(itemKey: string) {
    setAmbientais((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }));
  }

  function resetForm() {
    setCodigo("");
    setDataColeta("");
    setCampanha("");
    setTipoPonto("");
    setLatitude("");
    setLongitude("");
    setProfundidadeM("");
    setNivelAguaM("");
    setObservacao("");
    setCotaInicialM("");
    setCotaFinalM("");
    setEspessuraM("");
    setHorizonteAproveitavel(false);
    setDescricaoCamada("");
    setAmbientais({});
  }

  function onEnviar() {
    setPending(true);
    setErro(null);
    void (async () => {
      try {
        await antesDoGps();
        const geo = await capturarGeo();
        const evidenciasAmbientais = AMBIENTAIS.filter((a) => ambientais[a.itemKey]).map(
          (a) => ({ itemKey: a.itemKey, status: "ok" })
        );
        const op = buildPontoColetaOp({
          jazidaId,
          codigo,
          dataColeta,
          etapa: "etapa_1",
          campanha,
          tipoPonto,
          latitude,
          longitude,
          profundidadeM,
          nivelAguaM,
          observacao,
          capturadoLat: geo.lat,
          capturadoLng: geo.lng,
          camadas: [
            {
              cotaInicialM,
              cotaFinalM,
              espessuraM,
              horizonteAproveitavel,
              descricao: descricaoCamada,
            },
          ],
          evidenciasAmbientais,
        });

        if (isOffline()) {
          const queued = await enqueueOfflineOp(op);
          if (queued) {
            setQueuedOffline(true);
            resetForm();
            return;
          }
          setErro("Sem conexão e fila offline indisponível.");
          return;
        }

        try {
          const result = await criarFichaCampoAction(op.payload);
          if (result.ok) {
            setQueuedOffline(false);
            setPontoCriadoId(result.id ?? null);
            resetForm();
          } else {
            setErro(result.error ?? "Falha ao salvar a ficha.");
          }
        } catch (err) {
          if (isNetworkError(err)) {
            const queued = await enqueueOfflineOp(op);
            if (queued) {
              setQueuedOffline(true);
              resetForm();
              return;
            }
          }
          throw err;
        }
      } finally {
        setPending(false);
      }
    })();
  }

  async function onFoto(files: File[]) {
    if (!pontoCriadoId || files.length === 0) return;
    const fd = new FormData();
    fd.set("ponto_coleta_id", pontoCriadoId);
    fd.set("jazida_id", jazidaId);
    fd.set("foto", files[0]);
    let envio = enviosRef.current.get(files[0]);
    if (!envio) {
      envio = uuid();
      enviosRef.current.set(files[0], envio);
    }
    fd.set("envio_id", envio);
    await anexarPontoFotoAction(null, fd);
  }

  return (
    <section
      className="space-y-4 max-w-md mx-auto"
      aria-label="Ficha de campo — Etapa 1"
      data-testid="ficha-campo-etapa1"
    >
      {avisoGps}
      <h2 className="font-display text-app-card text-forest-ink">Ficha de campo — Etapa 1</h2>

      <div className="rounded-card bg-paper elev-lattice p-4 space-y-3">
        <h3 className="font-sans font-semibold text-forest-ink text-app-body">Dados do ponto</h3>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Código
          <input
            type="text"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            disabled={pending}
            data-testid="ficha-codigo"
            className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
          />
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Data da coleta
          <input
            type="date"
            value={dataColeta}
            onChange={(e) => setDataColeta(e.target.value)}
            disabled={pending}
            data-testid="ficha-data-coleta"
            className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
          />
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Campanha
          <input
            type="text"
            value={campanha}
            onChange={(e) => setCampanha(e.target.value)}
            disabled={pending}
            className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
          />
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Tipo de ponto
          <input
            type="text"
            value={tipoPonto}
            onChange={(e) => setTipoPonto(e.target.value)}
            disabled={pending}
            placeholder="Ex.: poço, trincheira"
            className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
          />
        </label>
      </div>

      <div className="rounded-card bg-paper elev-lattice p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-sans font-semibold text-forest-ink text-app-body">Localização</h3>
          <button
            type="button"
            onClick={usarGpsAtual}
            disabled={pending}
            data-testid="ficha-usar-gps"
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
              data-testid="ficha-latitude"
              className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-app-label text-lichen">
            Longitude
            <input
              type="text"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              disabled={pending}
              data-testid="ficha-longitude"
              className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
            />
          </label>
        </div>
      </div>

      <div className="rounded-card bg-paper elev-lattice p-4 space-y-3">
        <h3 className="font-sans font-semibold text-forest-ink text-app-body">Camada</h3>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1 text-app-label text-lichen">
            Cota inicial (m)
            <input
              type="text"
              value={cotaInicialM}
              onChange={(e) => setCotaInicialM(e.target.value)}
              disabled={pending}
              className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-app-label text-lichen">
            Cota final (m)
            <input
              type="text"
              value={cotaFinalM}
              onChange={(e) => setCotaFinalM(e.target.value)}
              disabled={pending}
              className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Espessura (m)
          <input
            type="text"
            value={espessuraM}
            onChange={(e) => setEspessuraM(e.target.value)}
            disabled={pending}
            className="border border-data rounded-input px-3 py-3 text-app-body text-forest-ink min-h-[44px]"
          />
        </label>
        <label className="flex items-center gap-2 text-app-body text-forest-ink min-h-[44px]">
          <input
            type="checkbox"
            checked={horizonteAproveitavel}
            onChange={(e) => setHorizonteAproveitavel(e.target.checked)}
            disabled={pending}
            className="w-5 h-5"
          />
          Horizonte aproveitável
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Descrição
          <textarea
            value={descricaoCamada}
            onChange={(e) => setDescricaoCamada(e.target.value)}
            disabled={pending}
            rows={2}
            className="border border-data rounded-input px-3 py-2 text-app-body text-forest-ink"
          />
        </label>
      </div>

      <div className="rounded-card bg-paper elev-lattice p-4 space-y-2">
        <h3 className="font-sans font-semibold text-forest-ink text-app-body">
          Restrições ambientais
        </h3>
        {AMBIENTAIS.map((a) => (
          <label
            key={a.itemKey}
            className="flex items-center gap-2 text-app-body text-forest-ink min-h-[44px]"
          >
            <input
              type="checkbox"
              checked={ambientais[a.itemKey] ?? false}
              onChange={() => toggleAmbiental(a.itemKey)}
              disabled={pending}
              data-testid={`ambiental-${a.itemKey}`}
              className="w-5 h-5"
            />
            {a.label}
          </label>
        ))}
      </div>

      {erro && (
        <p role="alert" className="text-app-body text-status-block-dot">
          {erro}
        </p>
      )}

      {queuedOffline && (
        <p className="text-app-body text-status-warn-dot" data-testid="ficha-queued-offline">
          Salvo offline — sincroniza automaticamente quando a conexão voltar.
        </p>
      )}

      {pontoCriadoId && (
        <div className="rounded-card bg-paper elev-lattice p-4 space-y-2">
          <p className="text-app-body text-status-ok-dot">Ponto de coleta salvo com sucesso.</p>
          <p className="text-app-label text-lichen">Fotos (opcional)</p>
          <Dropzone accept="image/*" multiple={false} onFiles={onFoto} />
        </div>
      )}

      <button
        type="button"
        onClick={onEnviar}
        disabled={pending || !codigo.trim() || !dataColeta || !latitude || !longitude}
        data-testid="ficha-enviar"
        className="w-full py-3 rounded-input bg-forest-ink text-white text-app-body font-semibold disabled:opacity-60 min-h-[56px]"
      >
        {pending ? "Enviando…" : "Enviar ficha"}
      </button>
    </section>
  );
}
