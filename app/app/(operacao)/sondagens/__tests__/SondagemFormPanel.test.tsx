import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { SondagemFormPanel } from "../SondagemFormPanel";
import { DETALHE } from "./fixtures";

const h = vi.hoisted(() => ({
  criar: vi.fn(),
  salvar: vi.fn(),
  camadas: vi.fn(),
  spt: vi.fn(),
  na: vi.fn(),
  manobras: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("../actions", () => ({
  criarSondagemAction: (input: unknown) => h.criar(input),
  salvarSondagemAction: (id: string, input: unknown) => h.salvar(id, input),
  salvarCamadasAction: (id: string, input: unknown) => h.camadas(id, input),
  salvarSptAction: (id: string, input: unknown) => h.spt(id, input),
  salvarNaAction: (id: string, input: unknown) => h.na(id, input),
  salvarManobrasAction: (id: string, input: unknown) => h.manobras(id, input),
  salvarDcpAction: async () => ({ ok: true }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: h.refresh, push: vi.fn() }),
}));

const UNIDADES = [
  { id: "11111111-1111-4111-8111-111111111111", codigo: "aterro", nome: "Aterro", ordem: 2, grupo: "aterro", cor_hex: "#a0a0a0", hachura: null },
];

function renderAberto() {
  return render(<SondagemFormPanel defaultOpen unidades={UNIDADES} sondagens={[]} />);
}

/** Radix Tabs ativa a aba no mousedown (não no click) — mesmo motivo do FE02. */
function abrirAba(nome: RegExp) {
  fireEvent.mouseDown(screen.getByRole("tab", { name: nome }));
}

function preencherMinimo() {
  fireEvent.change(screen.getByLabelText(/^Código/), { target: { value: "SP-01" } });
  fireEvent.change(screen.getByLabelText(/^Prof\. final/), { target: { value: "12,45" } });
  fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-116/BA" } });
  fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "56+300" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.criar.mockResolvedValue({ ok: true, id: "s-1", avisos: [] });
  h.salvar.mockResolvedValue({ ok: true, id: "s-1", avisos: [] });
  for (const f of [h.camadas, h.spt, h.na, h.manobras]) f.mockResolvedValue({ ok: true, id: "s-1" });
});

describe("SondagemFormPanel — atalho Gerenciar unidades (T-193)", () => {
  it("admin vê o link para /admin/sondagens/unidades na aba Camadas", () => {
    render(<SondagemFormPanel defaultOpen unidades={UNIDADES} sondagens={[]} podeGerenciarUnidades />);
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar camada|\+ Camada|Camada/i }));
    expect(screen.getByRole("link", { name: "Gerenciar unidades" })).toHaveAttribute("href", "/admin/sondagens/unidades");
  });

  it("sem a permissão (padrão) o link não aparece", () => {
    renderAberto();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar camada|\+ Camada|Camada/i }));
    expect(screen.queryByRole("link", { name: "Gerenciar unidades" })).not.toBeInTheDocument();
  });
});

describe("SondagemFormPanel — abas por tipo", () => {
  it("pavimento não tem aba SPT; trocar para SPT faz a aba aparecer", () => {
    renderAberto();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    expect(screen.queryByRole("tab", { name: /^SPT/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Camadas/ })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "spt" } });
    expect(screen.getByRole("tab", { name: /^SPT/ })).toBeInTheDocument();
  });

  it("rotativa mostra Manobras e não SPT", () => {
    renderAberto();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "rotativa" } });
    expect(screen.getByRole("tab", { name: /^Manobras/ })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /^SPT/ })).not.toBeInTheDocument();
  });
});

