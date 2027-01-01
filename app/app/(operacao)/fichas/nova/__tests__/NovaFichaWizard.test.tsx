import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

const consultarEquipamentoAction = vi.fn();
const abrirFichaAction = vi.fn();
vi.mock("../actions", () => ({
  consultarEquipamentoAction: (...a: unknown[]) => consultarEquipamentoAction(...a),
  abrirFichaAction: (...a: unknown[]) => abrirFichaAction(...a),
}));

import { NovaFichaWizard } from "../NovaFichaWizard";

const OBRAS = [
  { id: "obra-1", nome: "Obra Alfa", projeto_nome: "Concessão Alfa" },
  { id: "obra-2", nome: "Obra Beta", projeto_nome: "Concessão Beta" },
];
const TRECHOS = [
  { id: "trecho-1", label: "BR-116 · km 100–105 · N · pista 1" },
  { id: "trecho-2", label: "BR-116 · km 106–110 · S · pista 2" },
];
const ETAPAS = [
  { id: "etapa-1", nome: "Terraplenagem" },
  { id: "etapa-2", nome: "Base" },
];
const FE_CODES = [
  { code: "FE02", label: "Compactação ISC/CBR", familia: "solos_agregados" },
  { code: "FE17", label: "CAP 50/70", familia: "ligantes" },
];

const EQUIPAMENTO = {
  id: "eq-1",
  codigo: "EQ-000001",
  descricao: "Balança de precisão",
  marca: "Mars",
  data_calibracao: null,
  data_validade: "2099-01-01",
  ativo: true,
  tipos_ensaio: ["granulometria"],
};

beforeEach(() => {
  vi.clearAllMocks();
});

function renderWizard(props: Partial<Parameters<typeof NovaFichaWizard>[0]> = {}) {
  return render(
    <NovaFichaWizard
      equipamentoInicial={null}
      codigoInicial={null}
      obras={OBRAS}
      trechos={TRECHOS}
      etapas={ETAPAS}
      feCodes={FE_CODES}
      obraSelecionada="obra-1"
      {...props}
    />
  );
}

