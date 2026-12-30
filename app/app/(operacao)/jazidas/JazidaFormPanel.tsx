"use client";

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import {
  JAZIDA_TIPOS,
  JAZIDA_TIPO_LABEL,
  JAZIDA_CONFIANCAS,
  JAZIDA_CONFIANCA_LABEL,
  type JazidaDetalheRow,
  type JazidaTipo,
  type JazidaConfianca,
} from "@/lib/jazida/schema";
import type { FornecedorListRow } from "@/lib/fornecedor/schema";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";
import {
  criarJazidaAction,
  salvarJazidaAction,
  type JazidaActionState,
} from "./actions";

/**
 * JazidaFormPanel — criação (inline na listagem) e edição (detalhe).
 * Mesmo painel nos dois modos (padrão EstudoSoloFormPanel da T-71).
 */

export interface JazidaFormPanelProps {
  fornecedores: FornecedorListRow[];
  mode: "create" | "edit";
  jazidaId?: string;
  initial?: JazidaDetalheRow;
}

const labelCls = "block text-app-label font-medium text-lichen mb-1.5";

function inputCls(hasError: boolean): string {
  return clsx(
    "w-full px-3 py-2 rounded-input border text-app-body text-forest-ink",
    "transition-colors",
    hasError ? "border-status-block-dot" : "border-data"
  );
}

