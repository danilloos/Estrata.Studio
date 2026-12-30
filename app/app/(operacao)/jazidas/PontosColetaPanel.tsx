"use client";

import { useRef, useState } from "react";
import { ExcluirIcon, FecharIcon, NovoIcon, SalvarIcon } from "@/components/icons/acao";
import { uuid } from "@/lib/offline/queue";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import clsx from "clsx";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";
import { Dropzone } from "@/components/ui/Dropzone";
import { useOfflineQueue } from "@/lib/offline/useOfflineQueue";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { SoEscrita } from "@/lib/hooks/usePodeEscrever";
import {
  PONTO_ETAPAS,
  PONTO_ETAPA_LABEL,
  type PontoColetaRow,
  type PontoEtapa,
} from "@/lib/jazida/schema";
import { JazidaMapPanel } from "./JazidaMapPanel";
import {
  criarPontoColetaAction,
  criarCamadaAction,
  excluirCamadaAction,
  anexarPontoFotoAction,
  type JazidaActionState,
  type AnexarPontoFotoState,
} from "./actions";

/**
 * PontosColetaPanel (Fase 5) — master-detail: mapa + novo ponto + lista +
 * detalhe do ponto selecionado (camadas/horizontes + fotos de campo).
 *
 * Mapa e lista compartilham o selectedId (click no marker seleciona na
 * lista, click na lista faz flyTo) — tudo num client component porque o
 * estado é local da interação.
 *
 * Fotos: só-online v1 (mesma decisão do T-66 — binário não entra na fila
 * IndexedDB).
 */

const labelCls = "block text-app-label font-medium text-lichen mb-1.5";

function inputCls(hasError: boolean): string {
  return clsx(
    "w-full px-3 py-2 rounded-input border text-app-body text-forest-ink",
    "transition-colors",
    hasError ? "border-status-block-dot" : "border-data"
  );
}

export interface PontosColetaPanelProps {
  jazidaId: string;
  pontos: PontoColetaRow[];
  jazidaLatitude: number | null;
  jazidaLongitude: number | null;
}

