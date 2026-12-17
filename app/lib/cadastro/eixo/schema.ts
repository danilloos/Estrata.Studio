import { z } from "@/lib/zod";
import type { Cenario, SentidoEixo, TipoEixo } from "@/lib/cadastro/status";

/** Uma linha da lista de eixos da concessão. */
export interface EixoLinha {
  id: string;
  codigo: string;
  rodovia: string;
  uf: string;
  tipo: TipoEixo;
  sentido: SentidoEixo | null;
  cenario: Cenario;
  vig_ini: string;
  vig_fim: string | null;
  /** Quantidade de partes por trecho SNV. */
  partes: number;
}

export const gerarEixosEntrada = z.object({ projetoId: z.string().guid() });

export type ResultadoGerarEixos =
  | { ok: true; criados: number; atualizados: number }
  | { ok: false; error: string };
