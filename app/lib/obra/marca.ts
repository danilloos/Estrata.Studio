import { NOME_PRODUTO } from "@/lib/brand";

/** T-210 — marcas mostradas no topo de `/obras` e `/painel` (SPECS §Home-Obras §14 L1). */
export interface MarcaCliente {
  tenantNome: string;
  tenantLogoUrl: string | null;
  concessoes: { id: string; nome: string; logoUrl: string | null }[];
}

export const MARCA_NEUTRA: MarcaCliente = { tenantNome: NOME_PRODUTO, tenantLogoUrl: null, concessoes: [] };
