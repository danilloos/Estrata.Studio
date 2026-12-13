import "server-only";
import { esc, renderEmailShell } from "./email-shell";
import { sendSystemEmail } from "./resend";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { LIMITE_TIPO_LABEL, isLimiteTipo } from "@/lib/limite_aceite/schema";

/**
 * Templates de mensagem do sistema (2026-08-20/T-79). Cobertura do pedido
 * do usuário:
 *
 *   | Mensagem              | Origem                                        |
 *   |------------------------|------------------------------------------------|
 *   | usuário convidado      | custom — `notificarConvite` (aqui)             |
 *   | senha alterada         | custom — `notificarSenhaAlterada` (aqui)        |
 *   | perfil alterado        | custom — `notificarPerfilAlterado` (aqui)      |
 *   | nova obra atribuída    | custom — `notificarObraAtribuida` (aqui)       |
 *   | acesso cancelado       | custom — `notificarAcessoCancelado` (aqui)     |
 *
 * "usuário convidado" MUDOU de nativo pra custom em T-79: `admin.createUser`
 * + `admin.generateLink({type:'invite'})` geram o link sem enviar nada, e o
 * e-mail sai por aqui (desde a mig 0091 o convite grava `app_user` direto,
 * sem trigger — ver `lib/admin/usuario/convite.ts`).
 *
 * "senha alterada" era o e-mail nativo do Supabase Auth; desde a virada M6
 * sai de `lib/neon/auth-actions.ts` (troca no /perfil e recuperação por
 * link). Perfil/obra/acesso são chamados pelas server actions de
 * `lib/admin/actions.ts` no momento em que o evento de negócio acontece.
 */


/** `true` só se o e-mail do convite foi aceito pelo provedor (ver `sendSystemEmail`). */
export async function notificarConvite(input: {
  email: string;
  tenantNome: string;
  actionLink: string;
}): Promise<boolean> {
  return sendSystemEmail({
    to: input.email,
    subject: `Você foi convidado — ${input.tenantNome} no ${NOME_PRODUTO}`,
    html: renderEmailShell({
      titulo: "Você foi convidado",
      paragrafos: [
        `<strong>${esc(input.tenantNome)}</strong> convidou você para o ${NOME_PRODUTO}.`,
        `O ${NOME_PRODUTO} é a plataforma de controle tecnológico e rastreabilidade de obras de pavimentação. Reúne, por obra, as fichas de ensaio, os lotes de material, as aplicações em campo e as não conformidades, do laboratório ao trecho executado.`,
        "Para entrar, defina sua senha pelo botão abaixo. O link vale por 24 horas e só pode ser usado uma vez. Se você não esperava este convite, ignore este e-mail.",
      ],
      cta: { label: "Aceitar convite e definir senha", href: input.actionLink },
    }),
  });
}

export async function notificarPerfilAlterado(input: {
  email: string;
  nome: string;
  mudou: { campo: string; de: string; para: string }[];
}): Promise<void> {
  if (input.mudou.length === 0) return;
  const lista = input.mudou
    .map((m) => `<strong>${esc(m.campo)}</strong>: ${esc(m.de)} → ${esc(m.para)}`)
    .join("<br/>");
  await sendSystemEmail({
    to: input.email,
    subject: "Seu perfil foi alterado",
    html: renderEmailShell({
      titulo: "Perfil atualizado",
      paragrafos: [
        `Olá, ${esc(input.nome)}. Um administrador alterou os seguintes dados da sua conta:`,
        lista,
        "Se você não reconhece esta mudança, entre em contato com o administrador do seu cliente.",
      ],
    }),
  });
}

export async function notificarObraAtribuida(input: {
  email: string;
  nome: string;
  projetoNome: string;
  papel: string;
}): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: `Você foi vinculado a ${input.projetoNome}`,
    html: renderEmailShell({
      titulo: "Novo acesso concedido",
      paragrafos: [
        `Olá, ${esc(input.nome)}. Você foi vinculado ao projeto <strong>${esc(input.projetoNome)}</strong> como <strong>${esc(input.papel)}</strong>.`,
      ],
      cta: { label: `Acessar o ${NOME_PRODUTO}`, href: `${APP_URL}/login` },
    }),
  });
}

