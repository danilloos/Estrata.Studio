import "server-only";
import { assuntoEmail, neg, renderEmailShell } from "./email-shell";
import { sendSystemEmail } from "./enviar";
import { marcaDoDestinatario } from "./marca";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { formatCnpj, formatDate } from "@/lib/domain/format";
import { LIMITE_TIPO_LABEL, isLimiteTipo } from "@/lib/limite_aceite/schema";
import { CONVITE_TTL_HORAS, RECUPERACAO_TTL_HORAS } from "@/lib/neon/usuarios";

/**
 * Mensagens do sistema. Todas saem por `renderEmailShell` (logo do cliente de quem recebe, design system, texto puro). O serviço de
 * login não envia e-mail nenhum: tudo sai daqui.
 *
 *   | Mensagem                | Função                       | Quem dispara                                   |
 *   |-------------------------|------------------------------|------------------------------------------------|
 *   | convite (boas-vindas)   | `notificarConvite`           | `lib/admin/usuario/actions.ts`                 |
 *   | recuperação de senha    | `notificarRecuperacaoSenha`  | `lib/neon/auth-actions.ts`                     |
 *   | senha alterada          | `notificarSenhaAlterada`     | `lib/neon/auth-actions.ts` (/perfil e link)    |
 *   | link de senha gerado    | `notificarLinkSenhaGerado`   | `lib/admin/usuario/actions.ts`                 |
 *   | restaurar conta         | `notificarRestauracaoConta`  | `lib/conta/actions.ts`                         |
 *   | perfil alterado         | `notificarPerfilAlterado`    | `lib/admin/usuario/actions.ts`                 |
 *   | novo acesso a projeto   | `notificarObraAtribuida`     | `lib/admin/usuario/actions.ts`                 |
 *   | acesso bloqueado/volta  | `notificarAcessoCancelado`   | `lib/admin/usuario/actions.ts`                 |
 *   | menção em tarefa        | `notificarMencaoTarefa`      | `lib/tarefa/comentario/queries.ts`             |
 *   | tarefa atribuída        | `notificarAtribuicaoTarefa`  | `lib/tarefa/queries.ts`                        |
 *   | NC aberta               | `notificarNcAberta`          | `lib/tarefa/nc/queries.ts`                     |
 *   | pedido de cancelamento  | `notificarPedidoCancelamentoNc` | `lib/tarefa/nc/queries.ts`                  |
 *   | decisão do cancelamento | `notificarDecisaoCancelamentoNc`| `lib/tarefa/nc/queries.ts`                  |
 *   | contestação da NC       | `notificarContestacaoNc`     | `lib/tarefa/nc/queries.ts`                     |
 *   | resposta da contestação | `notificarRespostaContestacaoNc`| `lib/tarefa/nc/queries.ts`                  |
 *   | responsável da NC       | `notificarResponsavelNc`     | `lib/tarefa/nc/queries.ts`                     |
 *   | prazo da NC vencido     | `notificarPrazoNc`           | `lib/tarefa/nc/aviso_prazo.ts` (rotina)        |
 *   | resumo semanal de NC    | `notificarResumoSemanalNc`   | `lib/tarefa/nc/resumo_semanal.ts` (rotina)     |
 *   | nome/CNPJ da empresa    | `notificarCadastroEmpresaAlterado` | `lib/admin/tenant/gravar.ts`           |
 *   | fim do recálculo        | `notificarRecalculoConcluido`| `lib/ficha/recalculo_job.ts`                   |
 *   | pendência de conferência| (em `lib/carga/avisos.ts`)   | saída de carga offline                         |
 *
 * Regras de texto: instrução em até 20 palavras, uma ideia por frase, condição primeiro ("Se você não pediu..."),
 * a mesma palavra para a mesma coisa (senha, link, conta, cliente, obra), sem exclamação. Valor do usuário entra
 * em `**negrito**` só por `neg()`; o resto o `renderEmailShell` escapa. Prazo de link vem das constantes do código.
 */