export function PontosColetaPanel({
  jazidaId,
  pontos,
  jazidaLatitude,
  jazidaLongitude,
}: PontosColetaPanelProps) {
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const { avisoGps, antesDoGps } = useAvisoGps("jazida");
  const { online } = useOfflineQueue();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = pontos.find((p) => p.id === selectedId) ?? null;

  // --- form novo ponto ---
  const [codigo, setCodigo] = useState("");
  const [dataColeta, setDataColeta] = useState("");
  const [etapa, setEtapa] = useState("");
  const [campanha, setCampanha] = useState("");
  const [tipoPonto, setTipoPonto] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [profundidade, setProfundidade] = useState("");
  const [nivelAgua, setNivelAgua] = useState("");
  const [observacao, setObservacao] = useState("");
  const [state, setState] = useState<JazidaActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  async function usarGpsAtual() {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    await antesDoGps();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
      },
      () => undefined,
      { timeout: 5000, maximumAge: 30_000 }
    );
  }

  function onSubmitPonto(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        await antesDoGps();
        const geo = await capturarGeo();
        const result = await criarPontoColetaAction(
          {
            jazida_id: jazidaId,
            codigo,
            data_coleta: dataColeta,
            etapa,
            campanha,
            tipo_ponto: tipoPonto,
            latitude: latitude === "" ? undefined : Number(latitude),
            longitude: longitude === "" ? undefined : Number(longitude),
            profundidade_m: profundidade,
            nivel_agua_m: nivelAgua,
            observacao,
          },
          geo
        );
        setState(result);
        if (result.ok) {
          setCodigo("");
          setDataColeta("");
          setEtapa("");
          setCampanha("");
          setTipoPonto("");
          setLatitude("");
          setLongitude("");
          setProfundidade("");
          setNivelAgua("");
          setObservacao("");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  // --- fotos do ponto selecionado ---
  const [fotoPendente, setFotoPendente] = useState(false);
  const [fotoErro, setFotoErro] = useState<string | null>(null);
  // Um identificador de envio por arquivo escolhido: toque duplo ou reenvio do mesmo arquivo grava uma foto só.
  const enviosRef = useRef(new WeakMap<File, string>());

  async function enviarFotos(files: File[]) {
    if (!selected || files.length === 0) return;
    setFotoPendente(true);
    setFotoErro(null);
    try {
      for (const file of files) {
        const fd = new FormData();
        fd.set("ponto_coleta_id", selected.id);
        fd.set("jazida_id", jazidaId);
        fd.set("foto", file);
        let envio = enviosRef.current.get(file);
        if (!envio) {
          envio = uuid();
          enviosRef.current.set(file, envio);
        }
        fd.set("envio_id", envio);
        const result: AnexarPontoFotoState = await anexarPontoFotoAction(null, fd);
        if (!result?.ok) {
          setFotoErro(result?.error ?? "Falha no upload.");
          break;
        }
      }
      router.refresh();
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setFotoErro("Falha de rede no upload.");
    } finally {
      setFotoPendente(false);
    }
  }

  // Agrupa por campanha (evidência BD GPV: coletas vêm em campanhas,
  // ex. "Nova Coleta 12-05-26"); sem campanha → "(sem campanha)".
  const campanhas = new Map<string, PontoColetaRow[]>();
  for (const p of pontos) {
    const key = p.campanha ?? "(sem campanha)";
    const list = campanhas.get(key) ?? [];
    list.push(p);
    campanhas.set(key, list);
  }

  return (
    <section
      className="space-y-4"
      aria-label="Pontos de coleta"
      data-testid="pontos-coleta-panel"
    >
      {avisoGps}
      <h2 className="font-display text-app-card text-forest-ink">
        Pontos de coleta{" "}
        <span className="text-lichen font-medium text-app-label ml-1">
          ({pontos.length} {pontos.length === 1 ? "ponto" : "pontos"})
        </span>
      </h2>

      <JazidaMapPanel
        pontos={pontos}
        selectedId={selectedId}
        onSelect={setSelectedId}
        jazidaLatitude={jazidaLatitude}
        jazidaLongitude={jazidaLongitude}
      />

      {/* --- Novo ponto --- */}
      <SoEscrita>
      <div className="rounded-card bg-paper elev-lattice p-4">
        <h3 className="font-display text-app-card text-forest-ink mb-3">
          Registrar ponto de coleta
        </h3>
        <form onSubmit={onSubmitPonto} className="space-y-4" data-testid="ponto-coleta-form">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ponto-codigo" className={labelCls}>
                Código *
              </label>
              <input
                id="ponto-codigo"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="Ex.: AM 01"
                className={inputCls(!!fieldError("codigo"))}
                data-testid="ponto-coleta-codigo"
              />
              {fieldError("codigo") && (
                <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>
              )}
            </div>
            <div>
              <label htmlFor="ponto-data" className={labelCls}>
                Data da coleta *
              </label>
              <input
                id="ponto-data"
                type="date"
                value={dataColeta}
                onChange={(e) => setDataColeta(e.target.value)}
                className={inputCls(!!fieldError("data_coleta"))}
                data-testid="ponto-coleta-data"
              />
              {fieldError("data_coleta") && (
                <p className="text-app-label text-status-block-text mt-1">{fieldError("data_coleta")}</p>
              )}
            </div>
            <div>
              <label htmlFor="ponto-etapa" className={labelCls}>
                Etapa da investigação
              </label>
              <select
                id="ponto-etapa"
                value={etapa}
                onChange={(e) => setEtapa(e.target.value)}
                className={inputCls(false)}
                data-testid="ponto-coleta-etapa"
              >
                <option value="">—</option>
                {PONTO_ETAPAS.map((et) => (
                  <option key={et} value={et}>
                    {PONTO_ETAPA_LABEL[et]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ponto-campanha" className={labelCls}>
                Campanha
              </label>
              <input
                id="ponto-campanha"
                value={campanha}
                onChange={(e) => setCampanha(e.target.value)}
                placeholder="Ex.: Nova Coleta 12-05-26"
                className={inputCls(false)}
                data-testid="ponto-coleta-campanha"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ponto-tipo" className={labelCls}>
                Tipo de ponto
              </label>
              <input
                id="ponto-tipo"
                value={tipoPonto}
                onChange={(e) => setTipoPonto(e.target.value)}
                placeholder="Ex.: Poço 60×60"
                className={inputCls(false)}
                data-testid="ponto-coleta-tipo"
              />
            </div>
            <div>
              <label htmlFor="ponto-lat" className={labelCls}>
                Latitude *
              </label>
              <input
                id="ponto-lat"
                type="number"
                step="0.000001"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className={inputCls(!!fieldError("latitude"))}
                data-testid="ponto-coleta-latitude"
              />
            </div>
            <div>
              <label htmlFor="ponto-lng" className={labelCls}>
                Longitude *
              </label>
              <input
                id="ponto-lng"
                type="number"
                step="0.000001"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className={inputCls(false)}
                data-testid="ponto-coleta-longitude"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={usarGpsAtual}
                className="btn btn-outline btn-sm w-full"
                data-testid="ponto-coleta-btn-gps"
              >
                📍 Usar GPS atual
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ponto-prof" className={labelCls}>
                Profundidade (m)
              </label>
              <input
                id="ponto-prof"
                value={profundidade}
                onChange={(e) => setProfundidade(e.target.value)}
                className={inputCls(!!fieldError("profundidade_m"))}
                data-testid="ponto-coleta-profundidade"
              />
            </div>
            <div>
              <label htmlFor="ponto-agua" className={labelCls}>
                Nível d&apos;água (m)
              </label>
              <input
                id="ponto-agua"
                value={nivelAgua}
                onChange={(e) => setNivelAgua(e.target.value)}
                className={inputCls(false)}
                data-testid="ponto-coleta-nivel-agua"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="ponto-obs" className={labelCls}>
                Observação
              </label>
              <input
                id="ponto-obs"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                className={inputCls(false)}
                data-testid="ponto-coleta-observacao"
              />
            </div>
          </div>

          {state && !state.ok && state.error && (
            <p className="text-app-body text-status-block-text" role="alert" data-testid="ponto-coleta-form-error">
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
            data-testid="ponto-coleta-btn-salvar"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Registrar ponto"}
          </button>
        </form>
      </div>
      </SoEscrita>

      {/* --- Lista por campanha --- */}
      {pontos.length > 0 && (
        <div className="space-y-4" data-testid="ponto-coleta-lista">
          {[...campanhas.entries()].map(([nome, lista]) => (
            <div key={nome}>
              <h3 className="text-app-label font-medium text-lichen mb-2">
                {nome}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {lista.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id === selectedId ? null : p.id)}
                    className={clsx(
                      "text-left rounded-lg border p-3 transition-colors",
                      p.id === selectedId
                        ? "border-forest-ink bg-forest-ink/5"
                        : "border-data bg-paper hover:border-forest-ink/40"
                    )}
                    data-testid={`ponto-coleta-card-${p.codigo.replace(/\s+/g, "-")}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans font-bold text-forest-ink text-app-body">
                        {p.codigo}
                      </span>
                      <span className="text-app-label text-lichen">
                        {new Date(p.data_coleta + "T00:00:00").toLocaleDateString("pt-BR")}
                      </span>
                    </div>
                    <p className="text-app-label text-lichen mt-1">
                      {p.etapa ? PONTO_ETAPA_LABEL[p.etapa as PontoEtapa] : "Sem etapa"}
                      {p.profundidade_m !== null ? ` · prof. ${p.profundidade_m} m` : ""}
                      {p.camadas.length > 0
                        ? ` · ${p.camadas.length} camada${p.camadas.length > 1 ? "s" : ""}`
                        : ""}
                      {p.fotos.length > 0 ? ` · ${p.fotos.length} foto${p.fotos.length > 1 ? "s" : ""}` : ""}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* --- Detalhe do ponto selecionado: camadas + fotos --- */}
      {selected && (
        <div
          className="rounded-card bg-paper elev-lattice p-4 space-y-4 border border-forest-ink/30"
          data-testid="ponto-coleta-detalhe"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-app-card text-forest-ink">
                Ponto {selected.codigo}
              </h3>
              <p className="text-app-label text-lichen">
                {new Date(selected.data_coleta + "T00:00:00").toLocaleDateString("pt-BR")}
                {selected.tipo_ponto ? ` · ${selected.tipo_ponto}` : ""} ·{" "}
                {selected.latitude.toFixed(6)}, {selected.longitude.toFixed(6)}
                {selected.nivel_agua_m !== null
                  ? ` · nível d'água ${selected.nivel_agua_m} m`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <SoEscrita>
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/ensaios?action=addEnsaio&ref_tipo=ponto_coleta&ref_id=${selected.id}&ref_label=${encodeURIComponent(selected.codigo)}`
                  )
                }
                data-testid="ponto-coleta-ensaio"
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline"
              >
                <NovoIcon width={16} height={16} />
                Registrar ensaio
              </button>
              </SoEscrita>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex items-center text-app-label text-lichen hover:text-forest-ink"
                aria-label="Fechar detalhe do ponto"
                data-testid="ponto-coleta-fechar"
              >
                <FecharIcon width={16} height={16} />
              </button>
            </div>
          </div>

          <CamadasSection jazidaId={jazidaId} ponto={selected} />

          <div className="flex flex-col gap-2">
            <h4 className="font-display text-app-body text-forest-ink">
              Fotos de campo
            </h4>
            <SoEscrita>
            {!online && (
              <p
                data-testid="ponto-fotos-offline-aviso"
                className="text-app-label text-status-warn-text p-2 bg-status-warn-bg rounded border border-status-warn-dot"
              >
                ⚠️ Sem conexão — o upload de fotos é só-online. Anexe quando recuperar o sinal.
              </p>
            )}
            <Dropzone
              accept="image/*"
              multiple
              onFiles={(files) => void enviarFotos(files)}
              hint="JPG/PNG até 8 MB — fotos da sondagem/malha/acesso (relatório fotográfico)."
            />
            </SoEscrita>
            <p className="sr-only" aria-live="polite">
              {fotoPendente ? "Enviando foto…" : fotoErro ?? ""}
            </p>
            {fotoErro && (
              <p role="alert" data-testid="ponto-fotos-erro" className="text-app-label text-status-block-text">
                {fotoErro}
              </p>
            )}
            {selected.fotos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" data-testid="ponto-fotos-grid">
                {selected.fotos.map((f) => (
                  <a
                    key={f.id}
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    title={f.nome_arquivo}
                    className="block rounded overflow-hidden border border-data"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={f.url}
                      alt={f.nome_arquivo}
                      className="w-full h-24 object-cover"
                      loading="lazy"
                    />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Camadas/horizontes — lista + add + excluir do ponto selecionado
// ---------------------------------------------------------------------------

function CamadasSection({ jazidaId, ponto }: { jazidaId: string; ponto: PontoColetaRow }) {
  const router = useRouter();
  const proximaOrdem =
    ponto.camadas.reduce((max, c) => Math.max(max, c.ordem), 0) + 1;
  const [ordem, setOrdem] = useState(String(proximaOrdem));
  const [cotaInicial, setCotaInicial] = useState("");
  const [cotaFinal, setCotaFinal] = useState("");
  const [espessura, setEspessura] = useState("");
  const [aproveitavel, setAproveitavel] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function onSubmitCamada(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarCamadaAction(ponto.id, jazidaId, {
          ordem,
          cota_inicial_m: cotaInicial,
          cota_final_m: cotaFinal,
          espessura_m: espessura,
          horizonte_aproveitavel: aproveitavel,
          descricao,
        });
        if (result.ok) {
          setOrdem(String(proximaOrdem + 1));
          setCotaInicial("");
          setCotaFinal("");
          setEspessura("");
          setAproveitavel(false);
          setDescricao("");
          setErro(null);
          router.refresh();
        } else {
          setErro(result.error ?? "Falha ao salvar a camada.");
        }
      } finally {
        setPending(false);
      }
    })();
  }

  function excluir(camadaId: string) {
    void (async () => {
      const result = await excluirCamadaAction(camadaId, jazidaId);
      if (!result.ok) setErro(result.error ?? "Falha ao excluir.");
      else router.refresh();
    })();
  }

  return (
    <div className="space-y-2" data-testid="ponto-camadas-section">
      <h4 className="font-display text-app-body text-forest-ink">
        Camadas / horizontes{" "}
        <span className="text-lichen font-normal">
          ({ponto.camadas.length})
        </span>
      </h4>
      {ponto.camadas.length > 0 && (
        <ul className="divide-y divide-subtle data-border rounded-card bg-paper" data-testid="ponto-camadas-lista">
          {ponto.camadas.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-app-cell font-semibold text-forest-ink font-mono shrink-0">
                  #{c.ordem}
                </span>
                <span className="text-app-cell text-lichen font-mono shrink-0">
                  {c.cota_inicial_m ?? "?"}–{c.cota_final_m ?? "?"} m
                  {c.espessura_m !== null ? ` (e=${c.espessura_m} m)` : ""}
                </span>
                {c.horizonte_aproveitavel && (
                  <span
                    className="text-app-label text-status-ok-text font-semibold shrink-0"
                    data-testid={`ponto-camada-aproveitavel-${c.ordem}`}
                  >
                    ● aproveitável
                  </span>
                )}
                {c.descricao && (
                  <span className="text-app-cell text-lichen truncate">{c.descricao}</span>
                )}
              </div>
              <SoEscrita>
              <button
                type="button"
                onClick={() => excluir(c.id)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-status-block-text hover:underline shrink-0"
                aria-label={`Excluir camada ${c.ordem}`}
                data-testid={`ponto-camada-excluir-${c.ordem}`}
              >
                <ExcluirIcon width={16} height={16} />
                excluir
              </button>
              </SoEscrita>
            </li>
          ))}
        </ul>
      )}
      <SoEscrita>
      <form onSubmit={onSubmitCamada} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end" data-testid="ponto-camada-form">
        <div>
          <label htmlFor="camada-ordem" className={labelCls}>Ordem *</label>
          <input id="camada-ordem" type="number" min={1} value={ordem}
            onChange={(e) => setOrdem(e.target.value)}
            className={inputCls(false)} data-testid="ponto-camada-ordem" />
        </div>
        <div>
          <label htmlFor="camada-ini" className={labelCls}>Cota ini (m)</label>
          <input id="camada-ini" value={cotaInicial} onChange={(e) => setCotaInicial(e.target.value)}
            className={inputCls(false)} data-testid="ponto-camada-cota-inicial" />
        </div>
        <div>
          <label htmlFor="camada-fim" className={labelCls}>Cota fim (m)</label>
          <input id="camada-fim" value={cotaFinal} onChange={(e) => setCotaFinal(e.target.value)}
            className={inputCls(false)} data-testid="ponto-camada-cota-final" />
        </div>
        <div>
          <label htmlFor="camada-esp" className={labelCls}>Espessura (m)</label>
          <input id="camada-esp" value={espessura} onChange={(e) => setEspessura(e.target.value)}
            className={inputCls(false)} data-testid="ponto-camada-espessura" />
        </div>
        <div className="flex items-center pb-2">
          <label className="flex items-center gap-1.5 text-app-label text-forest-ink">
            <input type="checkbox" checked={aproveitavel}
              onChange={(e) => setAproveitavel(e.target.checked)}
              data-testid="ponto-camada-aproveitavel-check" />
            Aproveitável
          </label>
        </div>
        <div className="flex gap-2">
          <input
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Descrição do material"
            className={inputCls(false)}
            data-testid="ponto-camada-descricao"
            aria-label="Descrição do material"
          />
          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm disabled:opacity-60 shrink-0"
            data-testid="ponto-camada-btn-salvar"
          >
            +
          </button>
        </div>
      </form>
      </SoEscrita>
      {erro && (
        <p role="alert" className="text-app-label text-status-block-text" data-testid="ponto-camada-erro">
          {erro}
        </p>
      )}
    </div>
  );
}