export async function notificarAcessoCancelado(input: {
  email: string;
  nome: string;
  restaurado: boolean;
}): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: input.restaurado ? "Seu acesso foi restaurado" : "Seu acesso foi bloqueado",
    html: renderEmailShell({
      titulo: input.restaurado ? "Acesso restaurado" : "Acesso bloqueado",
      paragrafos: [
        `Olá, ${esc(input.nome)}.`,
        input.restaurado
          ? `Seu acesso ao ${NOME_PRODUTO} foi restaurado por um administrador.`
          : `Seu acesso ao ${NOME_PRODUTO} foi bloqueado por um administrador. Se você acredita que isso é um engano, entre em contato com o responsável pelo seu cliente.`,
      ],
    }),
  });
}


// ----------------------------------------------------------------------------
// Rework de Tarefas (0043, sessão 2026-08-22 (8)) — @menção e atribuição
// ----------------------------------------------------------------------------

export async function notificarMencaoTarefa(input: {
  email: string;
  nomeMencionado: string;
  autorNome: string;
  tarefaTitulo: string;
  tarefaId: string;
  comentario: string;
}): Promise<void> {
  const trecho = input.comentario.length > 280 ? input.comentario.slice(0, 277) + "…" : input.comentario;
  await sendSystemEmail({
    to: input.email,
    subject: `Você foi mencionado em uma tarefa — ${input.tarefaTitulo}`,
    html: renderEmailShell({
      titulo: `Olá, ${input.nomeMencionado}`,
      paragrafos: [
        `<strong>${esc(input.autorNome)}</strong> mencionou você em um comentário na tarefa <strong>${esc(input.tarefaTitulo)}</strong>:`,
        `<blockquote style="margin:8px 0;padding:8px 12px;border-left:3px solid #001f1f;background:#f7f6f2;">${esc(trecho)}</blockquote>`,
      ],
      cta: { label: "Ver tarefa e responder", href: `${APP_URL}/minhas-tarefas?tarefa=${input.tarefaId}` },
    }),
  });
}

/**
 * NC aberta automaticamente (funil Control S3, 2026-08-24) — dispara para
 * cada gestor da obra quando uma ficha é reprovada. Pede as 3 coisas que a
 * NC ainda não tem ao nascer: datas de tratamento, responsáveis, plano de
 * ação (o próprio card da tarefa é onde isso é preenchido).
 */
export async function notificarNcAberta(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  descricao: string;
  tarefaId: string;
}): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: `${input.numero} — Não conformidade aberta`,
    html: renderEmailShell({
      titulo: `${input.numero} — ${input.titulo}`,
      paragrafos: [
        `Olá, ${esc(input.nome)}. Uma não conformidade foi aberta automaticamente e precisa da sua atenção como gestor da obra.`,
        esc(input.descricao),
        "Cadastre as datas de tratamento, os responsáveis e o plano de ação na tarefa.",
      ],
      cta: { label: "Abrir a NC", href: `${APP_URL}/minhas-tarefas?tarefa=${input.tarefaId}` },
    }),
  });
}

export async function notificarAtribuicaoTarefa(input: {
  email: string;
  nome: string;
  atribuidorNome: string;
  tarefaTitulo: string;
  tarefaId: string;
  papel: "responsavel" | "apoio";
}): Promise<void> {
  const papelTexto = input.papel === "responsavel" ? "responsável" : "apoio";
  await sendSystemEmail({
    to: input.email,
    subject: `Você foi designado como ${papelTexto} — ${input.tarefaTitulo}`,
    html: renderEmailShell({
      titulo: `Olá, ${input.nome}`,
      paragrafos: [
        `<strong>${esc(input.atribuidorNome)}</strong> designou você como <strong>${papelTexto}</strong> da tarefa <strong>${esc(input.tarefaTitulo)}</strong>.`,
      ],
      cta: { label: "Abrir tarefa", href: `${APP_URL}/minhas-tarefas?tarefa=${input.tarefaId}` },
    }),
  });
}