describe("SondagemFormPanel — SPT", () => {
  it("N-SPT ao vivo = g2 + g3 com penetrações de 15 cm; penetração parcial mostra —", () => {
    renderAberto();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "spt" } });
    abrirAba(/^SPT/);
    fireEvent.click(screen.getByRole("button", { name: /\+ metro/ }));

    fireEvent.change(screen.getByLabelText("Linha 1: golpes do 2º segmento"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Linha 1: golpes do 3º segmento"), { target: { value: "5" } });
    expect(screen.getByTestId("spt-nspt-0")).toHaveTextContent("9");

    fireEvent.change(screen.getByLabelText("Linha 1: penetração do 3º segmento (cm)"), { target: { value: "12" } });
    expect(screen.getByTestId("spt-nspt-0")).toHaveTextContent("—");
  });

  it("nova linha sugere o metro seguinte", () => {
    renderAberto();
    abrirAba(/^SPT/);
    fireEvent.click(screen.getByRole("button", { name: /\+ metro/ }));
    fireEvent.click(screen.getByRole("button", { name: /\+ metro/ }));
    expect(screen.getByLabelText("Linha 1: profundidade (m)")).toHaveValue("1");
    expect(screen.getByLabelText("Linha 2: profundidade (m)")).toHaveValue("2");
  });
});

describe("SondagemFormPanel — camadas", () => {
  it("+ camada começa onde a anterior terminou", () => {
    renderAberto();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    expect(screen.getByLabelText("Camada 1: de (m)")).toHaveValue("0");
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "1,20" } });
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    expect(screen.getByLabelText("Camada 2: de (m)")).toHaveValue("1,20");
  });

  it("unidade lista o catálogo da concessão", () => {
    renderAberto();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    const select = screen.getByLabelText("Camada 1: unidade geotécnica");
    expect(within(select).getByRole("option", { name: "Aterro" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "Não classificada" })).toBeInTheDocument();
  });
});