const horas = (n: number) => `${n} ${n === 1 ? "hora" : "horas"}`;
const VALE_UMA_VEZ = (n: number) => `O link vale por ${horas(n)} e só funciona uma vez.`;
const FALE_COM_ADMIN = "fale com o administrador do seu cliente";
/** Endereço do painel da NC no quadro /nc (a tela de tarefas não mostra o tratamento da NC). */
const linkNc = (tarefaId: string) => `${APP_URL}/nc?nc=${encodeURIComponent(tarefaId)}`;

/** `true` só se o e-mail do convite foi aceito pelo provedor (ver `sendSystemEmail`). */
export async function notificarConvite(input: {
  email: string;
  tenantNome: string;
  actionLink: string;
  nome?: string;
  /** Projeto e papel do primeiro acesso; só quando quem convida os tem à mão. */
  projetoNome?: string;
  papel?: string;
}): Promise<boolean> {
  const acesso =
    input.projetoNome && input.papel
      ? [`Você terá acesso ao projeto ${neg(input.projetoNome)} como ${neg(input.papel)}.`]
      : [];
  return sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`Convite para o ${NOME_PRODUTO} — ${input.tenantNome}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.tenantNome} convidou você. Defina sua senha em até ${horas(CONVITE_TTL_HORAS)}.`,
      titulo: "Você recebeu um convite",
      nome: input.nome,
      paragrafos: [
        `${neg(input.tenantNome)} convidou você para usar o ${NOME_PRODUTO}.`,
        ...acesso,
        `O ${NOME_PRODUTO} reúne o controle tecnológico das obras: ensaios, lotes de material, aplicações em campo e não conformidades.`,
        "No primeiro acesso, você define sua senha, aceita a Política de Privacidade do seu cliente e declara ter 18 anos ou mais.",
      ],
      cta: { label: "Definir senha", href: input.actionLink },
      depois: [VALE_UMA_VEZ(CONVITE_TTL_HORAS), "Se você não esperava este convite, ignore este e-mail."],
      cliente: input.tenantNome,
      motivo: "Você recebeu este e-mail porque um administrador criou um convite para este endereço.",
    }),
  });
}

export async function notificarPerfilAlterado(input: {
  email: string;
  nome: string;
  mudou: { campo: string; de: string; para: string }[];
}): Promise<void> {
  if (input.mudou.length === 0) return;
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`Seu perfil foi alterado — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: "Um administrador alterou dados da sua conta.",
      titulo: "Os dados da sua conta mudaram",
      nome: input.nome,
      paragrafos: ["Um administrador alterou estes dados da sua conta:"],
      dados: input.mudou.map((m) => ({ rotulo: m.campo, valor: `${m.de} → ${m.para}` })),
      depois: [`Se você não reconhece esta mudança, ${FALE_COM_ADMIN}.`],
      motivo: "Você recebeu este aviso porque os dados da sua conta mudaram.",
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
    subject: assuntoEmail(`Você recebeu acesso ao projeto ${input.projetoNome}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `Novo acesso: ${input.projetoNome}, como ${input.papel}.`,
      titulo: "Novo acesso concedido",
      nome: input.nome,
      paragrafos: [
        `Um administrador deu a você acesso ao projeto ${neg(input.projetoNome)} como ${neg(input.papel)}.`,
      ],
      cta: { label: "Entrar", href: `${APP_URL}/login` },
      depois: [`Se você não esperava este acesso, ${FALE_COM_ADMIN}.`],
      motivo: "Você recebeu este aviso porque um administrador mudou os seus acessos.",
    }),
  });
}

