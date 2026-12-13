import "server-only";
import type { QueryClient } from "@/lib/db/types";

/**
 * Derivação de geometria a partir da malha (T-169 f7) — §5.
 *
 * Chama as RPCs `malha_linha`/`malha_ponto` (mig 0086, SECURITY INVOKER)
 * pelo client RLS do usuário: quem não enxerga os marcos da concessão recebe
 * `null` — e o chamador transforma em erro de campo "Não há malha
 * cadastrada neste intervalo", nunca em coordenada vazia.
 *
 * O PostgREST serializa `geometry` como objeto GeoJSON — o mesmo formato que
 * aceita de volta no insert (ST_GeomFromGeoJSON), então o resultado vai
 * direto para a coluna sem conversão.
 */

export interface GeometriaFaixa {
  /** GeoJSON LineString do trecho da malha (null com < 2 marcos: pontual ou < 100 m). */
  linha: Record<string, unknown> | null;
  /** GeoJSON Point no km inicial — marco a ≤ 0,1 km, senão início da linha. null = sem malha no intervalo. */
  ponto: Record<string, unknown> | null;
  latitude: number | null;
  longitude: number | null;
}

type Cliente = Pick<QueryClient, "rpc">;

export async function derivarGeometriaFaixa(
  supabase: Cliente,
  projetoId: string,
  rodovia: string,
  kmInicial: number,
  kmFinal: number
): Promise<GeometriaFaixa> {
  const [{ data: linha }, { data: ponto }] = await Promise.all([
    supabase.rpc("malha_linha", {
      p_projeto: projetoId,
      p_rodovia: rodovia,
      p_km_ini: kmInicial,
      p_km_fim: kmFinal,
    }),
    supabase.rpc("malha_ponto", {
      p_projeto: projetoId,
      p_rodovia: rodovia,
      p_km: kmInicial,
    }),
  ]);

  // Km inicial antes do 1º marco (faixa invade o fim da malha) → início da
  // linha; mesma regra do trigger `obra_faixa_preencher_obra_geom` (0086).
  const inicioDaLinha = (linha as { coordinates?: unknown[] } | null)?.coordinates?.[0];
  const pontoFinal =
    (ponto as Record<string, unknown> | null) ??
    (inicioDaLinha ? { type: "Point", coordinates: inicioDaLinha } : null);

  let latitude: number | null = null;
  let longitude: number | null = null;
  const coords = (pontoFinal as { coordinates?: unknown } | null)?.coordinates;
  if (Array.isArray(coords) && typeof coords[0] === "number" && typeof coords[1] === "number") {
    longitude = coords[0];
    latitude = coords[1];
  }

  return {
    linha: (linha as Record<string, unknown> | null) ?? null,
    ponto: pontoFinal,
    latitude,
    longitude,
  };
}
