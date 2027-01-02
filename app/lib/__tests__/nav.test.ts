import { describe, it, expect } from "vitest";
import {
  NAV_GROUP_ORDER,
  NAV_GROUP_LABEL,
  NAV_ITEMS,
  getActiveNavItem,
  menuDoPapel,
  papelDoMenu,
  telaDeEntrada,
  acessoAdminDoMenu,
  usaBarraInferior,
  MAX_DESTINOS_BARRA_INFERIOR,
} from "@/lib/nav";
import { USER_ROLES, papelVeFichas, papelVeRelatorios } from "@/lib/admin/schema";

/** Rótulos do menu de um papel, por grupo, na ordem em que aparecem. */
function rotulos(papel: string | null | undefined) {
  return menuDoPapel(papel).map((g) => [g.label, g.items.map((i) => i.label)]);
}

const TODOS = [
  ["Acompanhar", ["Visão geral", "Indicadores", "Mapas"]],
  ["Fazer agora", ["Tarefas", "Não conformidades"]],
  ["Usina", ["Notas fiscais", "Usinagem", "Saídas de carga", "Ligantes", "Pilhas de RAP", "Densidades"]],
  ["Pista", ["Fresagem", "Descarga", "Aplicação", "Produção"]],
  [
    "Laboratório",
    ["Fichas de ensaio", "Recebimento de testemunhos", "Amostras", "Etiquetas", "Ensaios", "Estudos e dosagem", "Dimensionamento"],
  ],
  ["Acervo", ["Jazidas e pedreiras", "Sondagens", "Monitoração do pavimento", "Cadastro rodoviário", "Perfil da rodovia"]],
  [
    "Cadastros",
    ["Usinas", "Empreiteiras", "Caminhões", "Fornecedores", "Laboratórios", "Equipamentos", "Contratos"],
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

  it("34 itens da operação, com as rotas de hoje e sem Pendências, Controle Tecnológico nem Concreto moldado (vive em Fichas)", () => {
    expect(NAV_ITEMS.filter((i) => !i.href.startsWith("/admin"))).toHaveLength(34);
    expect(NAV_ITEMS.map((i) => i.href)).not.toContain("/concreto");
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

  it("Monitoração do pavimento: grupo Acervo, gestor, operador e leitor; apontador e fiscal não", () => {
    const item = NAV_ITEMS.find((i) => i.href === "/pavimento")!;
    expect(item.label).toBe("Monitoração do pavimento");
    expect(item.group).toBe("acervo");
    expect([...item.papeis].sort()).toEqual(["admin", "gestor", "leitor", "operador"]);
    expect(getActiveNavItem("/pavimento/abc/importar")?.href).toBe("/pavimento");
    expect(getActiveNavItem("/pavimento/limites")?.href).toBe("/pavimento");
  });

  it("gestor e administrador da concessão veem os 34 itens", () => {
    for (const papel of ["gestor", "admin"]) {
      expect(rotulos(papel)).toEqual(TODOS);
    }
  });

  it("apontador: Descarga e Amostras", () => {
    expect(rotulos("apontador")).toEqual([["Pista", ["Descarga"]], ["Laboratório", ["Amostras"]]]);
  });

  it("fiscal_usina: Usinagem, Saídas de carga, Ligantes, Amostras e Caminhões", () => {
    expect(rotulos("fiscal_usina")).toEqual([
      ["Usina", ["Usinagem", "Saídas de carga", "Ligantes"]],
      ["Laboratório", ["Amostras"]],
      ["Cadastros", ["Caminhões"]],
    ]);
  });

  it("operador: Fazer agora, Usina, Pista, Laboratório e Acervo (22 itens); saída e descarga ele faz pelo lote", () => {
    const menu = rotulos("operador");
    expect(menu.map(([g]) => g)).toEqual([
      "Fazer agora",
      "Usina",
      "Pista",
      "Laboratório",
      "Acervo",
    ]);
    expect(menu).toEqual(
      TODOS.filter(([g]) => menu.some(([m]) => m === g)).map(([g, itens]) => [g, (itens as string[]).filter((i) => i !== "Saídas de carga" && i !== "Descarga")]),
    );
    expect(menuDoPapel("operador").flatMap((g) => g.items)).toHaveLength(22);
  });

  it("leitor: Acompanhar, Fazer agora (só Não conformidades), Usina (só Ligantes), Laboratório e Acervo (15 itens)", () => {
    const menu = rotulos("leitor");
    expect(menu.map(([g]) => g)).toEqual(["Acompanhar", "Fazer agora", "Usina", "Laboratório", "Acervo"]);
    // Tudo dos grupos, menos o catálogo de etiquetas (quem consulta não imprime), o recebimento de testemunhos (0245), que é de quem escreve na concessão e do laboratório,
    // e a usina inteira, de onde o leitor só consulta a conta de ligante.
    const SO: Record<string, string> = { Usina: "Ligantes", "Fazer agora": "Não conformidades" };
    const doLeitor = (g: string, itens: string | string[]) =>
      !Array.isArray(itens) ? itens : SO[g] ? itens.filter((i) => i === SO[g]) : itens.filter((i) => i !== "Recebimento de testemunhos" && i !== "Etiquetas");
    expect(menu).toEqual(TODOS.filter(([g]) => menu.some(([m]) => m === g)).map(([g, itens]) => [g, doLeitor(g as string, itens as string[])]));
    expect(menuDoPapel("leitor").flatMap((g) => g.items)).toHaveLength(15);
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
        // 0227: o item marcado `fichas` também abre para quem vê fichas (o laboratório).
        const abre = papelVeRelatorios(papel) || (item.fichas === true && papelVeFichas(papel));
        expect(hrefs.includes(item.href)).toBe(item.papeis.includes(papel) && abre);
      }
    }
  });

  it("nenhum item de relatório lista fiscal_usina ou apontador; só o item `fichas` lista o laboratório", () => {
    for (const item of NAV_ITEMS.filter((i) => i.relatorio)) {
      expect(item.papeis.every((p) => papelVeRelatorios(p) || (item.fichas === true && papelVeFichas(p)))).toBe(true);
    }
    expect(NAV_ITEMS.filter((i) => i.fichas).map((i) => i.href)).toEqual(["/fichas"]);
  });
});

