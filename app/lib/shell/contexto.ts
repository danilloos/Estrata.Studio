import "server-only";
import { listAccessibleObras, podeEscrever, temEmpresa, type ObraSummary } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { countTarefasAtivasUsuario } from "@/lib/tarefa/queries";
import { contarPendentesDoMenu } from "@/lib/descarga/pendentes_menu";
import { getPlatformContexto, listClientesAtivos, tocarAssuncaoAtual } from "@/lib/platform/queries";
import { usuarioAceitouVigente } from "@/lib/lgpd/aceite";
import type { SituacaoObra } from "@/lib/domain/obra/escolha";
import { faixaKmTexto, kmTexto } from "@/lib/domain/obra/rotulo";
import { irmasDoTh, nivelParaParams, selecionavel, rotuloPacote, LOTE_SEM } from "@/lib/domain/obra/hierarquia";
import { ordenarPorKm } from "@/lib/domain/obra/ordem_km";
import { logger } from "@/lib/logger";
import { NOME_PRODUTO } from "@/lib/brand";
import { papelDoMenu, acessoAdminDoMenu } from "@/lib/nav";
import type { SidebarContext } from "@/components/shell/Sidebar";
import type { TopbarContext } from "@/components/shell/Topbar";
import type { ConcessaoGrupo, TrechoSwitcher } from "@/components/shell/ContextSwitcher";

/**
 * Contexto do Shell (T-281 J2): o que os layouts `(operacao)` e `(concessao)` mostram na topbar e
 * na sidebar. Só dados (nunca componentes); cada layout renderiza o `Shell`. Saiu do layout
 * `(operacao)` sem mudar comportamento (T-08 / T-O0 / T-209 / T-219 #17 / T-259 / T-275).
 *
 * `obraId` é a obra ativa já resolvida pelo layout: `(operacao)` passa a de `requireActiveObra()`;
 * `(concessao)` passa o cookie (ou null). Com null não há papel de obra nem escrita.
 */
export interface ContextoShell {
  /** Usuário sem aceite da versão vigente dos Termos: o layout manda para /aceite. */
  precisaAceitar: boolean;
  /** `podeEscrever(obraId)`; sempre false sem obra. */
  escreve: boolean;
  /** A obra pedida está entre as obras acessíveis do usuário (cookie velho de obra perdida = false). */
  obraAcessivel: boolean;
  /** Situação da obra ativa, para o aviso de obra parada; null sem obra. */
  situacaoObra: SituacaoObra | null;
  /** Cliente (tenant) efetivo: entra na chave do rascunho do aparelho. */
  clienteId: string | null;
  /** Cor do cadastro do cliente, para `AcentoDoCliente`. */
  corAcento: string | null;
  sidebar: SidebarContext;
  /** `trecho` (T-281 G): o `Topbar` precisa repassá-lo ao `ContextSwitcher` (`trecho={context.trecho}`). */
  topbar: TopbarContext & { trecho?: TrechoSwitcher };
}

interface UsuarioShell {
  id: string;
  email?: string | null;
}

/**
 * `papelFixo` (0227): o laboratório não é membro da concessão e não tem obra ativa, então o papel de menu não sai do
 * vínculo; o layout o passa direto. Sem ele, tudo como antes.
 */
