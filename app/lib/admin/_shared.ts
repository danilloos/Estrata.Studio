import "server-only";

/**
 * Autorização compartilhada das actions administrativas — T-53 fatia 3.
 *
 * **Este arquivo NÃO leva `"use server"`, e isso é obrigatório, não estilo.**
 * Num módulo `"use server"` todo export precisa ser função async; aqui saem uma
 * interface, uma const e uma função síncrona. A diretiva quebraria o build —
 * e o `tsc` não pega, só o `next build`.
 *
 * T-88 (T-76) — o racional de segurança que vale para os três arquivos de
 * action que consomem daqui (`tenant/` · `obra/` · `usuario/`):
 *
 * TODA escrita passa por `service_role` (`createAdminClient`), e isso é
 * deliberado, não preguiça: o T-74 trocou o grant de `app_user` para
 * column-level `(nome, email)`, então `is_tenant_admin` e `tenant_id` são
 * inalcançáveis via PostgREST mesmo para quem é admin do tenant — não existe
 * policy que devolva esse privilégio, porque o bloqueio é de GRANT, não de
 * RLS. Promover alguém a admin só é possível bypassando o grant.
 *
 * A consequência é que a RLS deixa de ser a rede de segurança dessas
 * operações e a AUTORIZAÇÃO PASSA A SER RESPONSABILIDADE DAS ACTIONS. Por
 * isso toda action dos três arquivos:
 *
 *   1. resolve o contexto com o client NORMAL (sujeito a RLS) via `autorizar`
 *      (`lib/auth.ts`, AUD-C),
 *      nunca confiando em id vindo do formulário para decidir permissão;
 *   2. confirma que o alvo pertence ao tenant efetivo do autor antes de
 *      escrever — um admin do tenant A não toca em nada do tenant B mesmo
 *      forjando o id no corpo do POST (`obraNoTenant` / `alvoNoTenant`);
 *   3. só então usa o admin client, com o alvo já validado.
 *
 * O split da fatia 3 espalhou esse invariante por três arquivos. Ele continua
 * valendo integralmente em cada um — quem adicionar action nova em qualquer
 * um dos três deve seguir os 3 passos acima.
 */

export interface AdminActionState {
  ok: boolean;
  error?: string;
  /** Erros por campo, no formato que os forms do projeto já consomem. */
  fieldErrors?: Record<string, string>;
}

/**
 * Resultado de convidar/reenviar convite (T-214 D1). `ok` = conta e vínculo
 * criados; `emailEnviado: false` = o provedor não aceitou o e-mail, e o
 * `conviteLink` vem para o admin copiar e mandar por outro canal. Com envio
 * aceito, o link nem sai do servidor.
 */
export interface ConviteActionState extends AdminActionState {
  emailEnviado?: boolean;
  conviteLink?: string;
}

/** Falha de envio vira aviso + link para o admin copiar; sucesso não expõe o link. */
export function resultadoConvite(enviado: boolean, actionLink: string): ConviteActionState {
  return enviado ? { ok: true } : { ok: true, emailEnviado: false, conviteLink: actionLink };
}

/**
 * Resultado de gerar o link de nova senha (0181). Com `ok`, `link` é a credencial: só a tela que o gerou a mostra,
 * uma vez; nunca vai para log, auditoria, endereço ou texto de erro.
 */
export interface LinkSenhaActionState extends AdminActionState {
  link?: string;
}

export const NEGADO: AdminActionState = {
  ok: false,
  error: "Sem permissão para esta operação.",
};
