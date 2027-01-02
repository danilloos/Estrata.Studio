import { describe, it, expect } from "vitest";
import { baseSql, corpoDaFuncao, papeisEmUso } from "@/lib/__tests__/base_sql";
import {
  ROLE_LABEL,
  USER_ROLES,
  PAPEIS_VER_RELATORIOS,
  PAPEIS_PREENCHER_FICHA,
  PAPEIS_RECEBER_REMESSA,
  PAPEIS_VALIDAR_FICHA,
  PAPEIS_VER_FICHAS,
  PAPEIS_EMITIR_FICHA_NAO_VALIDADA,
  PAPEIS_EMITIR_FICHA_REPROVADA,
} from "@/lib/admin/schema";
import { GATE_DEFAULTS } from "@/lib/gate/schema";
import { render, screen, within } from "@testing-library/react";
import AdminPermissoesPage from "../page";

describe("/admin/permissoes — Master Admin (T-209, SEC-5 regra 6)", () => {
  it("explica que o Master Admin age como administrador do cliente assumido", () => {
    render(<AdminPermissoesPage />);
    const nota = screen.getByTestId("nota-master-admin");
    expect(nota).toHaveTextContent(/age como administrador desse cliente/);
    expect(screen.getByRole("link", { name: "Master Admins" })).toHaveAttribute(
      "href",
      "/admin/master-admins",
    );
  });
});

/** `is_tenant_admin`: marca no usuário, não papel na concessão. Papel Administrador sozinho não faz o que o banco pede a ela. */
const CLIENTE = "Administrador do cliente";

/** Marca da célula: permitido = ícone com nome acessível "permitido" (equivale ao antigo ✓); negado = traço "—". */
function marca(c: HTMLElement): string {
  return within(c).queryByRole("img", { name: "permitido" }) ? "✓" : (c.textContent ?? "");
}

