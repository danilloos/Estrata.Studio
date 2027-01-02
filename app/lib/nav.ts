/**
 * Configuração de navegação — sidebar operacional.
 *
 * T-82 (2026-08-18): itens agrupados em seções pra resolver overflow de 17
 * itens em lista plana no drawer.
 *
 * **Reorganização 2026-08-20 (Fase 0 dos 5 módulos, verbal do usuário):**
 * a taxonomia deixou de ser a do brief T-80 (Visão Geral / Cadeia Produtiva
 * / Controle Tecnológico / Cadastros) e passou a ser a dos **módulos de
 * produto**: Cycle, Control, Database, Gestão. O 5º módulo do conceito
 * (Configuração do Cliente) **não aparece aqui** — é a área `(admin)`, que
 * tem layout e nav próprios.
 *
 * A mudança é só de agrupamento/rotulagem — nenhuma rota mudou de lugar.
 * Ver Handoff.md §"Planos consolidados" (registro do plano dos 5 módulos,
 * consolidado lá em 2026-08-30).
 *
 * **Gap corrigido junto:** `/rap` e `/ensaios_campo` existem como rota e
 * eram inalcançáveis pela sidebar (só por link direto) — entram agora em
 * Cycle e Control respectivamente.
 *
 * O prefixo de ativação é o próprio `href` — para rotas semânticas
 * (ex.: /nfe/123), "/nfe" marca o item "Notas Fiscais" como ativo.
 *
 * **T-94 (2026-08-29, revisão do menu lateral):** 4 renomeações
 * (clareza de nome, mesma rota) + 4 itens migraram pro grupo Database (RAP,
 * Pátios de Fresado, Jazidas, Fichas — cadastro/consulta, não fluxo diário) —
 * confirmado com o usuário que é só reagrupamento de menu, mesma tela.
 *
 * **T-98 item 4 (2026-08-30):** "Estoque de Ligante" saiu do menu — os saldos
 * e ajustes (ligante + RAP) viraram drill-down de `/usinas/[id]`; a rota
 * `/estoque-ligante` redireciona (308) pra `/ligantes`, mesmo padrão de
 * `/patios-fresado`→`/rap` (T-97). `/estudos` segue pendente do cluster
 * (T-98 item 5).
 *
 * **T-275 M1 (2026-12-03, §Menu-Perfil):** 7 grupos na ordem do processo
 * (Acompanhar, Fazer agora, Usina, Pista, Laboratório, Acervo, Cadastros),
 * 25 itens com rótulos novos e as mesmas rotas, e um menu por papel
 * (`menuDoPapel`). Esconder item não é controle de acesso: a RLS e as
 * checagens de cada tela continuam valendo. Ícones NÃO ficam aqui (`lib/` não
 * importa `components/`): a Sidebar junta item e ícone pela rota, com
 * `NAV_ICON_BY_HREF`. `/pendencias` e `/fichas/nova` saíram do menu mas as
 * rotas existem; `/fichas/nova` marca "Fichas de ensaio" por prefixo.
 *
 * **T-275 M3:** menu único. Os grupos da administração (Implantação, Pessoas e
 * acesso, Regras técnicas) e o grupo Plataforma (só Master, no topo) entram na
 * mesma lista. Não dependem de papel de projeto: aparecem por `acesso`
 * ("administra" = admin do cliente ou Master, mesma regra do `requireAdmin`;
 * "plataforma" = só Master), passado a `menuDoPapel`.
 */
import { PAPEL_LABORATORIO, USER_ROLES, papelVeFichas, papelVeRelatorios, type UserRole } from "@/lib/admin/schema";

export type NavGroupKey =
  | "plataforma"
  | "acompanhar"
  | "fazer_agora"
  | "usina"
  | "pista"
  | "laboratorio"
  | "acervo"
  | "cadastros"
  | "implantacao"
  | "pessoas"
  | "regras";