export function JazidaFormPanel({ fornecedores, mode, jazidaId, initial }: JazidaFormPanelProps) {
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const [codigo, setCodigo] = useState(initial?.codigo ?? "");
  const [nomeCurto, setNomeCurto] = useState(initial?.nome_curto ?? "");
  const [variacoes, setVariacoes] = useState(initial?.variacoes ?? "");
  const [tipo, setTipo] = useState<JazidaTipo>(initial?.tipo ?? "jazida");
  const [municipio, setMunicipio] = useState(initial?.municipio ?? "");
  const [uf, setUf] = useState(initial?.uf ?? "");
  const [rodovia, setRodovia] = useState(initial?.rodovia ?? "");
  const [kmRef, setKmRef] = useState(initial?.km_ref?.toString() ?? "");
  const [sentido, setSentido] = useState(initial?.sentido ?? "");
  const [latitude, setLatitude] = useState(initial?.latitude?.toString() ?? "");
  const [longitude, setLongitude] = useState(initial?.longitude?.toString() ?? "");
  const [confianca, setConfianca] = useState<JazidaConfianca>(
    initial?.confianca_localizacao ?? "sem"
  );
  const [fonteCoordenada, setFonteCoordenada] = useState(initial?.fonte_coordenada ?? "");
  const [proprietarioId, setProprietarioId] = useState(initial?.proprietario_id ?? "");
  const [licencaNumero, setLicencaNumero] = useState(initial?.licenca_ambiental_numero ?? "");
  const [licencaValidade, setLicencaValidade] = useState(initial?.licenca_ambiental_validade ?? "");
  const [volume, setVolume] = useState(initial?.volume_aproveitavel_m3?.toString() ?? "");
  const [distancia, setDistancia] = useState(initial?.distancia_referencia_km?.toString() ?? "");
  const [usoPrevisto, setUsoPrevisto] = useState(initial?.uso_previsto ?? "");
  const [ativo, setAtivo] = useState(initial?.ativo ?? true);
  const [state, setState] = useState<JazidaActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const geo = await capturarGeo();
        const input = {
          codigo,
          nome_curto: nomeCurto,
          variacoes,
          tipo,
          municipio,
          uf,
          rodovia,
          km_ref: kmRef,
          sentido,
          latitude: latitude === "" ? undefined : Number(latitude),
          longitude: longitude === "" ? undefined : Number(longitude),
          confianca_localizacao: confianca,
          fonte_coordenada: fonteCoordenada,
          proprietario_id: proprietarioId,
          licenca_ambiental_numero: licencaNumero,
          licenca_ambiental_validade: licencaValidade,
          volume_aproveitavel_m3: volume,
          distancia_referencia_km: distancia,
          uso_previsto: usoPrevisto,
          ativo,
        };
        const result =
          mode === "edit" && jazidaId
            ? await salvarJazidaAction(jazidaId, input, geo)
            : await criarJazidaAction(input, geo);
        setState(result);
        if (result.ok && mode === "create") {
          setCodigo("");
          setNomeCurto("");
          setVariacoes("");
          setMunicipio("");
          setUf("");
          setRodovia("");
          setKmRef("");
          setSentido("");
          setLatitude("");
          setLongitude("");
          setFonteCoordenada("");
          setLicencaNumero("");
          setLicencaValidade("");
          setVolume("");
          setDistancia("");
          setUsoPrevisto("");
        }
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title={mode === "create" ? "Cadastrar jazida/pedreira" : "Editar jazida"}
      ctaLabel={mode === "create" ? "+ Nova jazida" : "Editar jazida"}
      data-testid="jazida-form-panel"
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-3 max-w-3xl" data-testid="jazida-form">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="jazida-codigo" className={labelCls}>
              Código *
            </label>
            <input
              id="jazida-codigo"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="Ex.: J-428B-S-116MG"
              className={inputCls(!!fieldError("codigo"))}
              data-testid="jazida-codigo"
            />
            {fieldError("codigo") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>
            )}
          </div>
          <div>
            <label htmlFor="jazida-nome-curto" className={labelCls}>
              Nome curto *
            </label>
            <input
              id="jazida-nome-curto"
              value={nomeCurto}
              onChange={(e) => setNomeCurto(e.target.value)}
              placeholder="Ex.: J428B"
              className={inputCls(!!fieldError("nome_curto"))}
              data-testid="jazida-nome-curto"
            />
            {fieldError("nome_curto") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("nome_curto")}</p>
            )}
          </div>
          <div>
            <label htmlFor="jazida-tipo" className={labelCls}>
              Tipo *
            </label>
            <select
              id="jazida-tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as JazidaTipo)}
              className={inputCls(false)}
              data-testid="jazida-tipo"
            >
              {JAZIDA_TIPOS.map((t) => (
                <option key={t} value={t}>
                  {JAZIDA_TIPO_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label htmlFor="jazida-municipio" className={labelCls}>
              Município
            </label>
            <input
              id="jazida-municipio"
              value={municipio}
              onChange={(e) => setMunicipio(e.target.value)}
              className={inputCls(false)}
              data-testid="jazida-municipio"
            />
          </div>
          <div>
            <label htmlFor="jazida-uf" className={labelCls}>
              UF
            </label>
            <input
              id="jazida-uf"
              value={uf}
              onChange={(e) => setUf(e.target.value.toUpperCase())}
              maxLength={2}
              placeholder="MG"
              className={inputCls(!!fieldError("uf"))}
              data-testid="jazida-uf"
            />
            {fieldError("uf") && <p className="text-app-label text-status-block-text mt-1">{fieldError("uf")}</p>}
          </div>
          <div>
            <label htmlFor="jazida-rodovia" className={labelCls}>
              Rodovia
            </label>
            <input
              id="jazida-rodovia"
              value={rodovia}
              onChange={(e) => setRodovia(e.target.value)}
              placeholder="Ex.: BR-116"
              className={inputCls(false)}
              data-testid="jazida-rodovia"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="jazida-km" className={labelCls}>
                KM ref
              </label>
              <input
                id="jazida-km"
                value={kmRef}
                onChange={(e) => setKmRef(e.target.value)}
                placeholder="428"
                className={inputCls(!!fieldError("km_ref"))}
                data-testid="jazida-km-ref"
              />
              {fieldError("km_ref") && (
                <p className="text-app-label text-status-block-text mt-1">{fieldError("km_ref")}</p>
              )}
            </div>
            <div>
              <label htmlFor="jazida-sentido" className={labelCls}>
                Sentido
              </label>
              <select
                id="jazida-sentido"
                value={sentido}
                onChange={(e) => setSentido(e.target.value)}
                className={inputCls(false)}
                data-testid="jazida-sentido"
              >
                <option value="">—</option>
                <option value="N">N</option>
                <option value="S">S</option>
                <option value="L">L</option>
                <option value="O">O</option>
              </select>
            </div>
          </div>
        </div>

        <MapsLinkInput
          onResolved={(lat, lng) => {
            setLatitude(String(lat));
            setLongitude(String(lng));
          }}
        />

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label htmlFor="jazida-lat" className={labelCls}>
              Latitude
            </label>
            <input
              id="jazida-lat"
              type="number"
              step="0.000001"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              className={inputCls(!!fieldError("latitude"))}
              data-testid="jazida-latitude"
            />
          </div>
          <div>
            <label htmlFor="jazida-lng" className={labelCls}>
              Longitude
            </label>
            <input
              id="jazida-lng"
              type="number"
              step="0.000001"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              className={inputCls(false)}
              data-testid="jazida-longitude"
            />
          </div>
          <div>
            <label htmlFor="jazida-confianca" className={labelCls}>
              Confiança loc.
            </label>
            <select
              id="jazida-confianca"
              value={confianca}
              onChange={(e) => setConfianca(e.target.value as JazidaConfianca)}
              className={inputCls(false)}
              data-testid="jazida-confianca"
            >
              {JAZIDA_CONFIANCAS.map((c) => (
                <option key={c} value={c}>
                  {JAZIDA_CONFIANCA_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="jazida-fonte-coord" className={labelCls}>
              Fonte coordenada
            </label>
            <input
              id="jazida-fonte-coord"
              value={fonteCoordenada}
              onChange={(e) => setFonteCoordenada(e.target.value)}
              placeholder="Ex.: KMZ consolidado"
              className={inputCls(false)}
              data-testid="jazida-fonte-coordenada"
            />
          </div>
        </div>
        {fieldError("latitude") && (
          <p className="text-app-label text-status-block-text">{fieldError("latitude")}</p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="jazida-proprietario" className={labelCls}>
              Proprietário
            </label>
            <select
              id="jazida-proprietario"
              value={proprietarioId}
              onChange={(e) => setProprietarioId(e.target.value)}
              className={inputCls(false)}
              data-testid="jazida-proprietario"
            >
              <option value="">Não informado</option>
              {fornecedores
                .filter((f) => f.ativo)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="jazida-licenca" className={labelCls}>
              Licença ambiental nº
            </label>
            <input
              id="jazida-licenca"
              value={licencaNumero}
              onChange={(e) => setLicencaNumero(e.target.value)}
              className={inputCls(false)}
              data-testid="jazida-licenca-numero"
            />
          </div>
          <div>
            <label htmlFor="jazida-licenca-val" className={labelCls}>
              Validade licença
            </label>
            <input
              id="jazida-licenca-val"
              type="date"
              value={licencaValidade ?? ""}
              onChange={(e) => setLicencaValidade(e.target.value)}
              className={inputCls(false)}
              data-testid="jazida-licenca-validade"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="jazida-volume" className={labelCls}>
              Volume aproveitável (m³)
            </label>
            <input
              id="jazida-volume"
              value={volume}
              onChange={(e) => setVolume(e.target.value)}
              className={inputCls(!!fieldError("volume_aproveitavel_m3"))}
              data-testid="jazida-volume"
            />
          </div>
          <div>
            <label htmlFor="jazida-distancia" className={labelCls}>
              Distância ref. (km)
            </label>
            <input
              id="jazida-distancia"
              value={distancia}
              onChange={(e) => setDistancia(e.target.value)}
              className={inputCls(!!fieldError("distancia_referencia_km"))}
              data-testid="jazida-distancia"
            />
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-app-body text-forest-ink">
              <input
                type="checkbox"
                checked={ativo}
                onChange={(e) => setAtivo(e.target.checked)}
                data-testid="jazida-ativo"
              />
              Ativa
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="jazida-uso" className={labelCls}>
              Uso previsto
            </label>
            <input
              id="jazida-uso"
              value={usoPrevisto}
              onChange={(e) => setUsoPrevisto(e.target.value)}
              placeholder="Ex.: Reforço do subleito, sub-base"
              className={inputCls(false)}
              data-testid="jazida-uso-previsto"
            />
          </div>
          <div>
            <label htmlFor="jazida-variacoes" className={labelCls}>
              Variações de código
            </label>
            <input
              id="jazida-variacoes"
              value={variacoes}
              onChange={(e) => setVariacoes(e.target.value)}
              placeholder="Ex.: J428B, J-428B-S-E"
              className={inputCls(false)}
              data-testid="jazida-variacoes"
            />
          </div>
        </div>

        {state && !state.ok && state.error && (
          <p className="text-app-body text-status-block-text" role="alert" data-testid="jazida-form-error">
            {state.error}
          </p>
        )}
        {state && state.ok && (
          <p className="text-app-body text-status-ok-text" role="status" data-testid="jazida-form-success">
            Jazida salva com sucesso.
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="jazida-btn-salvar"
        >
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : mode === "create" ? "Cadastrar jazida" : "Salvar alterações"}
        </button>
      </form>
    </FormPanel>
  );
}
