import { z } from "@/lib/zod";

/**
 * Versão vigente dos Termos e do Aviso de Privacidade (T-259, DECISÃO-89/94). Fonte única: as páginas
 * `/termos` e `/privacidade`, o aceite do convite, a tela `/aceite` e a gravação em `aceite_termos` leem daqui.
 * Mudou o texto de forma relevante? Suba a versão para REGISTRAR a mudança: ela aparece na linha de versão das
 * páginas `/termos` e `/privacidade` e é gravada em `aceite_termos.versao` no aceite. Subir a versão NÃO obriga
 * ninguém a aceitar de novo: a trava (`usuario_aceitou_politica_vigente`, SQL) compara só `aceite_termos.politica_versao`
 * com a última versão da política cadastrada pelo CLIENTE (0 = modelo padrão); não lê esta constante
 * (prova em `termos.test.ts` e `aceite.test.ts`). Novo aceite só nasce de nova versão de política do cliente.
 * Os dados do operador vêm da configuração da instalação e não sobem a versão sozinhos.
 * Formato N.N (CHECK `aceite_termos_versao_ck`, migration 0146; teste de paridade em `termos.test.ts`).
 */
export const TERMOS_VERSAO = "2.5";
/** Nome do produto como está nos textos legais vigentes. Troca junto com a versão do texto, com aprovação de quem responde por ele. */
export const NOME_PRODUTO_LEGAL = "Estrata.Studio";
/** Data (ISO) de início da vigência desta versão. */
export const TERMOS_VIGENTE_DESDE = "2026-12-17";
export const TERMOS_VIGENTE_DESDE_TEXTO = "17/12/2026";

/** Nota do operador da instalação (identidade em `lib/instalacao/config.ts`; Encarregado e canal do titular são do cliente). A política que vale é a de cada cliente: `rotaPoliticaCliente(slug)`. */
export const ROTA_PRIVACIDADE = "/privacidade";
export const ROTA_TERMOS = "/termos";
/** Âncora da seção para motoristas e fiscais na política (modelo padrão do cliente). */
export const ANCORA_MOTORISTA = "motorista";
/** Política do cliente na rota pública (T-269): `/privacidade/<slug>`; com âncora, a seção do motorista. */
export function rotaPoliticaCliente(slug: string, ancora?: string): string {
  return `/privacidade/${slug}${ancora ? `#${ancora}` : ""}`;
}
/** Logado: leva à política do cliente do usuário (redireciona; usado pelo aviso de GPS). */
export const ROTA_POLITICA_DO_MEU_CLIENTE = "/aceite/politica";

/** Aparelho que já viu o aviso de localização do fiscal (localStorage). */
export const AVISO_GPS_CHAVE = "pavicycle_aviso_gps_v1";

export const MSG_ACEITE_OBRIGATORIO =
  "Para continuar, aceite a Política de Privacidade do seu cliente e declare ter 18 anos ou mais.";

/** As duas caixas, obrigatórias (D5, D17; T-269: a política é a do cliente). Validada no servidor. */
export const AceiteSchema = z.object({
  politica: z.literal(true),
  maior18: z.literal(true),
});
export type AceiteInput = z.infer<typeof AceiteSchema>;