/** O que o menu pede além do papel: administração e Plataforma não são papel de projeto. */
export interface NavAcesso {
  administra: boolean;
  plataforma: boolean;
  /** 0270: a pessoa está ligada a uma empresa (lê os contratos dela). Vem de `temEmpresa()` no servidor. */
  contratos?: boolean;
}

export interface NavItem {
  href: string;
  label: string;
  group: NavGroupKey;
  /** Papéis que veem o item no menu (não é controle de acesso). */
  papeis: readonly UserRole[];
  /** Itens da administração: visíveis por flag de acesso, não por papel (`papeis` vazio). */
  acesso?: keyof NavAcesso;
  /** O item também aparece para quem tem esta flag de acesso, além dos `papeis` (ex.: Contratos para quem tem empresa ligada). */
  ouAcesso?: keyof NavAcesso;
  /** Só a rota exata marca o item ativo (`/admin` não pode marcar `/admin/...`). */
  exato?: boolean;
  /** Outras rotas que também marcam este item ativo (telas que vivem dentro dele, mas não são sub-rota). */
  tambem?: readonly string[];
  /**
   * P-04: tela de relatório ("Ver relatórios" da matriz). Só aparece para papel que vê relatórios
   * (`papelVeRelatorios`, a mesma regra de `podeVerRelatorios` na página e do banco).
   */
  relatorio?: true;
  /**
   * 0227: o item de relatório que o laboratório também abre (`papelVeFichas` = vê relatórios ou é laboratório).
   * Vale só junto de `relatorio`; Indicadores e Não conformidades não levam.
   */
  fichas?: true;
}

export const NAV_GROUP_ORDER: NavGroupKey[] = [
  "plataforma",
  "acompanhar",
  "fazer_agora",
  "usina",
  "pista",
  "laboratorio",
  "acervo",
  "cadastros",
  "implantacao",
  "pessoas",
  "regras",
];

export const NAV_GROUP_LABEL: Record<NavGroupKey, string> = {
  plataforma: "Plataforma",
  acompanhar: "Acompanhar",
  fazer_agora: "Fazer agora",
  usina: "Usina",
  pista: "Pista",
  laboratorio: "Laboratório",
  acervo: "Acervo",
  cadastros: "Cadastros",
  implantacao: "Implantação",
  pessoas: "Pessoas e acesso",
  regras: "Regras técnicas",
};

/** Quem administra vê o menu inteiro da operação. */
const GESTAO = ["admin", "gestor"] as const;