describe("NovaFichaWizard (funil Control S2)", () => {
  it("deep-link com equipamento identificado pula para o passo trecho+etapa", () => {
    renderWizard({ equipamentoInicial: EQUIPAMENTO });
    expect(screen.getByTestId("nova-ficha-passo-trecho-etapa")).toBeTruthy();
    expect(screen.getByTestId("nova-ficha-equipamento-card").textContent).toContain(
      "EQ-000001"
    );
  });

  it("sem equipamento: 'Pular' avança direto pro passo trecho+etapa", () => {
    renderWizard();
    expect(screen.getByTestId("nova-ficha-passo-equipamento")).toBeTruthy();
    fireEvent.click(screen.getByTestId("nova-ficha-btn-pular-equipamento"));
    expect(screen.getByTestId("nova-ficha-passo-trecho-etapa")).toBeTruthy();
    expect(screen.queryByTestId("nova-ficha-equipamento-card")).toBeNull();
  });

  it("consulta por código resolve equipamento e avança de passo", async () => {
    consultarEquipamentoAction.mockResolvedValue({ ok: true, equipamento: EQUIPAMENTO });
    renderWizard();
    fireEvent.change(screen.getByTestId("nova-ficha-input-codigo"), {
      target: { value: "EQ-000001" },
    });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-consultar"));
    await waitFor(() =>
      expect(screen.getByTestId("nova-ficha-passo-trecho-etapa")).toBeTruthy()
    );
    expect(consultarEquipamentoAction).toHaveBeenCalledWith("EQ-000001");
  });

  it("código inexistente mostra aviso, não erro de sistema", async () => {
    consultarEquipamentoAction.mockResolvedValue({ ok: true, equipamento: null });
    renderWizard();
    fireEvent.change(screen.getByTestId("nova-ficha-input-codigo"), {
      target: { value: "EQ-999999" },
    });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-consultar"));
    await waitFor(() =>
      expect(screen.getByTestId("nova-ficha-nao-encontrado").textContent).toContain("Cadastros → Equipamentos")
    );
  });

  // T-198: obra sem etapa não pode ser um bloqueio mudo.
  describe("obra sem etapa", () => {
    const falta = { tipo: "sem_etapa" as const, itens: [], posso_resolver: false, resolvem: ["Ana"] };

    it("admin: aviso com o link para cadastrar a etapa na obra", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO, etapas: [], cadastros: [{ ...falta, posso_resolver: true }] });
      expect(screen.getByText(/Esta obra ainda não tem etapa/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Abrir o cadastro da obra" })).toHaveAttribute("href", "/admin/obras/obra-1");
    });

    it("sem permissão: o aviso diz quem resolve e não mostra o link", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO, etapas: [], cadastros: [falta] });
      expect(screen.getByText("Quem resolve: Ana.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Abrir o cadastro da obra" })).toBeNull();
    });

    it("com etapas: nenhum aviso", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO });
      expect(screen.queryByTestId("cadastros-pendentes")).toBeNull();
    });
  });

  it("Avançar do passo trecho+etapa fica desabilitado sem trecho e etapa selecionados", () => {
    renderWizard({ equipamentoInicial: EQUIPAMENTO });
    expect(
      (screen.getByTestId("nova-ficha-btn-avancar-classe") as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.change(screen.getByTestId("nova-ficha-select-trecho"), {
      target: { value: "trecho-1" },
    });
    fireEvent.change(screen.getByTestId("nova-ficha-select-etapa"), {
      target: { value: "etapa-1" },
    });
    expect(
      (screen.getByTestId("nova-ficha-btn-avancar-classe") as HTMLButtonElement).disabled
    ).toBe(false);
  });

  it("classe Solos filtra o select de ensaio só pra familia solos_agregados", () => {
    renderWizard({ equipamentoInicial: EQUIPAMENTO });
    fireEvent.change(screen.getByTestId("nova-ficha-select-trecho"), {
      target: { value: "trecho-1" },
    });
    fireEvent.change(screen.getByTestId("nova-ficha-select-etapa"), {
      target: { value: "etapa-1" },
    });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-classe"));
    fireEvent.click(screen.getByTestId("nova-ficha-classe-solos"));
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-ensaio"));
    const select = screen.getByTestId("nova-ficha-select-fe") as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value).filter(Boolean);
    expect(options).toEqual(["FE02"]);
  });

  function irAoPassoClasse(props: Partial<Parameters<typeof NovaFichaWizard>[0]> = {}) {
    renderWizard({ equipamentoInicial: EQUIPAMENTO, ...props });
    fireEvent.change(screen.getByTestId("nova-ficha-select-trecho"), { target: { value: "trecho-1" } });
    fireEvent.change(screen.getByTestId("nova-ficha-select-etapa"), { target: { value: "etapa-1" } });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-classe"));
  }

  it("as classes vêm de categorias.ts: Asfalto, Concreto, Solos e Agregados, nessa ordem", () => {
    irAoPassoClasse();
    const botoes = within(screen.getByRole("radiogroup", { name: "Classe do serviço" })).getAllByRole("radio");
    expect(botoes.map((b) => b.textContent)).toEqual(["Asfalto", "Concreto", "Solos e Agregados"]);
  });

  it("em Asfalto o ensaio aparece agrupado por subgrupo: Ligantes, Misturas e Pista", () => {
    irAoPassoClasse({
      feCodes: [
        { code: "FE02", label: "Compactação ISC/CBR", familia: "solos_agregados" },
        { code: "FE07", label: "Compressão axial", familia: "concreto_portland" },
        { code: "FE17", label: "CAP 50/70", familia: "ligantes" },
        { code: "FE20", label: "Marshall", familia: "misturas_asfalticas" },
        { code: "FE21", label: "Execução em pista", familia: "misturas_asfalticas" },
      ],
    });
    fireEvent.click(screen.getByTestId("nova-ficha-classe-asfalto"));
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-ensaio"));
    const select = screen.getByTestId("nova-ficha-select-fe") as HTMLSelectElement;
    const grupos = Array.from(select.querySelectorAll("optgroup")).map((g) => [
      g.label,
      Array.from(g.querySelectorAll("option")).map((o) => o.value),
    ]);
    expect(grupos).toEqual([
      ["Ligantes", ["FE17"]],
      ["Misturas", ["FE20"]],
      ["Pista", ["FE21"]],
    ]);
  });

  it("em Concreto e em Solos o ensaio vem sem grupos", () => {
    irAoPassoClasse();
    fireEvent.click(screen.getByTestId("nova-ficha-classe-solos"));
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-ensaio"));
    expect((screen.getByTestId("nova-ficha-select-fe") as HTMLSelectElement).querySelectorAll("optgroup")).toHaveLength(0);
  });

  it("fluxo completo: trecho+etapa → classe → FE → revisar → abre ficha e redireciona", async () => {
    abrirFichaAction.mockResolvedValue({
      ok: true,
      fichaId: "ficha-42",
      uniqueId: "FE02-2026-000001",
    });
    renderWizard({ equipamentoInicial: EQUIPAMENTO });

    fireEvent.change(screen.getByTestId("nova-ficha-select-trecho"), {
      target: { value: "trecho-1" },
    });
    fireEvent.change(screen.getByTestId("nova-ficha-select-etapa"), {
      target: { value: "etapa-1" },
    });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-classe"));

    fireEvent.click(screen.getByTestId("nova-ficha-classe-solos"));
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-ensaio"));

    fireEvent.change(screen.getByTestId("nova-ficha-select-fe"), {
      target: { value: "FE02" },
    });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-revisar"));

    const resumo = screen.getByTestId("nova-ficha-passo-revisar").textContent ?? "";
    expect(resumo).toContain("EQ-000001");
    expect(resumo).toContain("Obra Alfa");
    expect(resumo).toContain("BR-116");
    expect(resumo).toContain("Terraplenagem");
    expect(resumo).toContain("Solos");
    expect(resumo).toContain("FE02");

    fireEvent.click(screen.getByTestId("nova-ficha-btn-abrir"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/fichas/ficha-42"));
    expect(abrirFichaAction).toHaveBeenCalledWith({
      obraId: "obra-1",
      trechoId: "trecho-1",
      etapaObraId: "etapa-1",
      comentarioEtapa: undefined,
      feCode: "FE02",
      equipamentoId: "eq-1",
    });
  });

  // DECISÃO-474 item 4: mistura opcional nas fichas de mistura asfáltica.
  it("mistura: aparece no ensaio de mistura asfáltica, entra na revisão e segue para a ação", async () => {
    abrirFichaAction.mockResolvedValue({ ok: true, fichaId: "ficha-7", uniqueId: null });
    irAoPassoClasse({
      feCodes: [
        { code: "FE17", label: "CAP 50/70", familia: "ligantes" },
        { code: "FE20", label: "Marshall", familia: "misturas_asfalticas" },
      ],
      tracos: [{ id: "t1", rotulo: "PD-1, faixa C" }],
    });
    fireEvent.click(screen.getByTestId("nova-ficha-classe-asfalto"));
    fireEvent.click(screen.getByTestId("nova-ficha-btn-avancar-ensaio"));
    const fe = screen.getByTestId("nova-ficha-select-fe");
    fireEvent.change(fe, { target: { value: "FE20" } });
    fireEvent.change(screen.getByLabelText("Mistura (traço de projeto), opcional"), { target: { value: "t1" } });
    // Ensaio que não é de mistura: o campo some e a escolha não segue.
    fireEvent.change(fe, { target: { value: "FE17" } });
    expect(screen.queryByTestId("nova-ficha-select-traco")).toBeNull();
    fireEvent.change(fe, { target: { value: "FE20" } });
    expect((screen.getByTestId("nova-ficha-select-traco") as HTMLSelectElement).value).toBe("");
    fireEvent.change(screen.getByTestId("nova-ficha-select-traco"), { target: { value: "t1" } });
    fireEvent.click(screen.getByTestId("nova-ficha-btn-revisar"));
    expect(screen.getByTestId("nova-ficha-passo-revisar").textContent).toContain("PD-1, faixa C");
    fireEvent.click(screen.getByTestId("nova-ficha-btn-abrir"));
    await waitFor(() => expect(abrirFichaAction).toHaveBeenCalledWith(expect.objectContaining({ feCode: "FE20", tracoId: "t1" })));
  });

  it("trocar obra re-renderiza via server (router.push preserva equipamento)", () => {
    renderWizard({ equipamentoInicial: EQUIPAMENTO, obraSelecionada: "" });
    fireEvent.change(screen.getByTestId("nova-ficha-select-obra"), {
      target: { value: "obra-2" },
    });
    expect(push).toHaveBeenCalledWith("/fichas/nova?equipamento=eq-1&obra=obra-2");
  });
  describe("Voltar para a lista e Cancelar (DECISAO-116)", () => {
    it("passo 1: 'Voltar para a lista' e um link real para /fichas", () => {
      renderWizard();
      const link = screen.getByRole("link", { name: /voltar para a lista/i });
      expect(link.getAttribute("href")).toBe("/fichas");
    });

    it("passo 2+: nao mostra 'Voltar para a lista'", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO });
      expect(screen.queryByRole("link", { name: /voltar para a lista/i })).toBeNull();
    });

    it("cancelar sem nada digitado sai na hora, sem dialogo", () => {
      renderWizard();
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      expect(push).toHaveBeenCalledWith("/fichas");
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("cancelar com deep-link de equipamento (nada digitado) sai na hora", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO });
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      expect(push).toHaveBeenCalledWith("/fichas");
    });

    it("cancelar com dado digitado abre o dialogo e nao sai", () => {
      renderWizard();
      fireEvent.change(screen.getByTestId("nova-ficha-input-codigo"), {
        target: { value: "EQ-000042" },
      });
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByText("Cancelar a nova ficha?")).toBeTruthy();
      expect(screen.getByText("O que você preencheu será perdido.")).toBeTruthy();
      expect(push).not.toHaveBeenCalled();
    });

    it("confirmar no dialogo navega para /fichas", () => {
      renderWizard();
      fireEvent.change(screen.getByTestId("nova-ficha-input-codigo"), {
        target: { value: "EQ-000042" },
      });
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      fireEvent.click(screen.getByRole("button", { name: "Cancelar ficha" }));
      expect(push).toHaveBeenCalledWith("/fichas");
    });

    it("'Continuar preenchendo' fecha o dialogo e mantem o dado", () => {
      renderWizard();
      fireEvent.change(screen.getByTestId("nova-ficha-input-codigo"), {
        target: { value: "EQ-000042" },
      });
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      fireEvent.click(screen.getByRole("button", { name: "Continuar preenchendo" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(push).not.toHaveBeenCalled();
      expect(
        (screen.getByTestId("nova-ficha-input-codigo") as HTMLInputElement).value
      ).toBe("EQ-000042");
    });

    it("cancelar existe nos passos 2 e 3 e pede confirmacao apos escolher trecho", () => {
      renderWizard({ equipamentoInicial: EQUIPAMENTO });
      fireEvent.change(screen.getByTestId("nova-ficha-select-trecho"), {
        target: { value: "trecho-1" },
      });
      fireEvent.click(screen.getByTestId("nova-ficha-btn-cancelar"));
      expect(screen.getByRole("dialog")).toBeTruthy();
    });
  });
});

describe("NovaFichaWizard — etapas no celular", () => {
  // 5 rótulos em nowrap somam mais que 390 px: no celular só a etapa atual
  // mostra o nome; as outras ficam só com o número (o nome segue para leitor de tela).
  it("etapa inativa esconde o nome no celular; a atual mostra", () => {
    renderWizard();
    const itens = screen.getByLabelText("Etapas").querySelectorAll("li");
    expect(itens).toHaveLength(5);
    const nome = (li: Element) => li.querySelector("[data-etapa-nome]") as HTMLElement;
    expect(nome(itens[0]).className).not.toMatch(/max-sm:sr-only/);
    expect(nome(itens[0]).textContent).toBe(". Equipamento");
    expect(nome(itens[4]).className).toMatch(/max-sm:sr-only/);
    expect(nome(itens[4]).textContent).toBe(". Revisar");
  });
});