export async function montarContextoShell(user: UsuarioShell, obraId: string | null, papelFixo?: string): Promise<ContextoShell> {
  const supabase = await createServerClient();

  // T-219 #17: 1ª onda — leituras que não dependem uma da outra saem juntas (eram 7 idas ao
  // banco em série em toda tela interna).
  const [escreve, obrasAcessiveis, tenantRow, appUserRow, pc, tarefasCount, aceitou, aplicacoesPendentes, vinculos, faixas, contratos] = await Promise.all([
    // T-214 D2: o leitor so le; o contexto esconde os controles de escrita.
    // Sem obra não chama o banco (`podeEscrever(null)` cairia no cookie, que aqui pode estar velho).
    obraId ? podeEscrever(obraId) : Promise.resolve(false),
    // Obras acessíveis agrupadas por concessão (projeto) — fonte única é a
    // mesma do login (listAccessibleObras, RLS resolve).
    listAccessibleObras(),
    supabase.from("tenant").select("id, nome, logo_url, logo_branca_url, cor_acento").maybeSingle(),
    supabase.from("app_user").select("nome, is_tenant_admin").eq("id", user.id).maybeSingle(),
    // T-209: a linha app_user do Master Admin some enquanto ele assume outro cliente.
    getPlatformContexto(),
    // T-63: badge do nav "Minhas Tarefas" (abertas + em_andamento atribuídas).
    countTarefasAtivasUsuario(),
    // T-259: sem aceite da versão vigente dos Termos, a tela /aceite vem antes (Master da VDC não aceita).
    usuarioAceitouVigente(user.id),
    // 0204: selo "Aplicação" = cadastros manuais pendentes da obra aberta, só para quem decide; falha = 0 (sem selo).
    contarPendentesDoMenu(obraId),
    // Papel na concessão ativa: os vínculos do próprio usuário (poucas linhas) saem na 1ª onda e a concessão ativa é
    // escolhida abaixo, em memória, depois de lidas as obras (era uma 2ª ida em série). Sem obra não lê.
    obraId ? supabase.from("projeto_membership").select("projeto_id, role").eq("user_id", user.id) : Promise.resolve({ data: null }),
    // Km da 1ª faixa de cada obra: a RLS já limita as faixas às concessões do usuário (as mesmas das obras acessíveis);
    // casa com as obras acessíveis em memória, abaixo.
    lerFaixas(supabase),
    // 0270: quem está ligado a uma empresa vê "Contratos" no menu mesmo sem papel de gestão. Falha = sem o item.
    lerTemEmpresa(),
  ]);
  const precisaAceitar = !aceitou && !pc?.isPlatformAdmin;

  // Role do usuário na concessão ativa (membership vive no projeto). A concessão ativa é a
  // do projeto da obra ativa — sai das obras já lidas, sem esperar o km.
  const obraAtiva = obraId ? obrasAcessiveis?.find((o) => o.id === obraId) : undefined;
  const projetoAtivoId = obraAtiva?.projeto_id;

  const kmPorObra = kmDaPrimeiraFaixa(faixas, obrasAcessiveis ?? []);
  // Mesmo resultado da leitura filtrada por usuário e concessão: o vínculo da concessão ativa, ou nada (sem vínculo, erro
  // de leitura ou sem concessão ativa: cai no papel da obra, abaixo).
  const papelNaConcessao = projetoAtivoId
    ? ((vinculos.data ?? []) as { projeto_id: string; role: string }[]).find((v) => v.projeto_id === projetoAtivoId)?.role
    : undefined;

  // T-219 #17: só o Master tem 2ª onda (seletor de clientes depende do contexto de plataforma da 1ª).
  const [clientes] = await Promise.all([
    // T-209: seletor de cliente só para Master Admin.
    pc?.isPlatformAdmin ? listClientesAtivos() : Promise.resolve([]),
    // T-262: marca "ainda aqui" na trilha enquanto o Master assume um cliente.
    pc?.assumindo ? tocarAssuncaoAtual() : Promise.resolve(),
  ]);

  const mapaConcessoes = new Map<string, ConcessaoGrupo>();
  for (const o of obrasAcessiveis ?? []) {
    const ref = { tipo_chave: o.tipo_catalogo, principal_id: o.obra_principal_id, th_id: o.trecho_homogeneo_id };
    const acesso = !selecionavel(ref);
    // T-282: acesso sem principal e sem trecho é obra própria (sem pacote a que pertencer), marcado "Acesso".
    const acessoAvulso = o.tipo_catalogo === "acessos" && !acesso;
    // T-281: acesso não aparece na lista por concessão (entra pela obra principal ou pelo pacote do trecho); só o ativo, para o botão do menu.
    if (acesso && o.id !== obraId) continue;
    let grupo = mapaConcessoes.get(o.projeto_id);
    if (!grupo) {
      grupo = {
        projetoId: o.projeto_id,
        projetoNome: o.projeto_nome,
        // atualizado a cada obra do loop abaixo — a obra ativa pode não
        // ser a primeira do grupo (bug real do passe visual: grupo nascia
        // com ativa=false da 1ª obra e o ContextSwitcher caía no fallback)
        ativa: false,
        obras: [],
      };
      mapaConcessoes.set(o.projeto_id, grupo);
    }
    if (o.id === obraId) grupo.ativa = true;
    grupo.obras.push({
      id: o.id,
      nome: o.nome,
      codigo: o.codigo,
      ativa: o.id === obraId,
      km: kmPorObra.km.get(o.id) ?? null,
      ...(acesso ? { acesso: true } : {}),
      ...(acessoAvulso ? { acessoAvulso: true } : {}),
    });
  }
  const concessoes = [...mapaConcessoes.values()];
  const trecho = obraId ? montarTrecho(obrasAcessiveis ?? [], obraId, kmPorObra) : undefined;

  // Nome do usuário — app_user se houver, senão email.
  const userNome = appUserRow.data?.nome ?? pc?.usuarioNome ?? user.email ?? "Usuário";

  const papelCadastrado: string | null = papelFixo ?? papelNaConcessao ?? obraAtiva?.role ?? null;
  // Topbar: fallback antigo, intacto.
  const userRole = papelCadastrado ?? "operador";
  // T-275: papel que define o MENU lateral (regra em `papelDoMenu`): admin do cliente e Master
  // vencem o papel de projeto; sem nada, menu do visualizador. Não entra em permissão de escrita
  // (`escreve` vem de podeEscrever). `is_tenant_admin` sai da linha app_user já lida acima.
  const tenantAdmin = Boolean(appUserRow.data?.is_tenant_admin);
  const platformAdmin = Boolean(pc?.isPlatformAdmin);
  const papelMenu = papelDoMenu({ papelCadastrado, tenantAdmin, platformAdmin });
  // T-275 M3: grupos da administração (e Plataforma, só Master) no mesmo menu.
  const acessoAdmin = acessoAdminDoMenu({ tenantAdmin, platformAdmin });
  const tenantNome = (tenantRow.data?.nome as string | null) ?? NOME_PRODUTO;
  const logoUrl = (tenantRow.data?.logo_url as string | null) ?? null;
  const logoBrancaUrl = (tenantRow.data?.logo_branca_url as string | null) ?? null;

  return {
    precisaAceitar,
    escreve,
    obraAcessivel: obraAtiva !== undefined,
    situacaoObra: obraAtiva?.situacao ?? null,
    clienteId: (tenantRow.data?.id as string | undefined) ?? null,
    corAcento: (tenantRow.data?.cor_acento as string | null) ?? null,
    sidebar: { tarefasCount, aplicacoesPendentes, papel: papelMenu, cliente: { nome: tenantNome, logoUrl, logoBrancaUrl }, ...acessoAdmin, contratos },
    topbar: {
      concessoes,
      ...(trecho ? { trecho } : {}),
      // Só o laboratório passa `papelFixo` (sem obra ativa): a barra mostra só o nome do cliente.
      ...(papelFixo !== undefined ? { soLaboratorio: true } : {}),
      logoUrl,
      tenantNome,
      trechoNome: null,
      userInitials: initialsOf(userNome),
      userNome,
      userRole,
      userId: user.id,
      cliente: pc?.isPlatformAdmin
        ? { origem: pc.origem, ativo: pc.ativo, assumindo: pc.assumindo, clientes }
        : undefined,
    },
  };
}