export const NAV_ITEMS: NavItem[] = [
  // Acompanhar — visão consolidada e indicadores.
  { href: "/home", label: "Visão geral", group: "acompanhar", papeis: [...GESTAO, "leitor"] },
  { href: "/qualidade", label: "Indicadores", group: "acompanhar", papeis: [...GESTAO, "leitor"], relatorio: true },
  { href: "/mapas", label: "Mapas", group: "acompanhar", papeis: [...GESTAO, "leitor"] },
  // Fazer agora — filas de trabalho. "Pendências" vira aba de Tarefas (passo
  // seguinte do T-275); a rota /pendencias segue valendo por endereço.
  { href: "/minhas-tarefas", label: "Tarefas", group: "fazer_agora", papeis: [...GESTAO, "operador"] },
  { href: "/nc", label: "Não conformidades", group: "fazer_agora", papeis: [...GESTAO, "operador", "leitor"], relatorio: true },
  // Usina.
  { href: "/nfe", label: "Notas fiscais", group: "usina", papeis: [...GESTAO, "operador"] },
  { href: "/lotes", label: "Usinagem", group: "usina", papeis: [...GESTAO, "operador", "fiscal_usina"] },
  // T-250: saída de carga da usina (celular do fiscal da usina). O operador registra pela tela do lote.
  { href: "/saidas", label: "Saídas de carga", group: "usina", papeis: [...GESTAO, "fiscal_usina"] },
  // Conta de ligante (0249): pedido e chegada; o leitor consulta.
  { href: "/ligantes", label: "Ligantes", group: "usina", papeis: [...GESTAO, "operador", "fiscal_usina", "leitor"] },
  { href: "/rap", label: "Pilhas de RAP", group: "usina", papeis: [...GESTAO, "operador"] },
  // Densidade por material e estado (0265): valor da literatura até a obra confirmar o medido em campo.
  { href: "/densidades", label: "Densidades", group: "usina", papeis: [...GESTAO, "operador"] },
  // Pista.
  { href: "/fresagem", label: "Fresagem", group: "pista", papeis: [...GESTAO, "operador"] },
  // T-250: descarga pela carga (celular do apontador). O operador registra pela tela do lote.
  { href: "/descarga", label: "Descarga", group: "pista", papeis: [...GESTAO, "apontador"] },
  { href: "/aplicacoes", label: "Aplicação", group: "pista", papeis: [...GESTAO, "operador"] },
  { href: "/producao", label: "Produção", group: "pista", papeis: [...GESTAO, "operador"] },
  // Laboratório. "Controle Tecnológico" (/fichas/nova) sai do menu: vira o
  // botão "Nova ficha" em passo seguinte.
  // O laboratório abre só esta tela (0227), com todas as fichas da concessão dele, e a de recebimento de testemunhos (0245).
  // O concreto moldado (0234) vive em /fichas?categoria=concreto; `/concreto/<id>` (a moldagem) marca este item.
  { href: "/fichas", label: "Fichas de ensaio", group: "laboratorio", papeis: [...GESTAO, "operador", "leitor", PAPEL_LABORATORIO], relatorio: true, fichas: true, tambem: ["/concreto"] },
  { href: "/recebimento", label: "Recebimento de testemunhos", group: "laboratorio", papeis: [...GESTAO, "operador", PAPEL_LABORATORIO] },
  // Amostra colhida (0254): quem está no campo registra e envia; o laboratório recebe; o leitor consulta.
  { href: "/amostras", label: "Amostras", group: "laboratorio", papeis: [...GESTAO, "operador", "fiscal_usina", "apontador", "leitor", PAPEL_LABORATORIO] },
  // Catálogo das cinco etiquetas de 60 × 40 mm: qual usar, onde colar e de que tela imprimir.
  { href: "/etiquetas", label: "Etiquetas", group: "laboratorio", papeis: [...GESTAO, "operador"] },
  { href: "/ensaios", label: "Ensaios", group: "laboratorio", papeis: [...GESTAO, "operador", "leitor"] },
  { href: "/estudos", label: "Estudos e dosagem", group: "laboratorio", papeis: [...GESTAO, "operador", "leitor"] },
  { href: "/dimensionamento", label: "Dimensionamento", group: "laboratorio", papeis: [...GESTAO, "operador", "leitor"] },
  // Acervo.
  { href: "/jazidas", label: "Jazidas e pedreiras", group: "acervo", papeis: [...GESTAO, "operador", "leitor"] },
  { href: "/sondagens", label: "Sondagens", group: "acervo", papeis: [...GESTAO, "operador", "leitor"] },
  // Campanhas de leitura do pavimento (IRI, ATR, deflexão...) frente aos limites da concessão: todos consultam; quem escreve na concessão importa; o limite é do administrador do cliente.
  { href: "/pavimento", label: "Monitoração do pavimento", group: "acervo", papeis: [...GESTAO, "operador", "leitor"] },
  { href: "/cadastro", label: "Cadastro rodoviário", group: "acervo", papeis: [...GESTAO, "operador", "leitor"] },
  // Mesma tela da aba "Perfil da rodovia" do Cadastro Rodoviário: todos veem, só o administrador edita (na tela e no banco).
  { href: "/cadastro/perfil", label: "Perfil da rodovia", group: "acervo", papeis: [...GESTAO, "operador", "leitor"] },
  // Cadastros.
  { href: "/usinas", label: "Usinas", group: "cadastros", papeis: GESTAO },
  { href: "/empreiteiras", label: "Empreiteiras", group: "cadastros", papeis: GESTAO },
  { href: "/caminhoes", label: "Caminhões", group: "cadastros", papeis: [...GESTAO, "fiscal_usina"] },
  { href: "/fornecedores", label: "Fornecedores", group: "cadastros", papeis: GESTAO },
  { href: "/laboratorios", label: "Laboratórios", group: "cadastros", papeis: GESTAO },
  { href: "/equipamentos", label: "Equipamentos", group: "cadastros", papeis: GESTAO },
  // 0270: contratos com serviços e preços. Admin e gestor; quem está ligado a uma empresa lê os contratos dela.
  { href: "/contratos", label: "Contratos", group: "cadastros", papeis: GESTAO, ouAcesso: "contratos" },
  // Plataforma — só Master Admin (lista cross-tenant).
  { href: "/admin/clientes", label: "Concessões", group: "plataforma", papeis: [], acesso: "plataforma" },
  { href: "/admin/master-admins", label: "Master Admins", group: "plataforma", papeis: [], acesso: "plataforma" },
  { href: "/admin/insumos", label: "Insumos padrão", group: "plataforma", papeis: [], acesso: "plataforma" },
  // Administração — mesmas rotas do antigo menu de `(admin)/layout.tsx`.
  { href: "/admin", label: "Visão geral da administração", group: "implantacao", papeis: [], acesso: "administra", exato: true },
  // Cadastro, logos, cor e prazo automático da NC da empresa de quem entrou.
  { href: "/admin/minha-empresa", label: "Minha empresa", group: "implantacao", papeis: [], acesso: "administra" },
  { href: "/admin/implantacao", label: "Implantação", group: "implantacao", papeis: [], acesso: "administra" },
  { href: "/admin/projetos", label: "Projetos", group: "implantacao", papeis: [], acesso: "administra" },
  // T-166: ordem da hierarquia — Concessão › Lote › Obra.
  { href: "/admin/lotes", label: "Lotes", group: "implantacao", papeis: [], acesso: "administra" },
  { href: "/admin/obras", label: "Obras", group: "implantacao", papeis: [], acesso: "administra" },
  // T-281: revisão dos trechos homogêneos, da divisão das obras e dos acessos.
  { href: "/admin/trechos", label: "Trechos homogêneos", group: "implantacao", papeis: [], acesso: "administra" },
  // Superfície topográfica inteira (migrations 0215 a 0221): só leitura — superfícies, arquivos, pontos e uso do teto.
  { href: "/admin/superficies", label: "Superfícies topográficas", group: "implantacao", papeis: [], acesso: "administra" },
  { href: "/admin/usuarios", label: "Usuários", group: "pessoas", papeis: [], acesso: "administra" },
  { href: "/admin/permissoes", label: "Permissões", group: "pessoas", papeis: [], acesso: "administra" },
  // T-269: política de privacidade do cliente (controlador).
  { href: "/admin/privacidade", label: "Privacidade", group: "pessoas", papeis: [], acesso: "administra" },
  { href: "/admin/auditoria", label: "Auditoria", group: "pessoas", papeis: [], acesso: "administra" },
  { href: "/admin/plano-controle", label: "Plano de controle", group: "regras", papeis: [], acesso: "administra" },
  { href: "/admin/pavimento-camadas", label: "Camadas de pavimento", group: "regras", papeis: [], acesso: "administra" },
  // T-193: acervo de sondagens.
  { href: "/admin/sondagens/unidades", label: "Unidades geotécnicas", group: "regras", papeis: [], acesso: "administra" },
  { href: "/admin/sondagens/cota-malha", label: "Cota da malha", group: "regras", papeis: [], acesso: "administra" },
];

