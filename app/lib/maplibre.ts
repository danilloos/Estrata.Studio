import * as maplibregl from "maplibre-gl";

/**
 * Ponto único de import do maplibre-gl (T-179, upgrade 5 → 6).
 *
 * O v6 é ESM-only e acha o worker em runtime por
 * `new URL("./maplibre-gl-worker.mjs", import.meta.url)` — relativo ao chunk
 * do bundle, onde o webpack não emitiu nada (nome montado em runtime) → 404
 * e mapa sem dado. Aqui o `new URL` literal faz o webpack emitir o worker
 * como asset com hash, sempre na versão instalada. O `in` é por causa dos
 * testes: mockam o pacote sem `setWorkerUrl`, e o proxy de mock do vitest
 * lança erro já na leitura de export ausente.
 */
if ("setWorkerUrl" in maplibregl) {
  maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
}

export { maplibregl };
