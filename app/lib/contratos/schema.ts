import { optionalString } from "@/lib/form/optional-string";
import { z } from "@/lib/zod";

/**
 * Contrato, serviço e preço (migration 0270). As unidades valem no CHECK `contrato_servico_unidade_check` e na função
 * `contrato_importar_servicos`; o teste `paridade_sql.test.ts` lê a migration e confere esta lista.
 */

export const UNIDADES_SERVICO = ["m", "m2", "m3", "t", "tkm", "vb"] as const;
export type UnidadeServico = (typeof UNIDADES_SERVICO)[number];

export const ROTULO_UNIDADE: Record<UnidadeServico, string> = {
  m: "m",
  m2: "m²",
  m3: "m³",
  t: "t",
  tkm: "t·km",
  vb: "verba",
};

export const TIPOS_EMPRESA = ["empreiteira", "usina"] as const;
export type TipoEmpresa = (typeof TIPOS_EMPRESA)[number];
export interface Empresa {
  id: string;
  tipo: TipoEmpresa;
  nome: string;
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const MSG_DATA = "Informe a data.";
const data = z.string().trim().regex(DATA_ISO, MSG_DATA);

export const QUANTIDADE_MAX = 99_999_999_999.999; // numeric(14,3)
export const PRECO_MAX = 999_999_999_999.9999; // numeric(14,4)

/** Valor "tipo:uuid" do seletor de empresa. Vazio ou malformado → `null`. */
export function lerEmpresa(valor: string | null | undefined): { tipo: TipoEmpresa; id: string } | null {
  const m = /^(empreiteira|usina):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec((valor ?? "").trim());
  return m ? { tipo: m[1] as TipoEmpresa, id: m[2].toLowerCase() } : null;
}

export const CONTRATO_SCHEMA = z
  .object({
    numero: z.string().trim().min(1, "Informe o número do contrato.").max(60, "Use até 60 caracteres."),
    objeto: optionalString(500, "Use até 500 caracteres."),
    empresa: z.string().refine((v) => lerEmpresa(v) !== null, "Escolha a empresa."),
    vig_ini: data,
    vig_fim: data,
    data_base: data.or(z.literal("")).transform((v) => (v === "" ? undefined : v)).optional(),
  })
  .refine((d) => d.vig_fim >= d.vig_ini, { path: ["vig_fim"], message: "A vigência não pode terminar antes de começar." });

export const SERVICO_SCHEMA = z.object({
  codigo: z.string().trim().min(1, "Informe o código.").max(60, "Use até 60 caracteres."),
  descricao: z.string().trim().min(1, "Informe a descrição.").max(500, "Use até 500 caracteres."),
  unidade: z.enum(UNIDADES_SERVICO, "Escolha a unidade."),
  quantidade: z
    .number("Informe a quantidade.")
    .gt(0, "A quantidade precisa ser maior que zero.")
    .max(QUANTIDADE_MAX, "Quantidade grande demais."),
  aditivo: optionalString(60, "Use até 60 caracteres."),
  data_base: data,
  preco: z.number("Informe o preço.").gt(0, "O preço precisa ser maior que zero.").max(PRECO_MAX, "Preço grande demais."),
});

export const PRECO_SCHEMA = z.object({
  servicoId: z.string().trim().guid("Escolha o serviço."),
  data_base: data,
  preco: SERVICO_SCHEMA.shape.preco,
});

export const ENCERRAR_SCHEMA = z.object({
  motivo: z.string().trim().min(1, "Informe o motivo do encerramento.").max(500, "Use até 500 caracteres."),
});

export const DATA_BASE_SCHEMA = data;

export const ID_SCHEMA = z.string().trim().guid();

export type DadosContrato = {
  numero: string;
  objeto: string | null;
  empreiteira_id: string | null;
  usina_id: string | null;
  vig_ini: string;
  vig_fim: string;
  data_base: string | null;
};

export type DadosServico = {
  codigo: string;
  descricao: string;
  unidade: UnidadeServico;
  quantidade: number;
  aditivo: string | null;
  data_base: string;
  preco: number;
};

export type LinhaImportacao = Omit<DadosServico, "data_base">;

export interface ProblemaPlanilha {
  linha: number;
  mensagem: string;
}
