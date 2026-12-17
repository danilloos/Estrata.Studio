import { z } from "@/lib/zod";
import type { Cenario } from "@/lib/cadastro/status";
import type { TipoCurvaVertical } from "@/lib/domain/cadastro/greide";

export const carregarPerfilEntrada = z.object({ eixoId: z.string().guid() });

export type ResultadoCarregarPerfil = { ok: true; pontos: number } | { ok: false; error: string };

/** Um PIV do greide, como o banco o devolve (derivados já calculados pelo gatilho). */
export interface PivLinha {
  id: string;
  /** Trecho SNV; o `km_piv` e os km da curva são km SNV desse trecho. */
  trecho_snv: string;
  km_piv: number;
  cota_piv: number;
  rampa_entrada_pct: number | null;
  rampa_saida_pct: number | null;
  comp_curva_m: number;
  km_pcv: number | null;
  km_ptv: number | null;
  tipo_curva: TipoCurvaVertical | null;
  valor_k: number | null;
  cenario: Cenario;
  vig_ini: string;
  vig_fim: string | null;
}