/**
 * Recuperação de senha (§Migracao-Neon §3). Era e-mail nativo do Supabase
 * Auth; com o Neon Auth o app emite o token e manda por aqui.
 */
export async function notificarRecuperacaoSenha(input: { email: string; link: string }): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: `Redefinição de senha — ${NOME_PRODUTO}`,
    html: renderEmailShell({
      titulo: "Redefinir senha",
      paragrafos: [
        `Recebemos um pedido para redefinir a senha da sua conta no ${NOME_PRODUTO}.`,
        "O link abaixo expira em 1 hora. Se não foi você, ignore este e-mail — a senha atual continua valendo.",
      ],
      cta: { label: "Definir nova senha", href: input.link },
    }),
  });
}

/**
 * Link para restaurar uma conta cancelada (SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §5). Vai para o endereço que a pessoa digitou em
 * `/restaurar-conta`; o link é credencial de uso único (1 h).
 */
export async function notificarRestauracaoConta(input: { email: string; link: string }): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: `Restaurar sua conta — ${NOME_PRODUTO}`,
    html: renderEmailShell({
      titulo: "Restaurar conta",
      paragrafos: [
        `Recebemos um pedido para restaurar a sua conta cancelada no ${NOME_PRODUTO}.`,
        "O link abaixo expira em 1 hora. Nele você define uma senha nova; os acessos aos projetos voltam quando o administrador do seu cliente concedê-los de novo. Se não foi você, ignore este e-mail.",
      ],
      cta: { label: "Restaurar conta", href: input.link },
    }),
  });
}

/**
 * Aviso de senha alterada — era o e-mail nativo do Supabase Auth
 * (`password_changed_notification`); desde a virada M6 sai por aqui.
 * Disparado pela troca no /perfil e pela recuperação por link (não pelo
 * convite: definir a primeira senha não é "alterar").
 */
export async function notificarSenhaAlterada(input: { email: string }): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: `Sua senha foi alterada — ${NOME_PRODUTO}`,
    html: renderEmailShell({
      titulo: "Senha alterada",
      paragrafos: [
        `A senha da sua conta no ${NOME_PRODUTO} acabou de ser alterada.`,
        "Se foi você, nada a fazer. Se não foi, redefina a senha agora pelo link abaixo e avise o administrador do seu cliente.",
      ],
      cta: { label: "Redefinir senha", href: `${APP_URL}/recuperar-senha` },
    }),
  });
}

/** Fim do recálculo das fichas abertas (T-227 S2.5, C35): vai para quem pediu. */
export async function notificarRecalculoConcluido(input: {
  para: string;
  escopo: string;
  tipo: string;
  recalculadas: number;
  falhas: number;
  status: "concluido" | "falhou";
  erro?: string;
}): Promise<void> {
  const tipo = isLimiteTipo(input.tipo) ? LIMITE_TIPO_LABEL[input.tipo] : input.tipo;
  const ok = input.status === "concluido";
  await sendSystemEmail({
    to: input.para,
    subject: ok ? "Recálculo das fichas abertas concluído" : "Recálculo das fichas abertas falhou",
    html: renderEmailShell({
      titulo: ok ? "Recálculo concluído" : "Recálculo falhou",
      paragrafos: [
        `Escopo: <strong>${esc(input.escopo)}</strong>. Limite: <strong>${esc(tipo)}</strong>.`,
        ok
          ? `${input.recalculadas} ${input.recalculadas === 1 ? "ficha recalculada" : "fichas recalculadas"}, ${input.falhas} com falha.`
          : `O recálculo parou antes do fim${input.erro ? `: ${esc(input.erro)}` : ""}. Peça de novo na tela de calibração.`,
      ],
      cta: { label: "Abrir a calibração", href: `${APP_URL}/admin/plano-controle` },
    }),
  });
}