export interface NavGroup {
  key: NavGroupKey;
  label: string;
  items: NavItem[];
}

/**
 * Menu agrupado de um usuário (papel + `acesso`), na ordem de `NAV_GROUP_ORDER`; grupo sem item
 * visível some. Papel desconhecido, nulo ou indefinido recebe o menu do
 * visualizador (`leitor`): faltar cadastro não pode dar item a mais.
 */
export function menuDoPapel(
  papel: string | null | undefined,
  acesso: NavAcesso = { administra: false, plataforma: false }
): NavGroup[] {
  const efetivo: UserRole = USER_ROLES.find((r) => r === papel) ?? "leitor";
  return NAV_GROUP_ORDER.map((key) => ({
    key,
    label: NAV_GROUP_LABEL[key],
    items: NAV_ITEMS.filter(
      (item) =>
        item.group === key &&
        (item.acesso
          ? acesso[item.acesso]
          : item.papeis.includes(efetivo) || (item.ouAcesso !== undefined && acesso[item.ouAcesso] === true)) &&
        (!item.relatorio || papelVeRelatorios(efetivo) || (item.fichas === true && papelVeFichas(efetivo)))
    ),
  })).filter((group) => group.items.length > 0);
}

/**
 * Retorna o item ativo dado um pathname (sobre todos os itens, não só os do papel).
 * Compara prefixo — longest match vence (ex.: /nfe/123 bate /nfe, não /home).
 * Rotas que saíram do menu: /fichas/nova marca "Fichas de ensaio" (prefixo);
 * /pendencias não marca nada.
 */