describe("SondagemFormPanel — material da camada", () => {
  it("escolhe na lista; Outro pede o texto e o tipo", () => {
    renderAberto();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    expect(screen.getByTestId("local-pavimento")).toHaveTextContent("Para conferir a janela");
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    const material = screen.getByLabelText("Camada 1: material");
    expect(within(material).getByRole("option", { name: "Brita graduada" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Camada 1: qual material")).not.toBeInTheDocument();
    fireEvent.change(material, { target: { value: "outro" } });
    fireEvent.change(screen.getByLabelText("Camada 1: qual material"), { target: { value: "Escória" } });
    expect(screen.getByLabelText("Camada 1: tipo do material")).toBeInTheDocument();
    fireEvent.change(material, { target: { value: "" } });
    expect(within(material).getByRole("option", { name: "Escória (fora da lista)" })).toBeInTheDocument();
  });
});

describe("SondagemFormPanel — localização", () => {
  it("modo UTM troca os campos do km pelos da coordenada", () => {
    renderAberto();
    expect(screen.getByLabelText(/^Km/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "UTM" }));
    expect(screen.getByLabelText(/^E \(m\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Datum/)).toBeInTheDocument();
  });
});

describe("SondagemFormPanel — salvar", () => {
  it("cria a sondagem e grava as filhas com o id devolvido", async () => {
    renderAberto();
    preencherMinimo();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "12,45" } });
    fireEvent.change(screen.getByLabelText("Camada 1: descrição"), { target: { value: "Argila siltosa" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));

    await waitFor(() => expect(h.camadas).toHaveBeenCalled());
    expect(h.criar).toHaveBeenCalledWith(
      expect.objectContaining({
        codigo: "SP-01",
        tipo: "spt",
        prof_final_m: "12,45",
        posicao: { modo: "km", rodovia: "BR-116/BA", km: "56+300", lado: "", afastamento_m: "" },
      })
    );
    expect(h.camadas).toHaveBeenCalledWith("s-1", [
      expect.objectContaining({ prof_de_m: "0", prof_ate_m: "12,45", descricao: "Argila siltosa", lente: false }),
    ]);
    // Filha sem linha não vira chamada (sondagem nova não tem o que substituir).
    expect(h.spt).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("SP-01");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("erro de campo na posição marca a aba Localização e aparece no input", async () => {
    h.criar.mockResolvedValue({
      ok: false,
      error: "Não há malha cadastrada neste intervalo",
      fieldErrors: { "posicao.km": "Não há malha cadastrada neste intervalo" },
    });
    renderAberto();
    preencherMinimo();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));

    const aba = await screen.findByRole("tab", { name: /^Localização.*com erro/ });
    expect(aba).toHaveAttribute("data-state", "active");
    expect(screen.getByLabelText(/^Km/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByText("Não há malha cadastrada neste intervalo").length).toBeGreaterThan(0);
    expect(h.camadas).not.toHaveBeenCalled();
  });

  it("erro numa filha ativa a aba dela e o próximo salvar atualiza em vez de criar de novo", async () => {
    h.camadas.mockResolvedValueOnce({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { "0.descricao": "Descreva a camada" },
    });
    renderAberto();
    preencherMinimo();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "12,45" } });
    abrirAba(/^Localização/);
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));

    const aba = await screen.findByRole("tab", { name: /^Camadas.*com erro/ });
    expect(aba).toHaveAttribute("data-state", "active");
    expect(screen.getByLabelText("Camada 1: descrição")).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(screen.getByLabelText("Camada 1: descrição"), { target: { value: "Areia fina" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledWith("s-1", expect.anything()));
    expect(h.criar).toHaveBeenCalledTimes(1);
  });

  it("avisos da action continuam visíveis depois de salvar", async () => {
    h.criar.mockResolvedValue({
      ok: true,
      id: "s-1",
      avisos: ["Furo a mais de 1 km da malha: fica fora do perfil longitudinal."],
    });
    renderAberto();
    preencherMinimo();
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    expect(await screen.findByText(/fica fora do perfil longitudinal/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("SP-01");
  });
});

describe("SondagemFormPanel — catálogo de unidades ainda vazio (R12)", () => {
  it("aba Camadas explica que o catálogo nasce no primeiro furo; com catálogo, sem nota", () => {
    const { unmount } = render(<SondagemFormPanel defaultOpen unidades={[]} sondagens={[]} />);
    abrirAba(/^Camadas/);
    expect(screen.getByText(/catálogo-padrão de unidades geotécnicas é criado quando a primeira sondagem for salva/)).toBeInTheDocument();
    unmount();

    renderAberto();
    abrirAba(/^Camadas/);
    expect(screen.queryByText(/catálogo-padrão de unidades geotécnicas/)).toBeNull();
  });

  it("depois do primeiro cadastro a página é atualizada para carregar as unidades", async () => {
    render(<SondagemFormPanel defaultOpen unidades={[]} sondagens={[]} />);
    preencherMinimo();
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await screen.findByRole("status");
    expect(h.refresh).toHaveBeenCalled();
  });
});

describe("SondagemFormPanel — troca de tipo", () => {
  it("equipamento digitado não vai para pavimento, mas volta ao trocar de novo para SPT", async () => {
    renderAberto();
    preencherMinimo();
    abrirAba(/^Execução/);
    fireEvent.change(screen.getByLabelText(/^Martelo/), { target: { value: "65" } });
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    expect(screen.queryByLabelText(/^Martelo/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(h.criar.mock.calls[0][0]).toMatchObject({ tipo: "pavimento", martelo_kg: "" });
  });

  it("ao voltar para SPT o valor digitado continua no campo", () => {
    renderAberto();
    abrirAba(/^Execução/);
    fireEvent.change(screen.getByLabelText(/^Martelo/), { target: { value: "65" } });
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "spt" } });
    abrirAba(/^Execução/);
    expect(screen.getByLabelText(/^Martelo/)).toHaveValue("65");
  });
});