interface KmDasObras {
  /** "BR-116/BA km 10,00–12,00" */
  km: Map<string, string>;
  /** "km 10,00–12,00" (sem a rodovia) */
  soKm: Map<string, string>;
  /** Km inicial e final da 1ª faixa, números (ordem dos acessos). */
  num: Map<string, { km_inicial: number; km_final: number }>;
}

/**
 * T-281 G / T-282: obras do mesmo TH da obra ativa (ou da principal dela) com os acessos aninhados,
 * mais o pacote de acessos do TH. O TH e o lote saem da obra ativa (ou da principal dela), não da
 * 1ª obra da lista: um TH cujo único conteúdo é um pacote também tem seletor.
 */
function montarTrecho(
  obras: readonly ObraSummary[],
  ativaId: string,
  km: KmDasObras
): TrechoSwitcher | undefined {
  const irmas = irmasDoTh(
    obras.map((o) => ({ ...o, th_id: o.trecho_homogeneo_id, principal_id: o.obra_principal_id, tipo_chave: o.tipo_catalogo })),
    ativaId
  );
  if (!irmas) return undefined;
  const ativa = obras.find((o) => o.id === ativaId);
  const principal = ativa?.obra_principal_id ? obras.find((o) => o.id === ativa.obra_principal_id) : undefined;
  const ref = principal ?? ativa;
  if (!ref) return undefined;
  const base = {
    concessao: ref.projeto_id,
    lote: ref.trecho_homogeneo_lote_id ?? LOTE_SEM,
    th: irmas.th_id,
  };
  const porKm = <T extends { id: string; nome: string }>(itens: readonly T[]): T[] =>
    ordenarPorKm(itens.map((a) => ({ a, nome: a.nome, km_inicial: km.num.get(a.id)?.km_inicial ?? null, km_final: km.num.get(a.id)?.km_final ?? null })))
      .map((x) => x.a);
  const codigo = ref.trecho_homogeneo_codigo ?? "";
  return {
    codigo,
    href: `/obras?${nivelParaParams({ ...base, pacote: false }).toString()}`,
    obras: irmas.obras.map(({ obra, acessos }) => ({
      id: obra.id,
      nome: obra.nome,
      km: km.km.get(obra.id) ?? null,
      ativa: obra.id === ativaId,
      acessos: porKm(acessos).map((a) => ({
        id: a.id, nome: a.nome, km: km.soKm.get(a.id) ?? null, ativa: a.id === ativaId,
        provisoria: a.localizacao_estado === "provisoria",
      })),
    })),
    ...(irmas.pacote.length > 0
      ? {
          pacote: {
            rotulo: rotuloPacote(codigo),
            href: `/obras?${nivelParaParams({ ...base, pacote: true }).toString()}`,
            acessos: porKm(irmas.pacote).map((a) => ({
              id: a.id,
              nome: a.nome,
              km: km.soKm.get(a.id) ?? null,
              ativa: a.id === ativaId,
              provisoria: a.localizacao_estado === "provisoria",
            })),
          },
        }
      : {}),
  };
}

