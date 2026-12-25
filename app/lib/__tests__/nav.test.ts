import { describe, it, expect } from "vitest";
import {
  NAV_GROUP_ORDER,
  NAV_GROUP_LABEL,
  NAV_ITEMS,
  getActiveNavItem,
  menuDoPapel,
  papelDoMenu,
  acessoAdminDoMenu,
  usaBarraInferior,
  MAX_DESTINOS_BARRA_INFERIOR,
} from "@/lib/nav";
import { USER_ROLES, papelVeRelatorios } from "@/lib/admin/schema";

/** Rótulos do menu de um papel, por grupo, na ordem em que aparecem. */
function rotulos(papel: string | null | undefined) {
  return menuDoPapel(papel).map((g) => [g.label, g.items.map((i) => i.label)]);
}

const TODOS = [
  ["Acompanhar", ["Visão geral", "Indicadores", "Mapas"]],
  ["Fazer agora", ["Tarefas", "Não conformidades"]],
  ["Usina", ["Notas fiscais", "Usinagem", "Saídas de carga", "Pilhas de RAP"]],
  ["Pista", ["Fresagem", "Descarga", "Aplicação", "Produção"]],
  [
    "Laboratório",
    ["Fichas de ensaio", "Ensaios", "Estudos e dosagem", "Dimensionamento"],
  ],
  ["Acervo", ["Jazidas e pedreiras", "Sondagens", "Cadastro rodoviário", "Perfil da rodovia"]],
  [
    "Cadastros",
    ["Usinas", "Empreiteiras", "Caminhões", "Fornecedores", "Laboratórios", "Equipamentos"],
  ],
];

describe("nav — grupos e itens", () => {
  it("11 grupos: Plataforma no topo, os 7 da operação, 3 da administração", () => {
    expect(NAV_GROUP_ORDER.map((k) => NAV_GROUP_LABEL[k])).toEqual([
      "Plataforma",
      "Acompanhar",
      "Fazer agora",
      "Usina",
      "Pista",
      "Laboratório",
      "Acervo",
      "Cadastros",
      "Implantação",
      "Pessoas e acesso",
      "Regras técnicas",
    ]);
  });

  it("27 itens da operação, com as rotas de hoje e sem Pendências nem Controle Tecnológico", () => {
    expect(NAV_ITEMS.filter((i) => !i.href.startsWith("/admin"))).toHaveLength(27);
    expect(NAV_ITEMS.map((i) => i.href)).toContain("/cadastro");
    expect(NAV_ITEMS.map((i) => i.href)).toContain("/cadastro/perfil");
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(hrefs).not.toContain("/pendencias");
    expect(hrefs).not.toContain("/fichas/nova");
    expect(hrefs).toContain("/minhas-tarefas");
    expect(hrefs).toContain("/fichas");
  });

  it("todo papel citado em `papeis` existe em USER_ROLES", () => {
    for (const item of NAV_ITEMS) {
      for (const p of item.papeis) expect(USER_ROLES).toContain(p);
    }
  });
});

describe("nav — menuDoPapel", () => {
  it("Perfil da rodovia fica no grupo do Cadastro rodoviário e quem vê um vê o outro", () => {
    const cad = NAV_ITEMS.find((i) => i.href === "/cadastro")!;
    const perfil = NAV_ITEMS.find((i) => i.href === "/cadastro/perfil")!;
    expect(perfil.label).toBe("Perfil da rodovia");
    expect(perfil.group).toBe(cad.group);
    expect([...perfil.papeis].sort()).toEqual([...cad.papeis].sort());
    expect(perfil.papeis).toContain("leitor");
  });

  it("a rota do perfil marca o item do perfil, não o do cadastro", () => {
    expect(getActiveNavItem("/cadastro/perfil")?.label).toBe("Perfil da rodovia");
    expect(getActiveNavItem("/cadastro")?.label).toBe("Cadastro rodoviário");
  });

  it("gestor, admin e owner veem os 27 itens", () => {
    for (const papel of ["gestor", "admin", "owner"]) {
      expect(rotulos(papel)).toEqual(TODOS);
    }
  });

  it("apontador: só Pista > Descarga", () => {
    expect(rotulos("apontador")).toEqual([["Pista", ["Descarga"]]]);
  });

  it("fiscal_usina: Usinagem, Saídas de carga e Caminhões", () => {
    expect(rotulos("fiscal_usina")).toEqual([
      ["Usina", ["Usinagem", "Saídas de carga"]],
      ["Cadastros", ["Caminhões"]],
    ]);
  });

  it("operador: Fazer agora, Usina, Pista, Laboratório e Acervo (18 itens)", () => {
    const menu = rotulos("operador");
    expect(menu.map(([g]) => g)).toEqual([
      "Fazer agora",
      "Usina",
      "Pista",
      "Laboratório",
      "Acervo",
    ]);
    expect(menu).toEqual(TODOS.filter(([g]) => menu.some(([m]) => m === g)));
    expect(menuDoPapel("operador").flatMap((g) => g.items)).toHaveLength(18);
  });

  it("leitor: Acompanhar, Laboratório e Acervo (11 itens)", () => {
    const menu = rotulos("leitor");
    expect(menu.map(([g]) => g)).toEqual(["Acompanhar", "Laboratório", "Acervo"]);
    expect(menu).toEqual(TODOS.filter(([g]) => menu.some(([m]) => m === g)));
    expect(menuDoPapel("leitor").flatMap((g) => g.items)).toHaveLength(11);
  });

  it("não devolve grupo vazio em nenhum papel", () => {
    for (const papel of USER_ROLES) {
      for (const g of menuDoPapel(papel)) expect(g.items.length).toBeGreaterThan(0);
    }
  });

  it("papel desconhecido, nulo ou indefinido recebe o menu do leitor", () => {
    const leitor = rotulos("leitor");
    expect(rotulos(null)).toEqual(leitor);
    expect(rotulos(undefined)).toEqual(leitor);
    expect(rotulos("visitante")).toEqual(leitor);
  });
});