describe("/admin/permissoes — papéis da usina (T-250, SEC-5 regra 6)", () => {
  const colunas = () => screen.getAllByRole("columnheader").map((c) => c.textContent);

  it("mostra as colunas Fiscal da usina e Apontador", () => {
    render(<AdminPermissoesPage />);
    expect(colunas()).toEqual(expect.arrayContaining(["Fiscal da usina", "Apontador"]));
  });

  function marcas(acao: RegExp): string[] {
    const linha = screen.getByRole("row", { name: acao });
    // permitido = ícone com nome acessível "permitido" (equivale ao antigo ✓); negado = traço "—"
    return within(linha)
      .getAllByRole("cell")
      .slice(1)
      .map(marca);
  }

  it("bloquear lote segue o padrão do gate: sem exigir gestor, o operador também bloqueia", () => {
    render(<AdminPermissoesPage />);
    const operador = colunas().slice(1).indexOf(ROLE_LABEL.operador);
    expect(marcas(/^bloquear lote/i)[operador]).toBe(GATE_DEFAULTS.bloquear_lote.exigeGestor ? "—" : "✓");
  });

  it("fiscal da usina abre/fecha lote e registra saída; apontador não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const fiscal = cab.indexOf("Fiscal da usina");
    const apontador = cab.indexOf("Apontador");
    for (const acao of [/abrir e fechar lote/i, /registrar saída/i, /cadastrar caminhão/i]) {
      const m = marcas(acao);
      expect(m[fiscal]).toBe("✓");
      expect(m[apontador]).toBe("—");
    }
  });

  it("reabrir lote fechado: só admin/gestor (pode_reabrir_lote, migration 0136); fiscal não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/reabrir lote/i);
    expect(m[cab.indexOf("Gestor")]).toBe("✓");
    expect(m[cab.indexOf(ROLE_LABEL.admin)]).toBe("✓");
    expect(m[cab.indexOf("Fiscal da usina")]).toBe("—");
    expect(m[cab.indexOf("Apontador")]).toBe("—");
  });

  it("nota fiscal (0248): preço e PDF só para quem vê relatórios; o fiscal da usina lê sem preço; apontador e laboratório nada", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const permitidos = (acao: RegExp) => cab.filter((c, i) => c !== CLIENTE && marcas(acao)[i] === "✓").sort();
    const veem = PAPEIS_VER_RELATORIOS.map((p) => ROLE_LABEL[p] as string);
    expect(permitidos(/com o preço e o PDF/)).toEqual([...veem].sort());
    expect(permitidos(/número da nota fiscal/)).toEqual([...veem, ROLE_LABEL.fiscal_usina].sort());
  });

  it("apontador registra descarga; fiscal não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/registrar descarga/i);
    expect(m[cab.indexOf("Apontador")]).toBe("✓");
    expect(m[cab.indexOf("Fiscal da usina")]).toBe("—");
  });

  it("o fiscal da usina NÃO cadastra nem habilita empreiteira (DECISÃO-75): sem linha de 'rápida'; habilitar é do admin e do gestor", () => {
    render(<AdminPermissoesPage />);
    expect(screen.queryByRole("row", { name: /empreiteira rápida/i })).not.toBeInTheDocument();
    const cab = colunas().slice(1);
    const m = marcas(/habilitar empreiteira na obra/i);
    expect(m[cab.indexOf("Fiscal da usina")]).toBe("—");
    expect(m[cab.indexOf("Apontador")]).toBe("—");
    expect(m[cab.indexOf(ROLE_LABEL.admin)]).toBe("✓");
    expect(m[cab.indexOf("Gestor")]).toBe("✓");
  });

  it("Cadastrar caminhão = papéis de pode_cadastrar_caminhao()", () => {
    const lista = /pm\.role in \(([^)]*)\)/.exec(corpoDaFuncao("pode_cadastrar_caminhao", baseSql()));
    const noBanco = papeisEmUso(lista![1]);
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    for (const acao of [/cadastrar caminhão/i]) {
      const m = marcas(acao);
      const permitidos = cab.filter((c, i) => c !== CLIENTE && m[i] === "✓");
      expect([...permitidos].sort()).toEqual(
        noBanco.map((r) => ROLE_LABEL[r as keyof typeof ROLE_LABEL]).sort()
      );
    }
  });

  it("saída de carga (0138): fiscal cancela e indica destino da retida; só gestor/admin encerram a retenção", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    for (const acao of [/cancelar saída/i, /destino da carga retida/i]) {
      const m = marcas(acao);
      expect(m[cab.indexOf("Fiscal da usina")]).toBe("✓");
      expect(m[cab.indexOf("Gestor")]).toBe("✓");
      expect(m[cab.indexOf("Apontador")]).toBe("—");
      expect(m[cab.indexOf("Visualizador")]).toBe("—");
    }
    const enc = marcas(/encerrar retenção/i);
    expect(enc[cab.indexOf("Gestor")]).toBe("✓");
    expect(enc[cab.indexOf(ROLE_LABEL.admin)]).toBe("✓");
    expect(enc[cab.indexOf("Fiscal da usina")]).toBe("—");
  });

  it("T-250.5 (0141): registrar saída sem internet = fiscal/gestor/admin; resolver a pendência de conferência = só gestor/admin", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const off = marcas(/saída feita sem internet/i);
    for (const p of ["Fiscal da usina", "Gestor", ROLE_LABEL.admin]) expect(off[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Apontador", "Visualizador"]) expect(off[cab.indexOf(p)]).toBe("—");
    const res = marcas(/resolver pendência de conferência/i);
    for (const p of ["Gestor", ROLE_LABEL.admin]) expect(res[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Fiscal da usina", "Apontador", "Visualizador"]) expect(res[cab.indexOf(p)]).toBe("—");
  });

  it("T-250.6 (0143): descarga sem internet e retorno da recusada = apontador/gestor/admin; encerrar recusa e conferir = só gestor/admin; fiscal nada", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    for (const acao of [/descarga feita sem internet/i, /retorno à usina da carga recusada/i]) {
      const m = marcas(acao);
      for (const p of ["Apontador", "Gestor", ROLE_LABEL.admin]) expect(m[cab.indexOf(p)]).toBe("✓");
      for (const p of ["Fiscal da usina", "Visualizador"]) expect(m[cab.indexOf(p)]).toBe("—");
    }
    for (const acao of [/encerrar recusa na pista/i, /conferir descarga/i]) {
      const m = marcas(acao);
      for (const p of ["Gestor", ROLE_LABEL.admin]) expect(m[cab.indexOf(p)]).toBe("✓");
      for (const p of ["Apontador", "Fiscal da usina", "Visualizador"]) expect(m[cab.indexOf(p)]).toBe("—");
    }
  });

  // ADAPTADO pela 0204 (P6): o fiscal da usina passa a fechar a aplicação que ele abriu (a linha diz "quem a abriu").
  it("T-250.6b + 0204: fechar aplicação do dia = apontador/fiscal (a que abriram)/gestor/admin; ligar descarga à carga certa = gestor/admin", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const fechar = marcas(/fechar aplicação do dia/i);
    for (const p of ["Apontador", "Fiscal da usina", "Gestor", ROLE_LABEL.admin]) expect(fechar[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Visualizador", "Operador"]) expect(fechar[cab.indexOf(p)]).toBe("—");
    expect(screen.getByRole("row", { name: /fechar aplicação do dia/i })).toHaveTextContent(/quem a abriu/i);
    const ligar = marcas(/ligar descarga à carga certa/i);
    for (const p of ["Gestor", ROLE_LABEL.admin]) expect(ligar[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Apontador", "Fiscal da usina", "Visualizador"]) expect(ligar[cab.indexOf(p)]).toBe("—");
  });

  it("Ver/trocar motorista (DECISÃO-79): ver = fiscal, gestor, admin e operador; trocar = sem o operador; leitor e apontador nada", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const ver = marcas(/ver motorista/i);
    for (const p of ["Fiscal da usina", "Gestor", ROLE_LABEL.admin, "Operador"]) expect(ver[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Visualizador", "Apontador"]) expect(ver[cab.indexOf(p)]).toBe("—");
    const trocar = marcas(/trocar motorista/i);
    for (const p of ["Fiscal da usina", "Gestor", ROLE_LABEL.admin]) expect(trocar[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Apontador"]) expect(trocar[cab.indexOf(p)]).toBe("—");
  });

  it("T-272 F3 (0161, DECISÃO-112): aprovar projeto de dosagem = só o admin do cliente (gestor prepara e pede)", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/aprovar projeto de dosagem/i);
    expect(m[cab.indexOf(CLIENTE)]).toBe("✓");
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("T-272 F4 (0162, DECISÃO-108/109): reabrir ou mudar status de ficha finalizada = dono, admin e gestor; operador só lê", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/reabrir ou mudar status de ficha finalizada/i);
    for (const p of ["Gestor", ROLE_LABEL.admin]) expect(m[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("0183: apagar ficha já decidida = só o administrador do cliente", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/apagar ficha já decidida/i);
    expect(m[cab.indexOf(CLIENTE)]).toBe("✓");
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("0189: anexar foto à aplicação = quem escreve na obra em qualquer uma; apontador e fiscal só nas que registraram (dito na linha); visualizador não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/anexar foto à aplicação/i);
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("✓");
    expect(m[cab.indexOf("Visualizador")]).toBe("—");
    expect(screen.getByRole("row", { name: /anexar foto à aplicação/i })).toHaveTextContent(/só nas que registraram/i);
  });

  // ADAPTADO pela 0204 (fatia 6): o cadastro manual direto deixa de ser de operador, apontador e fiscal; eles só ENVIAM
  // (vira pendência). A linha de 0187 ("registrar aplicação") foi desdobrada em três.
  it("0204: cadastrar à mão = dono, administrador e gestor; apontador, fiscal e operador só enviam para o gestor decidir", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const direto = marcas(/cadastrar aplicação à mão/i);
    for (const p of [ROLE_LABEL.admin, "Gestor"]) expect(direto[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Apontador", "Fiscal da usina", "Visualizador"]) expect(direto[cab.indexOf(p)]).toBe("—");
    const envia = marcas(/enviar cadastro manual de aplicação/i);
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Apontador", "Fiscal da usina"]) expect(envia[cab.indexOf(p)]).toBe("✓");
    expect(envia[cab.indexOf("Visualizador")]).toBe("—");
    const decide = marcas(/decidir cadastro manual pendente/i);
    for (const p of [ROLE_LABEL.admin, "Gestor"]) expect(decide[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Apontador", "Fiscal da usina", "Visualizador"]) expect(decide[cab.indexOf(p)]).toBe("—");
  });

  it("0204: reabrir aplicação fechada (com justificativa) = dono, administrador e gestor; apontador e fiscal não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/reabrir aplicação fechada/i);
    for (const p of [ROLE_LABEL.admin, "Gestor"]) expect(m[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Apontador", "Fiscal da usina", "Visualizador"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("T-272 F10 (0165, DECISÃO-115): vincular ou desvincular equipamento em ficha finalizada = dono, admin e gestor; operador não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/vincular ou desvincular equipamento em ficha finalizada/i);
    for (const p of ["Gestor", ROLE_LABEL.admin]) expect(m[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("T-272 F7 (0163, DECISÃO-109): reabrir período de medição fechado (com justificativa) = dono, admin e gestor; operador não", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/reabrir período de medição fechado/i);
    for (const p of ["Gestor", ROLE_LABEL.admin]) expect(m[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("papéis novos não lançam ensaio", () => {
    render(<AdminPermissoesPage />);
    const cab = colunas().slice(1);
    const m = marcas(/lançar ensaio/i);
    expect(m[cab.indexOf("Fiscal da usina")]).toBe("—");
    expect(m[cab.indexOf("Apontador")]).toBe("—");
  });
});

describe("/admin/permissoes — superfícies topográficas", () => {
  it("ver as superfícies e o uso do teto (tela só de leitura) é só do administrador do cliente", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const linha = screen.getByRole("row", { name: /superfícies topográficas/i });
    const m = within(linha).getAllByRole("cell").slice(1).map(marca);
    expect(m[cab.indexOf(CLIENTE)]).toBe("✓");
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });
});

describe("/admin/permissoes — T-282", () => {
  it("a linha dos trechos homogêneos inclui confirmar a localização de um acesso; só o administrador do cliente", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const linha = screen.getByRole("row", { name: /confirmar a localização de um acesso/i });
    const m = within(linha).getAllByRole("cell").slice(1).map(marca);
    expect(m[cab.indexOf(CLIENTE)]).toBe("✓");
    for (const p of [ROLE_LABEL.admin, "Gestor", "Operador", "Visualizador", "Apontador", "Fiscal da usina"]) expect(m[cab.indexOf(p)]).toBe("—");
  });

  it("P-04: 'Ver relatórios' diz o que cobre e marca exatamente PAPEIS_VER_RELATORIOS (a mesma regra das telas e do banco)", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const linha = screen.getByRole("row", { name: /ver relatórios \(fichas de ensaio, indicadores e não conformidades\)/i });
    const m = within(linha).getAllByRole("cell").slice(1).map(marca);
    const marcados = USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓");
    expect([...marcados].sort()).toEqual([...PAPEIS_VER_RELATORIOS].sort());
    expect(m[cab.indexOf("Fiscal da usina")]).toBe("—");
    expect(m[cab.indexOf("Apontador")]).toBe("—");
  });

  it("campo: NC só vai para quem vê relatórios e escreve na obra (o visualizador não a recebe); o fiscal vê só a situação do laboratório do lote", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const marcadosDa = (nome: RegExp) => {
      const m = within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);
      return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
    };
    expect(marcadosDa(/receber uma nc como responsável ou apoio/i)).toEqual(PAPEIS_VER_RELATORIOS.filter((r) => r !== "leitor").sort());
    expect(marcadosDa(/ver só a situação do laboratório de cada lote/i)).toEqual(["fiscal_usina"]);
  });

  it("0242: só o leitor contesta a NC; quem responde é o gestor ou o administrador", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const marcadosDa = (nome: RegExp) => {
      const m = within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);
      return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
    };
    expect(marcadosDa(/contestar nc ou pedir reabertura/i)).toEqual(["leitor"]);
    expect(marcadosDa(/responder contestação/i)).toEqual(["admin", "gestor"]);
  });

  it("0180: o fator de pagamento do lote é de quem vê relatórios; a lista e o detalhe do lote só o apontador não abre", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const marcadosDa = (nome: RegExp) => {
      const m = within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);
      return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
    };
    expect(marcadosDa(/ver o fator de pagamento do lote/i)).toEqual([...PAPEIS_VER_RELATORIOS].sort());
    expect(marcadosDa(/abrir a lista e o detalhe do lote/i)).toEqual([...PAPEIS_VER_RELATORIOS, "fiscal_usina"].sort());
  });

  it("auditoria (0179): a trilha inteira é só do admin do cliente; o histórico de tarefa e de limite vale para todos os papéis que enxergam o registro", () => {
    render(<AdminPermissoesPage />);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
    const marcadosDa = (nome: RegExp) => {
      const m = within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);
      return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
    };
    expect(marcadosDa(/ler a trilha de auditoria inteira/i)).toEqual([]);
    expect(marcadosDa(/ver o histórico de uma tarefa, de um limite de aceitação ou de uma fresagem que já enxerga/i)).toEqual(USER_ROLES.filter((r) => r !== "laboratorio").sort());
  });

  it("em tela estreita avisa que a tabela rola para o lado, e a primeira coluna fica fixa", () => {
    render(<AdminPermissoesPage />);
    const dica = screen.getByText("Role a tabela para o lado para ver todos os papéis.");
    expect(dica.className).toContain("xl:hidden");
    const linha = screen.getByRole("row", { name: /validar ficha/i });
    expect(within(linha).getAllByRole("cell")[0].className).toContain("sticky");
    expect(within(linha).getAllByRole("cell")[0].className).toContain("left-0");
    expect(screen.getAllByRole("columnheader")[0].className).toContain("sticky");
  });
});

describe("/admin/permissoes — papel Laboratório (0226, SEC-5 regra 6)", () => {
  const cabecalho = () => screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
  const marcadosDa = (nome: RegExp) => {
    const cab = cabecalho();
    const m = within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);
    return USER_ROLES.filter((r) => m[cab.indexOf(ROLE_LABEL[r])] === "✓").sort();
  };

  it("mostra a coluna Laboratório", () => {
    render(<AdminPermissoesPage />);
    expect(cabecalho()).toContain("Laboratório");
  });

  it("preencher ficha e receber remessa: quem escreve na obra + laboratório (PAPEIS_PREENCHER_FICHA / PAPEIS_RECEBER_REMESSA)", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/preencher ficha de ensaio/i)).toEqual([...PAPEIS_PREENCHER_FICHA].sort());
    expect(marcadosDa(/receber envio de testemunhos/i)).toEqual([...PAPEIS_RECEBER_REMESSA].sort());
    expect(marcadosDa(/corrigir a conferência/i)).toEqual([...PAPEIS_RECEBER_REMESSA].sort());
    expect(marcadosDa(/preencher ficha de ensaio/i)).toContain("laboratorio");
  });

  it("validar ficha, reabrir ficha finalizada e despachar envio: laboratório NÃO", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/validar ficha/i)).toEqual([...PAPEIS_VALIDAR_FICHA].sort());
    expect(marcadosDa(/reabrir ou mudar status de ficha finalizada/i)).not.toContain("laboratorio");
    expect(marcadosDa(/despachar envio de testemunhos/i)).toEqual(["admin", "gestor", "operador"]);
    expect(marcadosDa(/retirar testemunho de envio/i)).toEqual(["admin", "gestor"]);
    expect(marcadosDa(/dar ciência de testemunho/i)).toEqual(["admin", "gestor"]);
    expect(marcadosDa(/ligar o usuário do laboratório/i)).toEqual([]);
  });

  it("0259: assina o laudo só operador ou laboratório; quem marca o responsável é o administrador", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/assinar o laudo da ficha/i)).toEqual(["laboratorio", "operador"]);
    expect(marcadosDa(/marcar o laboratorista responsável no cadastro/i)).toEqual([]);
  });

  it("0232: reabrir testemunho extraído é só do administrador do cliente, administrador e gestor da concessão", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/reabrir testemunho extraído/i)).toEqual(["admin", "gestor"]);
  });

  it("ver fichas de ensaio = PAPEIS_VER_FICHAS (relatórios + laboratório); ver relatórios continua sem laboratório", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/ver fichas de ensaio/i)).toEqual([...PAPEIS_VER_FICHAS].sort());
    expect(marcadosDa(/ver relatórios \(fichas de ensaio, indicadores e não conformidades\)/i)).not.toContain("laboratorio");
  });

  it("0228: PDF antes da validação = quem preenche e vê; PDF da reprovada = quem vê fichas; PDF e planilha da validada = quem vê fichas", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/pdf da ficha ainda não validada/i)).toEqual([...PAPEIS_EMITIR_FICHA_NAO_VALIDADA].sort());
    expect(marcadosDa(/pdf da ficha reprovada/i)).toEqual([...PAPEIS_EMITIR_FICHA_REPROVADA].sort());
    expect(marcadosDa(/pdf e planilha da ficha já validada/i)).toEqual([...PAPEIS_VER_FICHAS].sort());
    // leitor: só a reprovada e a validada; laboratório: as três; fiscal da usina e apontador: nenhuma
    expect(marcadosDa(/pdf da ficha ainda não validada/i)).not.toContain("leitor");
    expect(marcadosDa(/pdf da ficha reprovada/i)).toContain("leitor");
    expect(marcadosDa(/pdf da ficha reprovada/i)).toContain("laboratorio");
    for (const r of ["fiscal_usina", "apontador"]) {
      expect(marcadosDa(/pdf da ficha reprovada/i)).not.toContain(r);
      expect(marcadosDa(/pdf e planilha da ficha já validada/i)).not.toContain(r);
    }
  });

  it("escolher a mistura da ficha: quem preenche ficha, com o laboratório (0247)", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/escolher a mistura \(traço de projeto\) da ficha/i)).toEqual([...PAPEIS_PREENCHER_FICHA].sort());
  });

  it("amostra colhida (0254): o campo e o laboratório registram; decidir e cancelar é só do gestor e do administrador", () => {
    render(<AdminPermissoesPage />);
    expect(marcadosDa(/registrar amostra colhida/i)).toEqual(["admin", "apontador", "fiscal_usina", "gestor", "laboratorio", "operador"]);
    expect(marcadosDa(/decidir sobre amostra/i)).toEqual(["admin", "gestor"]);
    expect(marcadosDa(/cancelar amostra ou envio/i)).toEqual(["admin", "gestor"]);
  });

  it("laboratório só tem as linhas de testemunho, de amostra e de ficha: nenhuma outra ação aparece marcada para ele", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    const col = cab.indexOf("Laboratório");
    const linhas = screen.getAllByRole("row").slice(1);
    const comMarca = linhas
      .filter((l) => marca(within(l).getAllByRole("cell")[col + 1]) === "✓")
      .map((l) => within(l).getAllByRole("cell")[0].textContent ?? "");
    expect(comMarca.length).toBeGreaterThan(0);
    for (const acao of comMarca) expect(acao).toMatch(/ficha|receber envio de testemunhos|conferência de um testemunho|registrar amostra colhida|dados da amostra|chegada da amostra/i);
  });
});