describe("nav — papel laboratório (0227): Fichas de ensaio (o concreto moldado vive dentro dela)", () => {
  it("só Fichas de ensaio, Recebimento de testemunhos e Amostras aparecem para o laboratório, no grupo Laboratório", () => {
    const menu = menuDoPapel("laboratorio");
    expect(menu.map((g) => [g.key, g.items.map((i) => i.href)])).toEqual([["laboratorio", ["/fichas", "/recebimento", "/amostras"]]]);
  });

  it("nenhum outro item de cadastro, mapa, administração nem NC para o laboratório", () => {
    const hrefs = menuDoPapel("laboratorio", { administra: false, plataforma: false }).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toEqual(["/fichas", "/recebimento", "/amostras"]);
  });

  it("Indicadores e Não conformidades continuam fora do menu do laboratório", () => {
    for (const href of ["/qualidade", "/nc"]) {
      expect(NAV_ITEMS.find((i) => i.href === href)?.fichas).toBeUndefined();
      expect(NAV_ITEMS.find((i) => i.href === href)?.papeis).not.toContain("laboratorio");
    }
  });

  it("o visualizador não recebe testemunho: o item não aparece para ele", () => {
    expect(NAV_ITEMS.find((i) => i.href === "/recebimento")?.papeis).not.toContain("leitor");
    expect(getActiveNavItem("/recebimento/abc")?.href).toBe("/recebimento");
  });

  it("operador e leitor: o menu perde o item Concreto moldado", () => {
    for (const papel of ["operador", "leitor"]) expect(menuDoPapel(papel).flatMap((g) => g.items.map((i) => i.href)), papel).not.toContain("/concreto");
  });
});