describe("nav — itens de relatório (P-04, mesma regra da guarda das telas)", () => {
  it("Fichas de ensaio, Indicadores e Não conformidades são os itens de relatório", () => {
    expect(NAV_ITEMS.filter((i) => i.relatorio).map((i) => i.href).sort()).toEqual(["/fichas", "/nc", "/qualidade"]);
  });

  it("item de relatório só aparece para papel que vê relatórios (papelVeRelatorios), em todo papel", () => {
    for (const papel of USER_ROLES) {
      const hrefs = menuDoPapel(papel).flatMap((g) => g.items.map((i) => i.href));
      for (const item of NAV_ITEMS.filter((i) => i.relatorio)) {
        expect(hrefs.includes(item.href)).toBe(item.papeis.includes(papel) && papelVeRelatorios(papel));
      }
    }
  });

  it("nenhum item de relatório lista fiscal_usina ou apontador", () => {
    for (const item of NAV_ITEMS.filter((i) => i.relatorio)) {
      expect(item.papeis.every((p) => papelVeRelatorios(p))).toBe(true);
    }
  });
});

describe("nav — papel laboratório (0226): menu vazio até as telas dele serem ligadas", () => {
  it("Fichas de ensaio não aparece para o laboratório (a página o recusa hoje)", () => {
    const hrefs = menuDoPapel("laboratorio").flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).not.toContain("/fichas");
    expect(NAV_ITEMS.find((i) => i.href === "/fichas")?.papeis).not.toContain("laboratorio");
  });

  it("nenhum item de cadastro, mapa, administração nem NC para o laboratório: menu vazio", () => {
    expect(menuDoPapel("laboratorio", { administra: false, plataforma: false })).toEqual([]);
  });

  it("sem destino nenhum, não há barra inferior", () => {
    expect(usaBarraInferior(menuDoPapel("laboratorio"))).toBe(false);
  });

  it("os outros menus não mudam: operador e leitor seguem iguais", () => {
    expect(menuDoPapel("operador").flatMap((g) => g.items)).toHaveLength(18);
    expect(menuDoPapel("leitor").flatMap((g) => g.items)).toHaveLength(11);
  });
});

describe("nav — getActiveNavItem", () => {
  it("rota normal", () => {
    expect(getActiveNavItem("/lotes")?.label).toBe("Usinagem");
  });

  it("rota aninhada marca o item pai", () => {
    expect(getActiveNavItem("/nfe/123")?.href).toBe("/nfe");
  });

  it("/fichas/nova (fora do menu) marca Fichas de ensaio", () => {
    expect(getActiveNavItem("/fichas/nova")?.label).toBe("Fichas de ensaio");
  });

  it("/pendencias (fora do menu) não marca nada", () => {
    expect(getActiveNavItem("/pendencias")).toBeNull();
  });

  it("rota fora do menu não marca nada", () => {
    expect(getActiveNavItem("/obras")).toBeNull();
  });
});

describe("nav — papelDoMenu (papel que define o menu)", () => {
  const base = { papelCadastrado: null, tenantAdmin: false, platformAdmin: false };

  it("admin do cliente sem papel cadastrado recebe admin", () => {
    expect(papelDoMenu({ ...base, tenantAdmin: true })).toBe("admin");
  });

  it("admin do cliente com papel menor na obra: o admin vence", () => {
    expect(papelDoMenu({ ...base, papelCadastrado: "operador", tenantAdmin: true })).toBe("admin");
  });

  it("Master Admin sem papel recebe admin", () => {
    expect(papelDoMenu({ ...base, platformAdmin: true })).toBe("admin");
  });

  it("sem flag de admin, vale o papel cadastrado", () => {
    expect(papelDoMenu({ ...base, papelCadastrado: "fiscal_usina" })).toBe("fiscal_usina");
  });

  it("sem papel e sem flag: nulo (menu do visualizador)", () => {
    expect(papelDoMenu(base)).toBeNull();
    expect(rotulos(papelDoMenu(base))).toEqual(rotulos("leitor"));
  });
});