export async function notificarAcessoCancelado(input: {
  email: string;
  nome: string;
  restaurado: boolean;
}): Promise<void> {
  const r = input.restaurado;
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(r ? `Seu acesso foi restaurado — ${NOME_PRODUTO}` : `Seu acesso foi bloqueado — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: r ? "Um administrador restaurou o seu acesso." : "Um administrador bloqueou o seu acesso.",
      titulo: r ? "Seu acesso foi restaurado" : "Seu acesso foi bloqueado",
      nome: input.nome,
      status: r ? { tom: "ok", texto: "Acesso restaurado" } : { tom: "bloqueado", texto: "Acesso bloqueado" },
      paragrafos: [
        r
          ? `Um administrador restaurou o seu acesso ao ${NOME_PRODUTO}. Você já pode entrar.`
          : `Um administrador bloqueou o seu acesso ao ${NOME_PRODUTO}. Você não consegue entrar até o acesso voltar.`,
      ],
      cta: r ? { label: "Entrar", href: `${APP_URL}/login` } : undefined,
      depois: r ? [] : [`Se você acha que foi um engano, ${FALE_COM_ADMIN}.`],
      motivo: "Você recebeu este aviso porque um administrador mudou o acesso da sua conta.",
    }),
  });
}

/** DECISÃO-417: avisa o administrador da plataforma quando o próprio cliente troca o nome ou o CNPJ da empresa. */
export async function notificarCadastroEmpresaAlterado(input: {
  email: string;
  nome: string;
  tenantId: string;
  antes: { nome: string; cnpj: string | null };
  depois: { nome: string; cnpj: string | null };
}): Promise<void> {
  const cnpj = (v: string | null) => (v ? formatCnpj(v) : "não informado");
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.antes.nome}: cadastro da empresa alterado`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: "Um cliente mudou os dados que identificam a empresa.",
      titulo: "Cadastro da empresa alterado",
      nome: input.nome,
      status: { tom: "atencao", texto: "Confira a mudança" },
      paragrafos: [
        `O administrador do cliente ${neg(input.antes.nome)} mudou os dados que identificam a empresa.`,
        "A mudança já vale nas telas e nos relatórios.",
      ],
      dados: [
        { rotulo: "Nome antes", valor: input.antes.nome },
        { rotulo: "Nome agora", valor: input.depois.nome },
        { rotulo: "CNPJ antes", valor: cnpj(input.antes.cnpj) },
        { rotulo: "CNPJ agora", valor: cnpj(input.depois.cnpj) },
      ],
      cta: { label: "Abrir cadastro", href: `${APP_URL}/admin/clientes/${encodeURIComponent(input.tenantId)}` },
      motivo: "Você recebeu este aviso porque administra a plataforma.",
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
    subject: assuntoEmail(`Você foi mencionado em uma tarefa — ${input.tarefaTitulo}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.autorNome} mencionou você na tarefa ${input.tarefaTitulo}.`,
      titulo: "Você foi mencionado em uma tarefa",
      nome: input.nomeMencionado,
      paragrafos: [`${neg(input.autorNome)} mencionou você na tarefa ${neg(input.tarefaTitulo)}:`],
      citacao: trecho,
      cta: { label: "Abrir tarefa", href: `${APP_URL}/minhas-tarefas?tarefa=${input.tarefaId}` },
      depois: ["Responda direto na tarefa."],
      motivo: "Você recebeu este aviso porque foi mencionado em um comentário.",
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
  /** NC da mesma ficha que terminou antes desta. Sem ela, o texto não muda. */
  anterior?: { numero: string; situacao: "encerrada" | "cancelada" };
}): Promise<void> {
  const descricao = input.descricao.trim();
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — Não conformidade aberta`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.titulo}. Cadastre o tratamento na tarefa.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: "bloqueado", texto: "Não conformidade aberta" },
      paragrafos: [
        "Uma não conformidade foi aberta automaticamente e precisa da sua atenção como gestor da obra.",
        ...(input.anterior
          ? [
              `Esta não conformidade vem depois da ${input.anterior.numero}, que foi ${input.anterior.situacao}. A ficha foi reprovada de novo.`,
            ]
          : []),
        ...(descricao ? [descricao] : []),
        "Cadastre as datas de tratamento, os responsáveis e o plano de ação na tarefa.",
      ],
      dados: [{ rotulo: "Número", valor: input.numero }],
      cta: { label: "Abrir não conformidade", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque acompanha as não conformidades desta obra como gestor ou administrador.",
    }),
  });
}

/** 0230: avisa quem pode conferir que há pedido de cancelamento esperando. Falha de envio nunca trava o pedido (quem chama só registra). */
export async function notificarPedidoCancelamentoNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  categoria: string;
  solicitante: string;
  tarefaId: string;
}): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — Pedido de cancelamento para conferir`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.solicitante} pediu o cancelamento. Outra pessoa precisa conferir.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: "atencao", texto: "Cancelamento em conferência" },
      paragrafos: [
        `${neg(input.solicitante)} pediu o cancelamento desta não conformidade. Categoria: ${neg(input.categoria)}.`,
        "A não conformidade só é cancelada se outra pessoa confirmar. Confira o motivo e a evidência na tarefa.",
        "O prazo da não conformidade continua correndo enquanto o pedido espera.",
      ],
      dados: [{ rotulo: "Número", valor: input.numero }],
      cta: { label: "Conferir pedido", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque pode conferir cancelamentos de não conformidade desta obra como gestor ou administrador.",
    }),
  });
}

