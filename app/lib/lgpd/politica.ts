import { z } from "zod";

/**
 * Política de privacidade por cliente (T-269, DECISÃO-102). O cliente é o controlador; a VDC é operadora.
 * Fonte única dos tipos, limites e do schema do formulário. Os limites espelham os CHECK da migration 0148
 * (teste de paridade em `__tests__/politica.test.ts`).
 */

export const POLITICA_TIPOS = ["link", "texto"] as const;
export type PoliticaTipo = (typeof POLITICA_TIPOS)[number];

/** Versão do modelo padrão, usada quando o cliente ainda não cadastrou política. Vive só no código. */
export const POLITICA_VERSAO_MODELO = 0;

export const POLITICA_URL_MAX = 2000;
export const POLITICA_TEXTO_MIN = 20;
export const POLITICA_TEXTO_MAX = 50000;
export const POLITICA_EMAIL_MAX = 254;
export const POLITICA_NOME_MIN = 2;
export const POLITICA_NOME_MAX = 120;

export const POLITICA_MSG = {
  url: "Informe um endereço que comece com https://.",
  texto: `O texto precisa ter entre ${POLITICA_TEXTO_MIN} e ${POLITICA_TEXTO_MAX} caracteres.`,
  email: "Informe um e-mail válido.",
  nome: `O nome precisa ter entre ${POLITICA_NOME_MIN} e ${POLITICA_NOME_MAX} caracteres.`,
} as const;

const ehHttps = (v: string) => {
  if (/\s/.test(v)) return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
};

const canal = z
  .string()
  .trim()
  .max(POLITICA_EMAIL_MAX, POLITICA_MSG.email)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, POLITICA_MSG.email);
const encarregado = z.string().trim().min(POLITICA_NOME_MIN, POLITICA_MSG.nome).max(POLITICA_NOME_MAX, POLITICA_MSG.nome);

/** Formulário do admin do cliente: link OU texto, mais canal e Encarregado. */
export const PoliticaSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("link"),
    url: z.string().trim().max(POLITICA_URL_MAX, POLITICA_MSG.url).refine(ehHttps, POLITICA_MSG.url),
    canal_email: canal,
    encarregado_nome: encarregado,
  }),
  z.object({
    tipo: z.literal("texto"),
    texto: z.string().trim().min(POLITICA_TEXTO_MIN, POLITICA_MSG.texto).max(POLITICA_TEXTO_MAX, POLITICA_MSG.texto),
    canal_email: canal,
    encarregado_nome: encarregado,
  }),
]);
export type PoliticaInput = z.infer<typeof PoliticaSchema>;

/** Uma versão gravada (linha de `tenant_politica_privacidade`). */
export interface PoliticaVersao {
  versao: number;
  tipo: PoliticaTipo;
  url: string | null;
  texto: string | null;
  canal_email: string;
  encarregado_nome: string;
  criado_em: string;
}

/** Política pública do cliente: o nome vem do cadastro do cliente; `politica` nula = modelo padrão. */
export interface PoliticaPublica {
  cliente: string;
  slug: string;
  politica: PoliticaVersao | null;
}

/** Texto do rótulo da versão (cabeçalho da página e tela do admin). */
export function rotuloVersao(p: PoliticaVersao | null): string {
  return p ? `Versão ${p.versao}` : "Modelo padrão v1";
}
