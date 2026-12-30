"use client";

/**
 * DefinirLocalizacaoUsina — define ou troca a coordenada da usina (T-250 4b-d), no molde do
 * `DefinirCodigoUsina`. A conferência do GPS da saída (0139) mede a distância até ela; sem
 * coordenada, toda saída sai "Usina sem coordenada cadastrada". A página só renderiza para
 * `podeGerirUsina` (a action confere a mesma função). Aceita o link do Google Maps
 * (`MapsLinkInput`) ou lat/lng digitados. Sem `<form>`: os botões são `type="button"`.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";
import { definirLocalizacaoUsinaAction } from "@/lib/usina/actions";
import { COORDENADA_USINA_SCHEMA } from "@/lib/usina/schema";
import { SalvarIcon } from "@/components/icons/acao";

const CASAS = 6;
const CAMPO = "w-36 rounded-md border border-subtle px-2 py-1 font-mono text-app-body";

export function DefinirLocalizacaoUsina({ usinaId, latitude, longitude }: {
  usinaId: string;
  latitude: number | null;
  longitude: number | null;
}) {
  const router = useRouter();
  const tem = latitude !== null && longitude !== null;
  const [aberto, setAberto] = useState(false);
  const [lat, setLat] = useState(tem ? latitude.toFixed(CASAS) : "");
  const [lng, setLng] = useState(tem ? longitude.toFixed(CASAS) : "");
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const validacao = COORDENADA_USINA_SCHEMA.safeParse({ latitude: lat, longitude: lng });
  const aviso = (lat !== "" || lng !== "") && !validacao.success ? validacao.error.issues[0]?.message : null;

  const salvar = async () => {
    setPendente(true);
    setErro(null);
    try {
      const r = await definirLocalizacaoUsinaAction(usinaId, lat.trim(), lng.trim());
      if (r?.ok) {
        setAberto(false);
        router.refresh();
      } else setErro(r.error || "Falha ao salvar a localização.");
    } catch {
      setErro("Falha ao salvar a localização.");
    } finally {
      setPendente(false);
    }
  };

  return (
    <div className="mt-1" data-testid="usina-localizacao">
      <p className="text-app-body text-lichen">
        Localização:{" "}
        {tem ? (
          <span className="font-mono text-forest-ink">{latitude.toFixed(CASAS)}, {longitude.toFixed(CASAS)}</span>
        ) : (
          <span className="text-status-warn-text">sem coordenada (a saída não confere o GPS)</span>
        )}
        {!aberto && (
          <button type="button" className="btn btn-sm btn-outline ml-2" onClick={() => setAberto(true)}>
            {tem ? "Trocar localização" : "Definir localização"}
          </button>
        )}
      </p>
      {aberto && (
        <div className="mt-2 space-y-2 rounded-md border border-subtle p-3 max-w-lg">
          <MapsLinkInput onResolved={(la, lo) => { setLat(la.toFixed(CASAS)); setLng(lo.toFixed(CASAS)); }} />
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-app-label text-lichen">
              <span className="block">Latitude</span>
              <input aria-label="Latitude" value={lat} inputMode="decimal" placeholder="-12.970000"
                onChange={(e) => setLat(e.target.value)} className={CAMPO} />
            </label>
            <label className="text-app-label text-lichen">
              <span className="block">Longitude</span>
              <input aria-label="Longitude" value={lng} inputMode="decimal" placeholder="-38.500000"
                onChange={(e) => setLng(e.target.value)} className={CAMPO} />
            </label>
            <button type="button" className="btn btn-sm btn-fill disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap"
              disabled={pendente || !validacao.success} onClick={() => void salvar()}>
              <SalvarIcon width={20} height={20} />
              Salvar
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => { setAberto(false); setErro(null); }}>
              Cancelar
            </button>
          </div>
          {aviso && <p className="text-app-label text-status-warn-text">{aviso}</p>}
        </div>
      )}
      {erro && (
        <p className="mt-1 text-app-label text-status-block-text" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