/** 0230: avisa quem pediu o cancelamento que outra pessoa confirmou ou recusou. */
export async function notificarDecisaoCancelamentoNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  aceito: boolean;
  decisor: string;
  nota?: string;
  tarefaId: string;
}): Promise<void> {
  const nota = input.nota?.trim();
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — Pedido de cancelamento ${input.aceito ? "confirmado" : "recusado"}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.decisor} ${input.aceito ? "confirmou" : "recusou"} o seu pedido de cancelamento.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: input.aceito ? { tom: "ok", texto: "Cancelada" } : { tom: "atencao", texto: "Pedido recusado" },
      paragrafos: [
        input.aceito
          ? `${neg(input.decisor)} confirmou o seu pedido. A não conformidade foi cancelada.`
          : `${neg(input.decisor)} recusou o seu pedido. A não conformidade continua aberta e o prazo não parou.`,
        ...(nota ? [nota] : []),
      ],
      dados: [{ rotulo: "Número", valor: input.numero }],
      cta: { label: "Abrir não conformidade", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque pediu o cancelamento desta não conformidade.",
    }),
  });
}

/** 0242: avisa quem pode responder que há contestação ou pedido de reabertura. Falha de envio nunca trava o pedido. */
export async function notificarContestacaoNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  autor: string;
  reabertura: boolean;
  texto: string;
  /** Último dia para responder (AAAA-MM-DD). */
  prazo: string;
  tarefaId: string;
}): Promise<void> {
  const oque = input.reabertura ? "Pedido de reabertura" : "Contestação";
  const fez = input.reabertura ? "pediu a reabertura" : "contestou";
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — ${oque} para responder`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.autor} ${fez}. Responda até ${formatDate(input.prazo)}.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: "atencao", texto: `${oque} sem resposta` },
      paragrafos: [
        `${neg(input.autor)} ${input.reabertura ? "pediu a reabertura desta não conformidade." : "contestou esta não conformidade."}`,
        input.texto,
        input.reabertura
          ? "Se você aceitar, o sistema abre uma não conformidade nova, ligada a esta."
          : "A não conformidade continua na mesma etapa e com o mesmo prazo.",
      ],
      dados: [
        { rotulo: "Número", valor: input.numero },
        { rotulo: "Responder até", valor: formatDate(input.prazo) ?? input.prazo },
      ],
      cta: { label: "Responder", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque pode responder contestações desta obra como gestor ou administrador.",
    }),
  });
}

/** 0242: leva a resposta a quem contestou ou pediu a reabertura. */
export async function notificarRespostaContestacaoNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  reabertura: boolean;
  aceita: boolean;
  quem: string;
  resposta: string;
  ncNova: { id: string; numero: string } | null;
  tarefaId: string;
}): Promise<void> {
  const oque = input.reabertura ? "pedido de reabertura" : "contestação";
  const situacao = input.reabertura ? (input.aceita ? "aceito" : "recusado") : input.aceita ? "aceita" : "recusada";
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — ${input.reabertura ? "Pedido de reabertura" : "Contestação"} ${situacao}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.quem} respondeu. Resultado: ${situacao}.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: input.aceita ? "ok" : "atencao", texto: input.reabertura ? `Pedido ${situacao}` : `Contestação ${situacao}` },
      paragrafos: [
        `${neg(input.quem)} respondeu ${input.reabertura ? "ao seu" : "à sua"} ${oque}. Resultado: ${neg(situacao)}.`,
        input.resposta,
        input.ncNova
          ? `O tratamento segue na não conformidade ${neg(input.ncNova.numero)}, ligada a esta.`
          : "A não conformidade continua na mesma etapa.",
      ],
      dados: [{ rotulo: "Número", valor: input.numero }],
      cta: input.ncNova
        ? { label: "Abrir a NC nova", href: linkNc(input.ncNova.id) }
        : { label: "Abrir não conformidade", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque contestou esta não conformidade ou pediu a reabertura dela.",
    }),
  });
}

/** 0230: avisa quem passou a responder pela NC. Falha de envio nunca desfaz a transferência (quem chama só registra). */
export async function notificarResponsavelNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  quemPassou: string;
  tarefaId: string;
}): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — Você responde por esta não conformidade`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.quemPassou} passou a não conformidade para você.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: "atencao", texto: "Você é o responsável" },
      paragrafos: [
        `${neg(input.quemPassou)} passou esta não conformidade para você.`,
        "Cadastre as datas de tratamento e o plano de ação, e leve a não conformidade até o encerramento.",
      ],
      dados: [{ rotulo: "Número", valor: input.numero }],
      cta: { label: "Abrir não conformidade", href: linkNc(input.tarefaId) },
      motivo: "Você recebeu este aviso porque passou a ser o responsável por esta não conformidade.",
    }),
  });
}

