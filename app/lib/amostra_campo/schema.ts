/** Amostra colhida, envio e recebimento (migration 0254): esquemas dos formulários. A data e a hora vêm no horário de Brasília. */
import { z } from "@/lib/zod";
import { hojeLocal, isIsoDate } from "@/lib/domain/format";
import {
  AMOSTRAS_POR_ENVIO,
  CHEGADAS,
  CURTO_MAX,
  DECISOES_AMOSTRA,
  ENSAIOS_DO_MATERIAL,
  LONGO_MAX,
  MASSA_MAX_KG,
  MATERIAIS_AMOSTRA,
  ORIGENS_DO_MATERIAL,
} from "@/lib/domain/amostra/amostra";
import { erroInstante, instanteDeBrasilia } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";

const id = (msg: string) => z.string(msg).trim().guid(msg);
const curto = (vazio: string) => z.string(vazio).trim().min(1, vazio).max(CURTO_MAX, `Use até ${CURTO_MAX} caracteres.`);
const motivo = (vazio: string) => z.string(vazio).trim().min(1, vazio).max(LONGO_MAX, `O motivo pode ter até ${LONGO_MAX} caracteres.`);
const observacao = z.string().trim().max(LONGO_MAX, `A observação pode ter até ${LONGO_MAX} caracteres.`);

const MSG_MASSA = "Informe a quantidade em kg, maior que zero e até 1.000.";
const MSG_HORA = "Informe a data e a hora da coleta.";
const MSG_ORIGEM = "Escolha onde a amostra foi colhida.";
const MSG_ENSAIOS = "Escolha ao menos um ensaio.";

export const AMOSTRA_SCHEMA = z
  .object({
    material: z.enum(MATERIAIS_AMOSTRA, "Escolha o material."),
    origem: z.string(MSG_ORIGEM),
    local: curto("Informe o caminhão, o km ou a pilha."),
    massa: z.string(MSG_MASSA).transform((s, ctx) => {
      const n = parseNumeroPtBr(s);
      if (n === null || Number.isNaN(n) || n <= 0 || n > MASSA_MAX_KG) {
        ctx.addIssue({ code: "custom", message: MSG_MASSA });
        return z.NEVER;
      }
      return n;
    }),
    colhidaEm: z.string(MSG_HORA).transform((s, ctx) => {
      const instante = instanteDeBrasilia(s.trim());
      const erro = instante ? erroInstante(instante) : MSG_HORA;
      if (!instante || erro) {
        ctx.addIssue({ code: "custom", message: erro ?? MSG_HORA });
        return z.NEVER;
      }
      return instante;
    }),
    /** Vazio só no registro feito pelo laboratório: o banco usa o laboratório dele e recusa os outros. */
    laboratorioId: z.string().trim().transform((s) => s || null).pipe(id("Escolha o laboratório de destino.").nullable()),
    ensaios: z.array(z.string(), MSG_ENSAIOS).min(1, MSG_ENSAIOS),
  })
  .superRefine((v, ctx) => {
    if (!(ORIGENS_DO_MATERIAL[v.material] as readonly string[]).includes(v.origem)) ctx.addIssue({ code: "custom", message: MSG_ORIGEM, path: ["origem"] });
    if (v.ensaios.some((fe) => !ENSAIOS_DO_MATERIAL[v.material].includes(fe)))
      ctx.addIssue({ code: "custom", message: "Escolha só ensaios do material da amostra.", path: ["ensaios"] });
  });
export type AmostraEntrada = z.input<typeof AMOSTRA_SCHEMA>;
export type AmostraValores = z.output<typeof AMOSTRA_SCHEMA>;

const MSG_AMOSTRAS = "Marque ao menos uma amostra.";
export const ENVIO_AMOSTRA_SCHEMA = z.object({
  laboratorioId: id("Escolha o laboratório de destino."),
  data: z
    .string()
    .refine(isIsoDate, "Informe a data do envio.")
    .refine((d) => d <= hojeLocal(), "A data do envio não pode ser futura."),
  transportadoPor: curto("Informe quem leva as amostras."),
  observacao,
  amostras: z.array(id(MSG_AMOSTRAS)).min(1, MSG_AMOSTRAS).max(AMOSTRAS_POR_ENVIO, `Envie até ${AMOSTRAS_POR_ENVIO} amostras por vez.`),
});
export type EnvioAmostraValores = z.infer<typeof ENVIO_AMOSTRA_SCHEMA>;

/** A foto vem à parte. Só o banco sabe se é correção, que exige motivo. */
export const CHEGADA_SCHEMA = z.object({
  amostraId: id("Amostra não identificada."),
  chegada: z.enum(CHEGADAS, "Escolha como a amostra chegou."),
  outra: z.string().trim().max(CURTO_MAX, `Use até ${CURTO_MAX} caracteres.`),
  porQr: z.boolean(),
  observacao,
  motivo: z.string().trim().max(LONGO_MAX, `O motivo pode ter até ${LONGO_MAX} caracteres.`),
});
export type ChegadaValores = z.infer<typeof CHEGADA_SCHEMA>;

export const DECISAO_AMOSTRA_SCHEMA = z.object({
  amostraId: id("Amostra não identificada."),
  recebimentoId: id("Registro não identificado."),
  decisao: z.enum(DECISOES_AMOSTRA, "Escolha ensaiar assim mesmo ou pedir nova amostra."),
  motivo: motivo("Escreva o motivo da decisão."),
});

export const CANCELAMENTO_AMOSTRA_SCHEMA = z.object({ id: id("Registro não identificado."), motivo: motivo("Escreva o motivo do cancelamento.") });