describe("/admin/permissoes: administrador do cliente", () => {
  const cabecalho = () => screen.getAllByRole("columnheader").map((c) => c.textContent).slice(1);
  const marcas = (nome: RegExp) => within(screen.getByRole("row", { name: nome })).getAllByRole("cell").slice(1).map(marca);

  it("é a primeira coluna, faz tudo que o Administrador da concessão faz e mais o que nenhum papel faz", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    expect(cab[0]).toBe(CLIENTE);
    for (const acao of [/gerir usuários/i, /mudar o cadastro, as logos/i, /cadastrar empreiteira/i, /cadastrar e editar jazida/i, /trilha de auditoria inteira/i, /homologar fornecedor de ligante e emulsão/i, /manter a lista de cnpj aceitos/i]) {
      expect(marcas(acao)).toEqual(["✓", ...USER_ROLES.map(() => "—")]);
    }
    for (const linha of screen.getAllByRole("row").slice(1)) {
      const m = within(linha).getAllByRole("cell").slice(1).map(marca);
      if (m[cab.indexOf(ROLE_LABEL.admin)] === "✓") expect(m[0]).toBe("✓");
    }
  });

  it("um papel só administra a concessão: a coluna Proprietário não existe", () => {
    render(<AdminPermissoesPage />);
    expect(cabecalho()).toEqual([CLIENTE, "Administrador da concessão", "Gestor", "Operador", "Visualizador", "Fiscal da usina", "Apontador", "Laboratório"]);
  });

  it("monitoração do pavimento: campanha, importação e cancelamento valem para quem escreve na concessão (pode_escrever_projeto); limite é só do administrador do cliente", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    const escreve = marcas(/criar campanha de monitoração do pavimento/i);
    for (const p of [CLIENTE, ROLE_LABEL.admin, "Gestor", "Operador"]) expect(escreve[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Visualizador", "Fiscal da usina", "Apontador", "Laboratório"]) expect(escreve[cab.indexOf(p)]).toBe("—");
    expect(marcas(/limite de monitoração do pavimento/i)).toEqual(["✓", ...USER_ROLES.map(() => "—")]);
  });

  it("contratos (0270): ver e cadastrar contrato, serviço e preço = projetos_ve_preco (administrador e gestor); ligar a pessoa a uma empresa é só do administrador do cliente", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    const ve = marcas(/ver e cadastrar contratos, serviços e preços/i);
    for (const p of [CLIENTE, ROLE_LABEL.admin, "Gestor"]) expect(ve[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Fiscal da usina", "Apontador", "Laboratório"]) expect(ve[cab.indexOf(p)]).toBe("—");
    expect(marcas(/ligar a pessoa a uma empresa/i)).toEqual(["✓", ...USER_ROLES.map(() => "—")]);
  });

  it("linha nova na matriz de permissões: valor em reais da produção e da medição (0271) é do administrador e do gestor", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    const ve = marcas(/ver e informar valor em reais da produção e da medição/i);
    for (const p of [CLIENTE, ROLE_LABEL.admin, "Gestor"]) expect(ve[cab.indexOf(p)]).toBe("✓");
    for (const p of ["Operador", "Visualizador", "Fiscal da usina", "Apontador", "Laboratório"]) expect(ve[cab.indexOf(p)]).toBe("—");
  });

  it("equipamento, laboratório, tanque e ajuste de RAP: gestor e administrador; operador não", () => {
    render(<AdminPermissoesPage />);
    const cab = cabecalho();
    for (const acao of [/cadastrar e editar equipamento e laboratório/i, /cadastrar tanque de ligante/i]) {
      const m = marcas(acao);
      for (const p of [CLIENTE, ROLE_LABEL.admin, "Gestor"]) expect(m[cab.indexOf(p)]).toBe("✓");
      for (const p of ["Operador", "Visualizador", "Laboratório"]) expect(m[cab.indexOf(p)]).toBe("—");
    }
  });
});