/** 0238: avisa no dia em que o prazo da NC vence. `true` só se o provedor aceitou: a rotina confirma o envio com isso. */
export async function notificarPrazoNc(input: {
  email: string;
  nome: string;
  numero: string;
  titulo: string;
  /** ISO, só a data. */
  prazo: string;
  /** Falso quando o aviso sai com atraso (a rotina ficou parada). */
  venceHoje: boolean;
  /** Falso quando a NC não tem responsável e quem recebe é o gestor. */
  responsavel: boolean;
  tarefaId: string;
}): Promise<boolean> {
  const quando = input.venceHoje ? "vence hoje" : `venceu em ${formatDate(input.prazo)}`;
  return sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`${input.numero} — O prazo ${quando}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.numero}: ${input.titulo}. O prazo ${quando}.`,
      titulo: `${input.numero} — ${input.titulo}`,
      nome: input.nome,
      status: { tom: "atencao", texto: input.venceHoje ? "Prazo vence hoje" : "Prazo vencido" },
      paragrafos: input.responsavel
        ? [
            `O prazo desta não conformidade ${quando}, e ela continua aberta.`,
            "Abra a não conformidade e registre o que falta para encerrar.",
          ]
        : [
            `O prazo desta não conformidade ${quando}. Ela continua aberta e sem responsável que receba avisos.`,
            "Abra a não conformidade e escolha um responsável.",
          ],
      dados: [
        { rotulo: "Número", valor: input.numero },
        { rotulo: "Prazo", valor: formatDate(input.prazo) ?? input.prazo },
      ],
      cta: { label: "Abrir não conformidade", href: linkNc(input.tarefaId) },
      motivo: input.responsavel
        ? "Você recebeu este aviso porque é o responsável por esta não conformidade."
        : "Você recebeu este aviso porque acompanha as não conformidades desta obra como gestor ou administrador.",
    }),
  });
}

/** Uma NC no resumo semanal. `detalhe`: motivo (cancelada), número da NC anterior (voltou) ou prazo ISO (vencida). */
export type ItemResumoNc = {
  grupo: "cancelada" | "voltou" | "vencida";
  id: string;
  numero: string | null;
  titulo: string;
  obra: string;
  detalhe: string | null;
};

const MAX_ITENS_RESUMO = 20;
const MAX_MOTIVO_RESUMO = 140;
const SITUACAO_RESUMO = {
  cancelada: { nome: "Cancelada", um: "cancelada", varios: "canceladas" },
  voltou: { nome: "Voltou", um: "que voltou", varios: "que voltaram" },
  vencida: { nome: "Vencida", um: "vencida", varios: "vencidas" },
} as const;

