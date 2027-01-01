import type { LiganteUsina } from "@/lib/ligante_conta/status";

export interface MapaObraNc {
  obraId: string;
  nome: string;
  latitude: number | null;
  longitude: number | null;
  taxaNcPct: number | null;
  /** Quem não vê relatórios (fiscal da usina, apontador): a taxa não foi consultada; o marcador não mostra taxa. */
  semTaxa?: true;
}

export interface MapaUsinaProducao {
  usinaId: string;
  nome: string;
  latitude: number;
  longitude: number;
  producaoT: number;
}

export interface MapaUsinaEstoque {
  usinaId: string;
  nome: string;
  latitude: number | null;
  longitude: number | null;
  /** Pior situação entre as contas de ligante da usina. */
  ligante: LiganteUsina;
  saldoRapT: number;
  saldoRapEstimado: boolean;
}

export interface MapaPatioFresagem {
  patioId: string;
  nome: string;
  latitude: number;
  longitude: number;
  massaT: number;
}

/** Só pontos com coordenada válida entram no mapa — filtro compartilhado pelas 4 camadas. */
export function comGeo<T extends { latitude: number | null; longitude: number | null }>(
  rows: T[]
): (T & { latitude: number; longitude: number })[] {
  return rows.filter(
    (r): r is T & { latitude: number; longitude: number } =>
      typeof r.latitude === "number" &&
      typeof r.longitude === "number" &&
      Number.isFinite(r.latitude) &&
      Number.isFinite(r.longitude)
  );
}