describe("SondagemFormPanel — reabrir depois de falha parcial", () => {
  it("Nova sondagem recomeça limpa e cria outro furo", async () => {
    h.camadas.mockResolvedValueOnce({ ok: false, error: "Verifique os campos.", fieldErrors: { "0.descricao": "Descreva a camada" } });
    render(<SondagemFormPanel unidades={UNIDADES} sondagens={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova sondagem" }));
    preencherMinimo();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "12,45" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await screen.findByRole("tab", { name: /^Camadas.*com erro/ });

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Nova sondagem" }));
    expect(screen.getByLabelText(/^Código/)).toHaveValue("");
    expect(screen.queryByText(/Sondagem gravada, mas/)).toBeNull();

    fireEvent.change(screen.getByLabelText(/^Código/), { target: { value: "SP-02" } });
    fireEvent.change(screen.getByLabelText(/^Prof\. final/), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-116/BA" } });
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "57+000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalledTimes(2));
    expect(h.salvar).not.toHaveBeenCalled();
  });
});

describe("SondagemFormPanel — modo edição", () => {
  const ORIGENS = [
    { id: DETALHE.id, codigo: "SP-07" },
    { id: "88888888-8888-4888-8888-888888888888", codigo: "SP-06" },
  ];

  function renderEdicao() {
    return render(<SondagemFormPanel defaultOpen sondagem={DETALHE} unidades={UNIDADES} sondagens={ORIGENS} />);
  }

  it("abre preenchido com o furo, título e botão de edição", () => {
    renderEdicao();
    expect(screen.getByText("Editar sondagem")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Código/)).toHaveValue("SP-07");
    expect(screen.getByLabelText(/^Prof\. final/)).toHaveValue("12,45");
    expect(screen.getByLabelText(/^Km/)).toHaveValue("56+300");
    expect(screen.getByRole("button", { name: "Salvar alterações" })).toBeInTheDocument();
  });

  it("furo conferido avisa antes de salvar que volta a rascunho", () => {
    renderEdicao();
    expect(screen.getByText(/Salvar alterações devolve a sondagem a rascunho/)).toBeInTheDocument();
  });

  it("o próprio furo não é candidato a furo de origem", () => {
    renderEdicao();
    abrirAba(/^Execução/);
    const select = screen.getByLabelText(/^Furo de origem/);
    expect(within(select).queryByRole("option", { name: "SP-07" })).toBeNull();
    expect(within(select).getByRole("option", { name: "SP-06" })).toBeInTheDocument();
  });

  it("salva pelo id, substitui todas as listas do tipo e mostra o aviso de volta a rascunho", async () => {
    h.salvar.mockResolvedValue({ ok: true, id: DETALHE.id, avisos: ["Sondagem voltou a rascunho: confira novamente."] });
    renderEdicao();
    fireEvent.change(screen.getByLabelText(/^Prof\. final/), { target: { value: "12,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(h.na).toHaveBeenCalled());
    expect(h.criar).not.toHaveBeenCalled();
    expect(h.salvar).toHaveBeenCalledWith(DETALHE.id, expect.objectContaining({ codigo: "SP-07", prof_final_m: "12,50" }));
    expect(h.camadas).toHaveBeenCalledWith(DETALHE.id, expect.arrayContaining([expect.objectContaining({ descricao: "Aterro argiloso", hrb: "A-7-6" })]));
    expect(h.spt).toHaveBeenCalledWith(DETALHE.id, expect.any(Array));
    expect(h.manobras).not.toHaveBeenCalled(); // SPT não tem aba Manobras
    expect(await screen.findByText("Sondagem voltou a rascunho: confira novamente.")).toBeInTheDocument();
    // Continua preenchido com o que foi salvo.
    expect(screen.getByLabelText(/^Prof\. final/)).toHaveValue("12,50");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("aba Anexos aponta para o painel de anexos do detalhe", () => {
    renderEdicao();
    abrirAba(/^Anexos/);
    expect(screen.getByRole("link", { name: /painel Anexos/ })).toHaveAttribute("href", `/sondagens/${DETALHE.id}#anexos-titulo`);
  });
});

describe("SondagemFormPanel — troca de tipo que deixaria filhas órfãs (R17)", () => {
  const MSG_SPT = "Este furo tem 2 cravações SPT gravadas. Apague-as antes de mudar o tipo para Trado.";
  const renderEdicao = () => render(<SondagemFormPanel defaultOpen sondagem={DETALHE} unidades={UNIDADES} sondagens={[]} />);
  const salvarBtn = () => screen.getByRole("button", { name: "Salvar alterações" });
  const trocarTipo = (v: string) => fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: v } });

  it("tipo sem a aba SPT, com cravações gravadas: explica inline e desabilita Salvar; voltar limpa", () => {
    renderEdicao();
    trocarTipo("trado");
    expect(screen.getByText(MSG_SPT)).toBeInTheDocument();
    expect(salvarBtn()).toBeDisabled();
    trocarTipo("spt");
    expect(screen.queryByText(/Apague-as antes/)).toBeNull();
    expect(salvarBtn()).toBeEnabled();
  });

  it("nomeia todas as listas que somem (SPT e nível d'água ao ir para pavimento)", () => {
    renderEdicao();
    trocarTipo("pavimento");
    expect(
      screen.getByText(
        "Este furo tem 2 cravações SPT gravadas e 1 leitura de nível d'água gravada. Apague-as antes de mudar o tipo para Sondagem de pavimento."
      )
    ).toBeInTheDocument();
    expect(salvarBtn()).toBeDisabled();
  });

  it("tipo que mantém as listas gravadas não bloqueia, e o cadastro nunca bloqueia", () => {
    renderEdicao();
    trocarTipo("mista");
    expect(salvarBtn()).toBeEnabled();
    cleanup();
    renderAberto();
    trocarTipo("trado");
    expect(screen.getByRole("button", { name: "Salvar sondagem" })).toBeEnabled();
  });

  it("lista esvaziada no mesmo salvamento: as listas que somem são gravadas (vazias) ANTES do furo", async () => {
    const ordem: string[] = [];
    h.spt.mockImplementation(async (_id: string, l: unknown[]) => {
      ordem.push(`spt:${l.length}`);
      return { ok: true, id: DETALHE.id };
    });
    h.salvar.mockImplementation(async () => {
      ordem.push("furo");
      return { ok: true, id: DETALHE.id, avisos: [] };
    });
    h.camadas.mockImplementation(async () => (ordem.push("camadas"), { ok: true, id: DETALHE.id }));
    h.na.mockImplementation(async () => (ordem.push("na"), { ok: true, id: DETALHE.id }));

    renderEdicao();
    abrirAba(/^SPT/);
    for (let n = DETALHE.spt.length; n > 0; n--) fireEvent.click(screen.getAllByRole("button", { name: /^Remover/ })[0]);
    trocarTipo("trado");
    expect(screen.queryByText(/Apague-as antes/)).toBeNull();
    fireEvent.click(salvarBtn());

    await waitFor(() => expect(h.na).toHaveBeenCalled());
    expect(ordem.slice(0, 2)).toEqual(["spt:0", "furo"]);
    expect(ordem).toContain("camadas");
    expect(h.salvar).toHaveBeenCalledWith(DETALHE.id, expect.objectContaining({ tipo: "trado" }));
    expect(h.spt).toHaveBeenCalledTimes(1); // trado não tem aba SPT: não é regravada depois do furo
  });

  it("se esvaziar a lista que some falha, o furo não é atualizado", async () => {
    h.spt.mockResolvedValue({ ok: false, error: "Acesso negado." });
    renderEdicao();
    abrirAba(/^SPT/);
    for (let n = DETALHE.spt.length; n > 0; n--) fireEvent.click(screen.getAllByRole("button", { name: /^Remover/ })[0]);
    trocarTipo("trado");
    fireEvent.click(salvarBtn());
    expect(await screen.findByRole("alert")).toHaveTextContent(/Acesso negado/);
    expect(h.salvar).not.toHaveBeenCalled();
  });
});

describe("SondagemFormPanel — escrita recusada pela RLS", () => {
  it("mostra a mensagem do servidor no rodapé, não uma falha genérica", async () => {
    h.salvar.mockResolvedValue({ ok: false, error: "Acesso negado." });
    render(<SondagemFormPanel defaultOpen sondagem={DETALHE} unidades={UNIDADES} sondagens={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso negado.");
    expect(screen.queryByText("Falha ao salvar.")).toBeNull();
    expect(h.spt).not.toHaveBeenCalled();
  });
});

describe("SondagemFormPanel — aba Anexos no cadastro", () => {
  it("explica que anexos (até 9,5 MB) entram no detalhe depois de salvar", () => {
    renderAberto();
    abrirAba(/^Anexos/);
    expect(screen.getByText(/detalhe da sondagem, depois de salvar/)).toHaveTextContent(/até 9,5 MB/);
  });
});

describe("SondagemFormPanel — testemunho", () => {
  const LIVRES = ["CP-0007", "CP-0008"];
  const GERAR = "Gerar código pelo sistema";

  function renderTestemunho() {
    render(<SondagemFormPanel defaultOpen unidades={UNIDADES} sondagens={[]} codigosReservados={LIVRES} />);
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "testemunho" } });
  }
  function preencherTestemunho() {
    fireEvent.change(screen.getByLabelText(/^Prof\. final/), { target: { value: "0,3" } });
    fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-116/BA" } });
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "56+300" } });
  }

  it("tipo testemunho troca o código livre por uma escolha entre os reservados e 'Gerar código pelo sistema'", () => {
    renderTestemunho();
    const escolha = screen.getByLabelText(/^Código/);
    expect(escolha.tagName).toBe("SELECT");
    const nomes = within(escolha).getAllByRole("option").map((o) => o.textContent);
    expect(nomes).toEqual([GERAR, "CP-0007", "CP-0008"]);
    expect(escolha).toHaveValue("");
  });

  it("outros tipos seguem com o código digitado", () => {
    render(<SondagemFormPanel defaultOpen unidades={UNIDADES} sondagens={[]} codigosReservados={LIVRES} />);
    expect(screen.getByLabelText(/^Código/).tagName).toBe("INPUT");
  });

  it("escolhe o código reservado e grava o local da pista; mostra o código que o servidor devolveu", async () => {
    h.criar.mockResolvedValue({ ok: true, id: "s-1", codigo: "CP-0007", avisos: [] });
    renderTestemunho();
    fireEvent.change(screen.getByLabelText(/^Código/), { target: { value: "CP-0007" } });
    preencherTestemunho();
    fireEvent.change(screen.getByLabelText("Via"), { target: { value: "principal" } });
    fireEvent.change(screen.getByLabelText("Pista"), { target: { value: "dupla" } });
    fireEvent.change(screen.getByLabelText("Faixa"), { target: { value: "faixa_1" } });
    fireEvent.change(screen.getByLabelText("Sentido"), { target: { value: "crescente" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));

    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(h.criar).toHaveBeenCalledWith(
      expect.objectContaining({
        codigo: "CP-0007", tipo: "testemunho",
        pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente",
      })
    );
    expect(await screen.findByRole("status")).toHaveTextContent("CP-0007");
  });

  it("sem escolher código: manda vazio e mostra o código gerado pelo banco, não o digitado", async () => {
    h.criar.mockResolvedValue({ ok: true, id: "s-1", codigo: "CP-0042", avisos: [] });
    renderTestemunho();
    preencherTestemunho();
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(h.criar).toHaveBeenCalledWith(expect.objectContaining({ codigo: "" }));
    expect(await screen.findByRole("status")).toHaveTextContent("CP-0042");
  });

  it("os campos do local só aparecem no testemunho", () => {
    render(<SondagemFormPanel defaultOpen unidades={UNIDADES} sondagens={[]} codigosReservados={LIVRES} />);
    expect(screen.queryByLabelText("Faixa")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "testemunho" } });
    expect(screen.getByLabelText("Faixa")).toBeInTheDocument();
  });

  it("edição: camada nova passa a ter o id gravado, e a segunda correção não a trata como outra camada", async () => {
    const sondagem = { ...DETALHE, codigo: "CP-0007", tipo: "testemunho" as const, spt: [], na: [], camadas: [], dados: { ...DETALHE.dados, codigo: "CP-0007", tipo: "testemunho" } };
    h.camadas.mockResolvedValue({ ok: true, id: DETALHE.id, camadaIds: ["c-9"] });
    render(<SondagemFormPanel defaultOpen sondagem={sondagem} unidades={UNIDADES} sondagens={[]} />);
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "0,12" } });
    fireEvent.change(screen.getByLabelText("Camada 1: descrição"), { target: { value: "CBUQ" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByRole("status");
    expect(h.camadas.mock.calls[0][1][0]).not.toHaveProperty("id");

    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "0,15" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(h.camadas).toHaveBeenCalledTimes(2));
    expect(h.camadas.mock.calls[1][1][0]).toMatchObject({ id: "c-9", prof_ate_m: "0,15" });
  });

  it("edição de outro tipo de furo não oferece testemunho; o cadastro oferece", () => {
    const nomes = () => within(screen.getByLabelText(/^Tipo/)).getAllByRole("option").map((o) => o.textContent);
    render(<SondagemFormPanel defaultOpen sondagem={DETALHE} unidades={UNIDADES} sondagens={[]} />);
    expect(nomes()).not.toContain("Testemunho de pavimento");
    cleanup();
    renderTestemunho();
    expect(nomes()).toContain("Testemunho de pavimento");
  });

  it("código do testemunho é opcional: o rótulo não leva asterisco", () => {
    renderTestemunho();
    expect(screen.getByLabelText("Código")).toBeInTheDocument();
  });

  it("edição: o código fica só para leitura", () => {
    const sondagem = { ...DETALHE, codigo: "CP-0007", tipo: "testemunho" as const, spt: [], na: [], dados: { ...DETALHE.dados, codigo: "CP-0007", tipo: "testemunho" } };
    render(<SondagemFormPanel defaultOpen sondagem={sondagem} unidades={UNIDADES} sondagens={[]} codigosReservados={LIVRES} />);
    const codigo = screen.getByLabelText(/^Código/);
    expect(codigo.tagName).toBe("INPUT");
    expect(codigo).toHaveValue("CP-0007");
    expect(codigo).toHaveAttribute("readonly");
  });
});