function detalheResumo({ grupo, detalhe }: ItemResumoNc): string {
  if (!detalhe) return "";
  if (grupo === "voltou") return ` Continua a ${detalhe}`;
  if (grupo === "vencida") return ` Prazo: ${formatDate(detalhe) ?? detalhe}`;
  return ` Motivo: ${detalhe.length > MAX_MOTIVO_RESUMO ? `${detalhe.slice(0, MAX_MOTIVO_RESUMO).trimEnd()}…` : detalhe}`;
}

/** Resumo semanal para quem só acompanha a obra (0243). `true` só se o provedor aceitou: a rotina confirma por isso. */
export async function notificarResumoSemanalNc(input: {
  email: string;
  nome: string;
  /** ISO da segunda-feira do envio; o resumo cobre os sete dias anteriores. */
  semana: string;
  itens: ItemResumoNc[];
}): Promise<boolean> {
  const dia = (deslocamento: number) => {
    const d = new Date(`${input.semana}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deslocamento);
    return formatDate(d.toISOString().slice(0, 10)) ?? "";
  };
  const periodo = `${dia(-7).slice(0, 5)} a ${dia(-1)}`;
  const contagem = new Intl.ListFormat("pt-BR").format(
    (["cancelada", "voltou", "vencida"] as const).flatMap((g) => {
      const n = input.itens.filter((i) => i.grupo === g).length;
      return n === 0 ? [] : [`${n} ${n === 1 ? SITUACAO_RESUMO[g].um : SITUACAO_RESUMO[g].varios}`];
    })
  );
  const resto = input.itens.length - MAX_ITENS_RESUMO;
  return sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`Resumo de não conformidades, ${periodo}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${contagem}.`,
      titulo: "Resumo semanal de não conformidades",
      nome: input.nome,
      paragrafos: [
        `Período: ${periodo}.`,
        `${contagem}.`,
        "Vencida é a não conformidade aberta com o prazo no passado, de qualquer semana.",
      ],
      dados: input.itens.slice(0, MAX_ITENS_RESUMO).map((i) => ({
        rotulo: i.numero ?? "Sem número",
        valor: `${SITUACAO_RESUMO[i.grupo].nome}. ${i.titulo} (${i.obra}).${detalheResumo(i)}`,
      })),
      cta: { label: "Abrir não conformidades", href: `${APP_URL}/nc?obra=todas&canceladas=1` },
      depois: [
        ...(resto > 0
          ? [resto === 1 ? "Mais 1 não conformidade está no quadro." : `Mais ${resto} não conformidades estão no quadro.`]
          : []),
        "Se você não concorda com uma não conformidade, abra o painel dela e conteste por escrito.",
      ],
      motivo: "Você recebeu este resumo porque acompanha as não conformidades destas obras.",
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
    subject: assuntoEmail(`Você foi designado como ${papelTexto} — ${input.tarefaTitulo}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `${input.atribuidorNome} designou você como ${papelTexto} da tarefa ${input.tarefaTitulo}.`,
      titulo: "Você recebeu uma tarefa",
      nome: input.nome,
      paragrafos: [
        `${neg(input.atribuidorNome)} designou você como ${neg(papelTexto)} da tarefa ${neg(input.tarefaTitulo)}.`,
      ],
      cta: { label: "Abrir tarefa", href: `${APP_URL}/minhas-tarefas?tarefa=${input.tarefaId}` },
      motivo: "Você recebeu este aviso porque foi designado a uma tarefa.",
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
    subject: assuntoEmail(`Criar nova senha — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `Use o link em até ${horas(RECUPERACAO_TTL_HORAS)} para criar uma nova senha.`,
      titulo: "Criar nova senha",
      paragrafos: [
        "Recebemos um pedido para trocar a senha da sua conta.",
        "Para escolher uma nova senha, use o botão abaixo.",
      ],
      cta: { label: "Criar nova senha", href: input.link },
      depois: [
        VALE_UMA_VEZ(RECUPERACAO_TTL_HORAS),
        "Se você não pediu esta troca, ignore este e-mail. Sua senha atual continua valendo.",
      ],
      motivo: "Você recebeu este e-mail porque alguém pediu a recuperação de senha para este endereço.",
    }),
  });
}

/**
 * Link para restaurar uma conta cancelada (SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §5). Vai para o endereço que a pessoa digitou em
 * `/restaurar-conta`; o link é credencial de uso único.
 */
export async function notificarRestauracaoConta(input: { email: string; link: string }): Promise<void> {
  await sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`Restaurar sua conta — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: `Use o link em até ${horas(RECUPERACAO_TTL_HORAS)} para restaurar sua conta.`,
      titulo: "Restaurar sua conta",
      paragrafos: [
        "Recebemos um pedido para restaurar a sua conta cancelada.",
        "Pelo botão abaixo, você cria uma senha nova.",
        "Os acessos às obras voltam quando o administrador do seu cliente os conceder de novo.",
      ],
      cta: { label: "Restaurar conta", href: input.link },
      depois: [
        VALE_UMA_VEZ(RECUPERACAO_TTL_HORAS),
        "Se você não pediu a restauração, ignore este e-mail. Sua conta continua cancelada.",
      ],
      motivo: "Você recebeu este e-mail porque alguém pediu a restauração de conta para este endereço.",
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
    subject: assuntoEmail(`Sua senha foi alterada — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: "A senha da sua conta foi alterada. Se não foi você, aja agora.",
      titulo: "Sua senha foi alterada",
      status: { tom: "atencao", texto: "Aviso de segurança" },
      paragrafos: [
        `A senha da sua conta no ${NOME_PRODUTO} foi alterada.`,
        "Se foi você, não precisa fazer nada.",
        "Se você não fez esta troca, crie uma nova senha agora e avise o administrador do seu cliente.",
      ],
      cta: { label: "Criar nova senha", href: `${APP_URL}/recuperar-senha` },
      motivo: "Você recebeu este aviso porque a senha desta conta mudou.",
    }),
  });
}

/**
 * Aviso ao dono da conta: um administrador gerou um link para ele criar uma nova senha (0181). O e-mail NUNCA leva
 * o link (quem o recebe do administrador é a própria pessoa, por outro canal) nem botão. `true` só se o motor aceitou.
 */
export async function notificarLinkSenhaGerado(input: { email: string }): Promise<boolean> {
  return sendSystemEmail({
    to: input.email,
    subject: assuntoEmail(`Um administrador gerou um link para você — ${NOME_PRODUTO}`),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.email),
      preheader: "Um administrador gerou um link para você criar uma nova senha.",
      titulo: "Link de nova senha gerado",
      status: { tom: "atencao", texto: "Aviso de segurança" },
      paragrafos: [
        "Um administrador gerou um link para você criar uma nova senha.",
        `Se você não pediu, ${FALE_COM_ADMIN}.`,
      ],
      motivo: "Você recebeu este aviso porque um administrador gerou um link de senha para esta conta.",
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
    subject: assuntoEmail(ok ? "Recálculo das fichas abertas concluído" : "Recálculo das fichas abertas falhou"),
    ...renderEmailShell({
      marca: await marcaDoDestinatario(input.para),
      preheader: ok ? `Recálculo concluído: ${input.escopo}.` : `O recálculo parou antes do fim: ${input.escopo}.`,
      titulo: ok ? "Recálculo concluído" : "Recálculo falhou",
      status: ok ? { tom: "ok", texto: "Recálculo concluído" } : { tom: "bloqueado", texto: "Recálculo falhou" },
      paragrafos: [
        ok
          ? `${input.recalculadas} ${input.recalculadas === 1 ? "ficha recalculada" : "fichas recalculadas"}, ${input.falhas} com falha.`
          : `O recálculo parou antes do fim${input.erro ? `: ${input.erro}` : ""}.`,
        ...(ok ? [] : ["Peça o recálculo de novo na tela de calibração."]),
      ],
      dados: [
        { rotulo: "Escopo", valor: input.escopo },
        { rotulo: "Limite", valor: tipo },
      ],
      cta: { label: "Abrir calibração", href: `${APP_URL}/admin/plano-controle` },
      motivo: "Você recebeu este aviso porque pediu este recálculo.",
    }),
  });
}
