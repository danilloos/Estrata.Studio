"use client";

/**
 * Captura silenciosa de geolocalização no momento do submit — infra de
 * geo-auditoria (2026-08-21, migration 0037).
 *
 * Diferente do botão "usar GPS atual" de `AplicacaoCampoWizard.tsx` (que
 * preenche um campo de NEGÓCIO visível — onde a obra aconteceu), este hook
 * não tem UI própria: roda em background no submit para carimbar "onde
 * estava o dispositivo" como metadado de auditoria. Sem `watchPosition`
 * contínuo — não precisa, e evitaria drenar bateria/reincomodar permissão.
 *
 * Falha graciosa: indisponível/negado/timeout → `{lat: null, lng: null}`,
 * nunca lança. O dado é opcional em toda tabela retrofitada.
 */
export interface GeoCaptura {
  lat: number | null;
  lng: number | null;
}

const TIMEOUT_MS = 3000;

export function useGeoCaptura() {
  return function capturarGeo(): Promise<GeoCaptura> {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve({ lat: null, lng: null });
        return;
      }
      // O `timeout` do navegador só conta depois da permissão dada. Sem este
      // relógio, pedido de permissão sem resposta prende o botão em "Salvando…".
      setTimeout(() => resolve({ lat: null, lng: null }), TIMEOUT_MS + 1000);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve({ lat: null, lng: null }),
        { timeout: TIMEOUT_MS, maximumAge: 60_000 }
      );
    });
  };
}