export function getActiveNavItem(pathname: string): NavItem | null {
  let best: NavItem | null = null;
  let bestLen = -1;
  for (const item of NAV_ITEMS) {
    for (const prefix of [item.href, ...(item.tambem ?? [])]) {
      if (
        pathname === prefix ||
        (!item.exato && pathname.startsWith(`${prefix}/`))
      ) {
        // Mantém o de prefixo mais longo (mais específico).
        if (prefix.length > bestLen) {
          best = item;
          bestLen = prefix.length;
        }
      }
    }
  }
  return best;
}

/**
 * Tela em que a pessoa cai ao entrar numa obra ou abrir o aplicativo. Só na entrada: `/home` continua abrindo
 * para todos, porque mostra os cadastros que faltam e os avisos de acesso.
 */
export function telaDeEntrada(papel: string | null | undefined): string {
  if (papel === "apontador") return "/descarga";
  if (papel === "fiscal_usina") return "/saidas";
  return "/home";
}

/**
 * Papel que define o menu lateral. O admin do cliente (`is_tenant_admin`) e o
 * Master Admin veem o menu de admin mesmo com papel menor na obra, ou sem papel
 * de projeto: o menu não pode ser menor que o que o admin pode fazer. Sem flag,
 * vale o papel cadastrado; sem nenhum, nulo (`menuDoPapel` usa o do visualizador).
 */
export function papelDoMenu(args: {
  papelCadastrado: string | null;
  tenantAdmin: boolean;
  platformAdmin: boolean;
}): string | null {
  if (acessoAdminDoMenu(args).administra) return "admin";
  return args.papelCadastrado;
}

/**
 * Quem vê os grupos da administração: a mesma regra do `requireAdmin`
 * (admin do cliente ou Master Admin). Só o Master vê "Plataforma".
 */
export function acessoAdminDoMenu(args: {
  tenantAdmin: boolean;
  platformAdmin: boolean;
}): NavAcesso {
  return {
    administra: args.tenantAdmin || args.platformAdmin,
    plataforma: args.platformAdmin,
  };
}

/** Até quantos destinos o menu pode ter para o celular usar a barra inferior (T-275 M4). */
export const MAX_DESTINOS_BARRA_INFERIOR = 5;

/** Barra inferior no celular só para menus curtos (hoje: apontador e fiscal da usina). */
export function usaBarraInferior(grupos: NavGroup[]): boolean {
  const total = grupos.reduce((n, g) => n + g.items.length, 0);
  return total > 0 && total <= MAX_DESTINOS_BARRA_INFERIOR;
}