describe("nav — Contratos (0270): quem vê preço em alguma concessão ou tem empresa ligada", () => {
  const temContratos = (papel: string | null, acesso?: { administra: boolean; plataforma: boolean; contratos?: boolean }) =>
    menuDoPapel(papel, acesso).some((g) => g.items.some((i) => i.href === "/contratos"));

  it("quem não vê preço nem tem empresa não recebe o item de menu", () => {
    for (const papel of ["operador", "leitor", "laboratorio", "fiscal_usina", "apontador", null]) {
      expect(temContratos(papel), String(papel)).toBe(false);
      expect(temContratos(papel, { administra: false, plataforma: false, contratos: false }), String(papel)).toBe(false);
    }
  });

  it("administrador e gestor recebem o item", () => {
    expect(temContratos("admin")).toBe(true);
    expect(temContratos("gestor")).toBe(true);
  });

  it("quem tem empresa ligada recebe o item, seja qual for o papel", () => {
    for (const papel of ["operador", "leitor", "laboratorio", "fiscal_usina", "apontador", null]) {
      expect(temContratos(papel, { administra: false, plataforma: false, contratos: true }), String(papel)).toBe(true);
    }
  });

  it("as rotas de contrato marcam o item ativo", () => {
    expect(getActiveNavItem("/contratos")?.label).toBe("Contratos");
    expect(getActiveNavItem("/contratos/abc")?.href).toBe("/contratos");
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

  it("/concreto e /concreto/<id> (moldagens, dentro de Fichas) marcam Fichas de ensaio, no grupo Laboratório", () => {
    for (const rota of ["/concreto", "/concreto/abc-123"]) {
      expect(getActiveNavItem(rota)?.href, rota).toBe("/fichas");
      expect(getActiveNavItem(rota)?.group, rota).toBe("laboratorio");
    }
    expect(getActiveNavItem("/concretox")).toBeNull();
  });

  it("/pendencias (fora do menu) não marca nada", () => {
    expect(getActiveNavItem("/pendencias")).toBeNull();
  });

  it("rota fora do menu não marca nada", () => {
    expect(getActiveNavItem("/obras")).toBeNull();
  });
});

describe("nav — telaDeEntrada", () => {
  it("apontador entra em Descarga, fiscal da usina em Saídas de carga, os outros na Visão geral", () => {
    expect(telaDeEntrada("apontador")).toBe("/descarga");
    expect(telaDeEntrada("fiscal_usina")).toBe("/saidas");
    for (const p of ["admin", "gestor", "operador", "leitor", "laboratorio", null, undefined, "toString"]) expect(telaDeEntrada(p), String(p)).toBe("/home");
  });

  it("a tela de entrada está no menu de quem entra nela", () => {
    for (const p of ["apontador", "fiscal_usina"]) expect(menuDoPapel(p).flatMap((g) => g.items.map((i) => i.href))).toContain(telaDeEntrada(p));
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
  ["Implantação", ["Visão geral da administração", "Minha empresa", "Implantação", "Projetos", "Lotes", "Obras", "Trechos homogêneos", "Superfícies topográficas"]],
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
    expect(completo("apontador", sem)).toEqual(rotulos("apontador"));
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

  it("limite é 5 destinos", () => {
    expect(MAX_DESTINOS_BARRA_INFERIOR).toBe(5);
  });

  it("apontador (2) e fiscal_usina (5) usam a barra", () => {
    expect(usaBarraInferior(menuDoPapel("apontador", sem))).toBe(true);
    expect(usaBarraInferior(menuDoPapel("fiscal_usina", sem))).toBe(true);
  });

  it("operador, leitor, gestor e administração não usam", () => {
    for (const p of ["operador", "leitor", "gestor"]) expect(usaBarraInferior(menuDoPapel(p, sem))).toBe(false);
    expect(usaBarraInferior(menuDoPapel("apontador", { administra: true, plataforma: false }))).toBe(false);
  });

  // B4 (0227): o laboratório tem poucos destinos (Fichas de ensaio, Recebimento de testemunhos e Amostras); o menu curto usa a barra inferior no celular.
  it("laboratório: três destinos e usa a barra inferior", () => {
    const menu = menuDoPapel("laboratorio", sem);
    expect(menu.flatMap((g) => g.items.map((i) => i.href))).toEqual(["/fichas", "/recebimento", "/amostras"]);
    expect(usaBarraInferior(menu)).toBe(true);
  });

  it("menu vazio não usa barra", () => {
    expect(usaBarraInferior([])).toBe(false);
  });
});
