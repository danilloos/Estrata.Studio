"use client";

import { useState } from "react";
import { isGoogleMapsHost, parseCoordsFromMapsUrl } from "@/lib/mapas/google-maps";

/**
 * MapsLinkInput — campo "colar link do Google Maps" pra preencher
 * latitude/longitude (padrão Estrata.studio).
 *
 * Extraído do `ObraFormPanel` (única ocorrência original) porque virou a 2ª
 * ocorrência do mesmo padrão exigida em vários forms (pilha, jazida, usina,
 * trecho) — SEC-2 §1: extrai na 2ª ocorrência, não replica pra 5ª/6ª/7ª.
 *
 * Agnóstico de como o form guarda o valor resolvido: `onResolved(lat, lng)`
 * é a única saída — o caller decide se chama `setValue` (RHF), `setState`
 * (useState) ou escreve direto no DOM (form nativo com inputs `readOnly`,
 * padrão de `UsinaFormPanel`/`useBuscaCnpj`).
 *
 * Resolução em 2 estágios: regex local primeiro (`parseCoordsFromMapsUrl`,
 * sem round-trip) — só chama o resolver server-side quando o link é curto
 * (`maps.app.goo.gl`) e precisa seguir redirect (CORS bloqueia isso no
 * browser).
 */

export interface MapsLinkInputProps {
  onResolved: (lat: number, lng: number) => void;
  label?: string;
  className?: string;
}

export function MapsLinkInput({
  onResolved,
  label = "Link do Google Maps",
  className = "",
}: MapsLinkInputProps) {
  const [link, setLink] = useState("");
  const [resolvendo, setResolvendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function resolver(valorBruto: string) {
    const valor = valorBruto.trim();
    setErro(null);
    if (!valor) return;

    const direto = parseCoordsFromMapsUrl(valor);
    if (direto) {
      onResolved(direto.latitude, direto.longitude);
      return;
    }

    if (!isGoogleMapsHost(valor)) {
      setErro("Cole um link do Google Maps (google.com/maps ou maps.app.goo.gl).");
      return;
    }

    setResolvendo(true);
    try {
      const res = await fetch("/api/mapas/resolver-coordenadas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: valor }),
      });
      const data = await res.json();
      if (data.ok) {
        onResolved(data.latitude, data.longitude);
      } else {
        setErro(data.erro ?? "Não achamos coordenadas nesse link.");
      }
    } catch {
      setErro("Falha ao resolver o link. Tente novamente.");
    } finally {
      setResolvendo(false);
    }
  }

  return (
    <label className={`block ${className}`} data-testid="maps-link-input">
      <span className="text-app-label font-medium text-lichen">{label}</span>
      <input
        type="text"
        value={link}
        onChange={(e) => setLink(e.target.value)}
        onPaste={(e) => {
          const colado = e.clipboardData.getData("text");
          setLink(colado);
          setTimeout(() => resolver(colado), 0);
        }}
        onBlur={(e) => resolver(e.target.value)}
        placeholder="Cole o link da localização no Google Maps"
        className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        data-testid="maps-link-input-field"
      />
      {resolvendo && (
        <p className="text-app-label text-lichen mt-1" data-testid="maps-link-input-resolvendo">
          Capturando coordenadas…
        </p>
      )}
      {erro && (
        <p className="text-app-label text-status-block-text mt-1" data-testid="maps-link-input-erro">
          {erro}
        </p>
      )}
    </label>
  );
}
