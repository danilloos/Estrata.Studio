import { z, msgTipo } from "@/lib/zod";
import { isIsoDate, hojeLocal } from "@/lib/domain/format";
import type { MaterialPetreoCategoria } from "@/lib/insumo/schema";
import type { Cancelamento } from "@/lib/cancelamento/schema";

/** Estados do material em que a densidade muda (CHECK da migration 0265). */
export const ESTADOS_DENSIDADE = ["natural", "solto", "compactado", "graos"] as const;
export type EstadoDensidade = (typeof ESTADOS_DENSIDADE)[number];

export const CODIGO_RAP = "RECICLADO-RAP";

export const ESTADO_INFO: Record<EstadoDensidade, { label: string; descricao: string }> = {
  natural: { label: "Natural", descricao: "No lugar de origem. No fresado, é a camada antes da fresagem." },
  solto: { label: "Solto", descricao: "Escavado ou transportado no caminhão." },
  compactado: { label: "Compactado", descricao: "Na camada pronta." },
  graos: { label: "Grãos", descricao: "Densidade dos grãos, sem os vazios." },
};

/** O saldo de fresado usa a densidade solta (volume no caminhão) e a natural (volume cortado na pista). */
export const ESTADOS_DO_SALDO_RAP: readonly EstadoDensidade[] = ["solto", "natural"];

export const DENSIDADE_OBRA_SCHEMA = z.object({
  material_id: z.string().guid("Escolha o material"),
  estado: z.enum(ESTADOS_DENSIDADE, { error: "Escolha o estado do material" }),
  valor_t_m3: z
    .number({ error: msgTipo("Informe a densidade em t/m³") })
    .positive("A densidade deve ser maior que zero")
    .max(5, "Informe em t/m³, até 5. Exemplo: 1.500 kg/m³ = 1,5 t/m³"),
  data: z
    .string()
    .refine(isIsoDate, "Informe a data da medição")
    .refine((d) => d <= hojeLocal(), "A data da medição não pode ser no futuro"),
  metodo: z.string().trim().min(1, "Diga como foi medido").max(200, "O método aceita até 200 caracteres"),
  observacao: z.string().trim().max(500, "A observação aceita até 500 caracteres").optional(),
});
export type DensidadeObraValues = z.infer<typeof DENSIDADE_OBRA_SCHEMA>;

export interface DensidadeReferencia {
  estado: EstadoDensidade;
  valor: number;
  minimo: number | null;
  maximo: number | null;
  /** Nula: valor herdado do catálogo, sem fonte conferida. */
  fonte: string | null;
  fonte_url: string | null;
  observacao: string | null;
}

export interface DensidadeMedida extends Cancelamento {
  id: string;
  estado: EstadoDensidade;
  valor: number;
  data: string;
  metodo: string;
  observacao: string | null;
  criado_por: string | null;
}

export interface MaterialComDensidade {
  id: string;
  codigo: string;
  nome: string;
  categoria: MaterialPetreoCategoria;
  referencias: DensidadeReferencia[];
  /** Medições desta obra, a mais nova primeiro; inclui as canceladas. */
  medidas: DensidadeMedida[];
}

/** O valor que o sistema usa hoje: a última medição de campo em vigor ou, sem medição, a literatura. Nulo: sem valor. */
export function densidadeDeHoje(m: Pick<MaterialComDensidade, "referencias" | "medidas">, estado: EstadoDensidade): { valor: number; origem: "campo" | "literatura" } | null {
  const medida = m.medidas.find((d) => d.estado === estado && !d.cancelado_em);
  if (medida) return { valor: medida.valor, origem: "campo" };
  const ref = m.referencias.find((r) => r.estado === estado);
  return ref ? { valor: ref.valor, origem: "literatura" } : null;
}