const ADMIN = [
  ["Implantação", ["Visão geral da administração", "Implantação", "Projetos", "Lotes", "Obras", "Trechos homogêneos", "Superfícies topográficas"]],
  ["Pessoas e acesso", ["Usuários", "Permissões", "Privacidade", "Auditoria"]],
  [
    "Regras técnicas",
    ["Plano de controle", "Camadas de pavimento", "Unidades geotécnicas", "Cota da malha"],
  ],
];
const PLATAFORMA = [["Plataforma", ["Concessões", "Master Admins", "Insumos padrão"]]];
const completo = (papel: string | null, acesso: { administra: boolean; plataforma: boolean }) =>
  menuDoPapel(papel, acesso).map((g) => [g.label, g.items.map((i) => i.label)]);

describe("nav — menu unificado (T-275 M3)", () => {
  it("acessoAdminDoMenu: admin do cliente ou Master administra; só o Master tem Plataforma", () => {
    expect(acessoAdminDoMenu({ tenantAdmin: true, platformAdmin: false })).toEqual({ administra: true, plataforma: false });
    expect(acessoAdminDoMenu({ tenantAdmin: false, platformAdmin: true })).toEqual({ administra: true, plataforma: true });
    expect(acessoAdminDoMenu({ tenantAdmin: false, platformAdmin: false })).toEqual({ administra: false, plataforma: false });
  });

  it("gestor: 7 grupos da operação, sem administração", () => {
    expect(completo("gestor", { administra: false, plataforma: false })).toEqual(TODOS);
  });

  it("admin do cliente: 7 grupos + 3 da administração, sem Plataforma", () => {
    expect(completo("admin", { administra: true, plataforma: false })).toEqual([...TODOS, ...ADMIN]);
  });

  it("Master Admin: Plataforma primeiro, depois 7, depois 3", () => {
    expect(completo("admin", { administra: true, plataforma: true })).toEqual([...PLATAFORMA, ...TODOS, ...ADMIN]);
  });

  it("apontador e fiscal: menu igual ao de antes, sem grupos da administração", () => {
    const sem = { administra: false, plataforma: false };
    expect(completo("apontador", sem)).toEqual([["Pista", ["Descarga"]]]);
    expect(completo("fiscal_usina", sem)).toEqual(rotulos("fiscal_usina"));
  });

  it("sem o segundo argumento não há grupo de administração", () => {
    expect(rotulos("admin")).toEqual(TODOS);
  });

  it("papel de operação não dá administração: só a flag dá", () => {
    expect(completo("admin", { administra: false, plataforma: false })).toEqual(TODOS);
    expect(completo("operador", { administra: true, plataforma: false }).slice(-3)).toEqual(ADMIN);
  });

  it("todo item de administração e Plataforma tem ícone mapeado em NAV_ICON_BY_HREF", async () => {
    const { NAV_ICON_BY_HREF } = await import("@/components/icons/nav");
    for (const item of NAV_ITEMS) expect(NAV_ICON_BY_HREF[item.href], item.href).toBeDefined();
  });
});

describe("nav — getActiveNavItem em rotas da administração", () => {
  it("/admin/sondagens/unidades marca Unidades geotécnicas, não /admin", () => {
    expect(getActiveNavItem("/admin/sondagens/unidades")?.href).toBe("/admin/sondagens/unidades");
    expect(getActiveNavItem("/admin/usuarios/123")?.href).toBe("/admin/usuarios");
  });

  it("/admin marca a visão geral da administração (só exato)", () => {
    expect(getActiveNavItem("/admin")?.label).toBe("Visão geral da administração");
  });

  it("rota de administração fora do menu (/admin/tipos-obra) não marca /admin", () => {
    expect(getActiveNavItem("/admin/tipos-obra")).toBeNull();
  });
});

describe("nav — barra inferior no celular (T-275 M4)", () => {
  const sem = { administra: false, plataforma: false };

  it("limite é 3 destinos", () => {
    expect(MAX_DESTINOS_BARRA_INFERIOR).toBe(3);
  });

  it("apontador (1) e fiscal_usina (3) usam a barra", () => {
    expect(usaBarraInferior(menuDoPapel("apontador", sem))).toBe(true);
    expect(usaBarraInferior(menuDoPapel("fiscal_usina", sem))).toBe(true);
  });

  it("operador, leitor, gestor e administração não usam", () => {
    for (const p of ["operador", "leitor", "gestor"]) expect(usaBarraInferior(menuDoPapel(p, sem))).toBe(false);
    expect(usaBarraInferior(menuDoPapel("apontador", { administra: true, plataforma: false }))).toBe(false);
  });

  it("menu vazio não usa barra", () => {
    expect(usaBarraInferior([])).toBe(false);
  });
});