describe("SondagemFormPanel — janela de pavimento", () => {
  function janela() {
    renderAberto();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
  }
  function camada(funcao: string, material: string) {
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    fireEvent.change(screen.getByLabelText("Camada 1: função no pavimento"), { target: { value: funcao } });
    fireEvent.change(screen.getByLabelText("Camada 1: material"), { target: { value: material } });
  }
  const estados = () => screen.getByRole("group", { name: "Camada 1: estado" });
  const marca = (nome: string) => within(estados()).queryByRole("checkbox", { name: nome });

  it("a aba Janela só aparece na janela de pavimento", () => {
    renderAberto();
    expect(screen.queryByRole("tab", { name: /^Janela/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    expect(screen.getByRole("tab", { name: /^Janela/ })).toBeInTheDocument();
  });

  it("tamanho e defeitos vão no cadastro; Sem defeito exclui os outros, nos dois sentidos", async () => {
    janela();
    preencherMinimo();
    abrirAba(/^Janela/);
    fireEvent.change(screen.getByLabelText("Comprimento (cm)"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Largura (cm)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Sem defeito" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^P Panelas ou buracos/ }));
    expect(screen.getByRole("checkbox", { name: "Sem defeito" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /^FI Fissuras/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar sondagem" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalledWith(expect.objectContaining({ janela_comprimento_cm: "60", janela_largura_cm: "40", janela_defeitos: ["P", "FI"] })));
  });

  it("Sem defeito limpa o que estava marcado", () => {
    janela();
    abrirAba(/^Janela/);
    fireEvent.click(screen.getByRole("checkbox", { name: /^P Panelas ou buracos/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Sem defeito" }));
    expect(screen.getByRole("checkbox", { name: /^P Panelas ou buracos/ })).not.toBeChecked();
    expect(screen.getAllByRole("checkbox")).toHaveLength(22);
  });

  it("os estados seguem o material da camada, e trocar o material tira o que não vale", () => {
    janela();
    camada("revestimento", "concreto_asfaltico");
    expect(marca("Desagregada")).toBeInTheDocument();
    expect(marca("Mal compactada")).toBeNull();
    fireEvent.click(marca("Desagregada")!);
    fireEvent.change(screen.getByLabelText("Camada 1: material"), { target: { value: "brita_graduada" } });
    expect(marca("Desagregada")).toBeNull();
    fireEvent.change(screen.getByLabelText("Camada 1: material"), { target: { value: "concreto_asfaltico" } });
    expect(marca("Desagregada")).not.toBeChecked();
  });

  it("Sem alteração visível exclui os outros; Outro pede o texto; a marca visual só nos três estados", () => {
    janela();
    camada("revestimento", "concreto_asfaltico");
    fireEvent.click(marca("Deformada")!);
    expect(screen.queryByRole("checkbox", { name: /visual, a confirmar/ })).toBeNull();
    fireEvent.click(marca("Desagregada")!);
    fireEvent.click(screen.getByRole("checkbox", { name: "Desagregada: visual, a confirmar" }));
    fireEvent.click(marca("Outro")!);
    fireEvent.change(screen.getByLabelText("Camada 1: qual estado"), { target: { value: "marca de ferramenta" } });
    fireEvent.click(marca("Sem alteração visível")!);
    expect(marca("Deformada")).not.toBeChecked();
    expect(screen.queryByLabelText("Camada 1: qual estado")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Desagregada: visual, a confirmar" })).toBeNull();
    fireEvent.click(marca("Deformada")!);
    expect(marca("Sem alteração visível")).not.toBeChecked();
  });

  it("furo sem pavimento não mostra o estado da camada", () => {
    renderAberto();
    abrirAba(/^Camadas/);
    fireEvent.click(screen.getByRole("button", { name: /\+ camada/ }));
    expect(screen.queryByRole("group", { name: "Camada 1: estado" })).toBeNull();
  });

  it("a aba Janela desenha o corte com as camadas digitadas", () => {
    janela();
    camada("revestimento", "concreto_asfaltico");
    fireEvent.change(screen.getByLabelText("Camada 1: até (m)"), { target: { value: "0,05" } });
    abrirAba(/^Janela/);
    expect(screen.getByRole("img", { name: /Espessura total: 5 cm/ })).toBeInTheDocument();
  });

  it("posição por coordenada aceita o lado na janela, e não nos outros tipos", () => {
    renderAberto();
    fireEvent.click(screen.getByRole("radio", { name: "UTM" }));
    expect(screen.queryByLabelText(/^Lado/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: "pavimento" } });
    expect(screen.getByLabelText(/^Lado/)).toBeInTheDocument();
  });

  it("edição: corrigir a coordenada limpa o lado que veio gravado, e o lado redigitado fica", () => {
    const sondagem = { ...DETALHE, tipo: "pavimento" as const, lado: "LD" as const, latitude: -12, longitude: -41, spt: [], na: [], dados: { ...DETALHE.dados, tipo: "pavimento", coord_origem: "latlng" } };
    render(<SondagemFormPanel defaultOpen sondagem={sondagem} unidades={UNIDADES} sondagens={[]} />);
    expect(screen.getByLabelText(/^Lado/)).toHaveValue("LD");
    fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-999/BA" } });
    expect(screen.getByLabelText(/^Lado/)).toHaveValue("LD");
    fireEvent.change(screen.getByLabelText(/^Longitude/), { target: { value: "-41,001" } });
    expect(screen.getByLabelText(/^Lado/)).toHaveValue("");
    fireEvent.change(screen.getByLabelText(/^Lado/), { target: { value: "LE" } });
    fireEvent.change(screen.getByLabelText(/^Longitude/), { target: { value: "-41,002" } });
    expect(screen.getByLabelText(/^Lado/)).toHaveValue("LE");
  });

  it("a aba Anexos diz que a janela também pede foto", () => {
    janela();
    abrirAba(/^Anexos/);
    expect(screen.getByText(/Sem o PDF do boletim e uma foto da janela, a sondagem não pode ser conferida/)).toBeInTheDocument();
  });
});