type FaixaKmRow = { obra_id: string; ordem: number; rodovia: string; km_inicial: number; km_final: number };

/** 0270: a leitura que liga a pessoa a uma empresa não pode derrubar o menu: falhou, trata como sem empresa. */
async function lerTemEmpresa(): Promise<boolean> {
  try {
    return (await temEmpresa()) === true;
  } catch (err) {
    logger.warn({ err }, "[shell.contexto] vínculo com empresa indisponível; menu sem Contratos");
    return false;
  }
}

/**
 * T-208: faixas lidas pela RLS do usuário (`obra_faixa_select`: concessões dele, as mesmas das obras acessíveis), sem
 * esperar a lista de obras. Falhou: `null` e o menu segue sem km.
 */
async function lerFaixas(supabase: Awaited<ReturnType<typeof createServerClient>>): Promise<FaixaKmRow[] | null> {
  try {
    const { data, error } = await supabase.from("obra_faixa").select("obra_id, ordem, rodovia, km_inicial, km_final");
    if (error) throw error;
    return (data ?? []) as unknown as FaixaKmRow[];
  } catch (err) {
    logger.warn({ err }, "[shell.contexto] km das obras indisponível; menu sem km");
    return null;
  }
}

/**
 * T-208: texto de km da 1ª faixa de cada obra acessível, para o menu da topbar distinguir
 * obras de mesmo título. Faixa de obra que não está entre as acessíveis é ignorada.
 */
function kmDaPrimeiraFaixa(faixas: FaixaKmRow[] | null, obras: { id: string; nome: string }[]): KmDasObras {
  const km = new Map<string, string>();
  const soKm = new Map<string, string>();
  const num = new Map<string, { km_inicial: number; km_final: number }>();
  const nomes = new Map(obras.map((o) => [o.id, o.nome]));
  const primeira = new Map<string, FaixaKmRow>();
  for (const f of faixas ?? []) {
    if (!nomes.has(f.obra_id)) continue;
    const atual = primeira.get(f.obra_id);
    if (!atual || f.ordem < atual.ordem) primeira.set(f.obra_id, f);
  }
  for (const [obraId, f] of primeira) {
    km.set(obraId, faixaKmTexto(f, nomes.get(obraId)));
    soKm.set(obraId, `km ${kmTexto(f.km_inicial)}${f.km_final === f.km_inicial ? "" : `–${kmTexto(f.km_final)}`}`);
    num.set(obraId, { km_inicial: Number(f.km_inicial), km_final: Number(f.km_final) });
  }
  return { km, soKm, num };
}

function initialsOf(nome: string): string {
  const trimmed = nome.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
