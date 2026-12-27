import { z } from "@/lib/zod";
import {
  FE_CODES_CONCRETO,
  IDADE_MAX_DIAS,
  MAX_CILINDROS_POR_MOLDAGEM,
  MOTIVO_MAX,
  NOTA_MAX,
  OBSERVACAO_MAX,
  PECA_MAX,
  POSICOES_FICHA,
} from "@/lib/domain/concreto/moldagem";

/** Data real no formato do campo de data (AAAA-MM-DD): "2026-02-30" não passa. */
function dataReal(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

/** Campo opcional de texto: vazio vira `null`, com teto de tamanho. */
const textoOpcional = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .nullish()
    .transform((v) => (v ? v : null));

const MSG_IDADES = `Informe de 1 a ${MAX_CILINDROS_POR_MOLDAGEM} idades, em dias inteiros.`;

const idade = z
  .string({ error: MSG_IDADES })
  .trim()
  .regex(/^\d+$/, MSG_IDADES)
  .transform(Number)
  .pipe(z.number().int().min(1, MSG_IDADES).max(IDADE_MAX_DIAS, MSG_IDADES));

/**
 * Cadastro da moldagem: o formulário manda texto. A idade de cada cilindro é digitada (nenhuma vem de norma).
 * `obra` e `concessão` não vêm do formulário: a action usa a obra ativa.
 */
export const MOLDAGEM_SCHEMA = z.object({
  peca: z
    .string({ error: "Informe a peça concretada." })
    .trim()
    .min(1, "Informe a peça concretada.")
    .max(PECA_MAX, `A peça concretada pode ter até ${PECA_MAX} caracteres.`),
  dataMoldagem: z
    .string({ error: "Informe a data da moldagem." })
    .trim()
    .refine(dataReal, "Informe uma data válida."),
  horaMoldagem: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Informe a hora no formato HH:MM."),
  fckMpa: z
    .string({ error: "Informe o fck em MPa." })
    .trim()
    .transform((v) => Number(v.replace(",", ".")))
    .pipe(z.number({ error: "Informe o fck em MPa." }).positive("O fck precisa ser maior que zero.")),
  notaFiscal: textoOpcional(NOTA_MAX, `A nota fiscal ou o caminhão pode ter até ${NOTA_MAX} caracteres.`),
  observacao: textoOpcional(OBSERVACAO_MAX, `A observação pode ter até ${OBSERVACAO_MAX} caracteres.`),
  idades: z
    .array(idade, { error: MSG_IDADES })
    .min(1, MSG_IDADES)
    .max(MAX_CILINDROS_POR_MOLDAGEM, MSG_IDADES),
});
export type MoldagemEntrada = z.output<typeof MOLDAGEM_SCHEMA>;

const motivo = (msg: string) =>
  z.string({ error: msg }).trim().min(1, msg).max(MOTIVO_MAX, `O motivo pode ter até ${MOTIVO_MAX} caracteres.`);

/**
 * Correção do cadastro (0235): os mesmos campos do cadastro, a idade de CADA cilindro pelo número dele e o motivo.
 * A moldagem vem do endereço da página, nunca do formulário de outra obra: a action confere a permissão por ela.
 */
export const CORRECAO_SCHEMA = MOLDAGEM_SCHEMA.omit({ idades: true }).extend({
  moldagemId: z.string().guid("Moldagem não identificada."),
  motivo: motivo("Informe o motivo da correção."),
  idades: z
    .record(z.string().regex(/^\d+$/, MSG_IDADES), idade, { error: MSG_IDADES })
    .refine((o) => Object.keys(o).length >= 1 && Object.keys(o).length <= MAX_CILINDROS_POR_MOLDAGEM, MSG_IDADES),
});

export const CANCELAMENTO_SCHEMA = z.object({
  moldagemId: z.string().guid("Moldagem não identificada."),
  motivo: motivo("Informe o motivo do cancelamento."),
});

/** Ligar um cilindro a uma posição da ficha de rompimento. */
export const LIGACAO_SCHEMA = z.object({
  cilindroId: z.string().guid("Cilindro não identificado."),
  fichaId: z.string().guid("Ficha não identificada."),
  posicao: z.enum(POSICOES_FICHA, { error: "Escolha cp1 ou cp2." }),
});

/** Abrir ficha nova a partir do cilindro: só as duas fichas de rompimento. */
export const ABRIR_FICHA_SCHEMA = z.object({
  cilindroId: z.string().guid("Cilindro não identificado."),
  feCode: z.enum(FE_CODES_CONCRETO, { error: "Escolha a ficha de rompimento." }),
});

export const SOLTAR_SCHEMA = z.object({
  cilindroId: z.string().guid("Cilindro não identificado."),
});
