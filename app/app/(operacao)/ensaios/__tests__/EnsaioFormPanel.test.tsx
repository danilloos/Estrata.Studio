import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  EnsaioFormPanel,
  type EnsaioFormPanelProps,
} from "../EnsaioFormPanel";

// Mock da Server Action createEnsaioAction — capturamos FormData.
const createEnsaioActionMock = vi.fn();
vi.mock("../actions", () => ({
  createEnsaioAction: (prev: unknown, formData: FormData) =>
    createEnsaioActionMock(prev, formData),
}));

const LOTES = [
  {
    id: "550e8400-e29b-41d4-a716-446655440000",
    nome: "045820 (2026-07-16)",
    codigo: "045820",
  },
  {
    id: "66666666-6666-6666-6666-666666666666",
    nome: "045821 (2026-07-15)",
    codigo: "045821",
  },
];
const PROJETOS = [
  {
    id: "77777777-7777-7777-7777-777777777777",
    nome: "PD-001 · CAP 50/70 (5,0%)",
    codigo: "PD-001",
  },
];

const DEFAULT_PROPS: EnsaioFormPanelProps = {
  lotes: LOTES,
  projetosDosagem: PROJETOS,
  defaultOpen: true,
};

describe("EnsaioFormPanel", () => {
  beforeEach(() => {
    createEnsaioActionMock.mockReset();
    createEnsaioActionMock.mockResolvedValue({
      ok: true,
      ensaioId: "ensaio-new",
    });
  });

  describe("renderização básica", () => {
    it("renderiza FormPanel com título 'Cadastrar novo ensaio'", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      expect(screen.getAllByText("Cadastrar novo ensaio")[0]).toBeInTheDocument();
    });

    it("botão 'Salvar ensaio' está presente", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByRole("button", { name: /Salvar ensaio/ })
      ).toBeInTheDocument();
    });

    it("renderiza select de lote com option vazio + options (default ref_tipo='lote')", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("ensaio-ref_id");
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value=""]')?.textContent).toBe(
        "— Selecionar lote —"
      );
      expect(
        select.querySelector(
          'option[value="550e8400-e29b-41d4-a716-446655440000"]'
        )?.textContent
      ).toContain("045820");
    });

    it("renderiza SegmentedControl de Familia com 5 opções", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      const radiogroup = screen.getByRole("radiogroup", {
        name: "Família do ensaio",
      });
      expect(radiogroup).toBeInTheDocument();
      // Default value = misturas_asfalticas (SegmentedControl expõe data-value).
      expect(radiogroup.getAttribute("data-value")).toBe("misturas_asfalticas");
    });

    it("renderiza SegmentedControl de Etapa com 3 opções", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      const radiogroup = screen.getByRole("radiogroup", {
        name: "Etapa do ensaio",
      });
      expect(radiogroup).toBeInTheDocument();
      expect(radiogroup.getAttribute("data-value")).toBe("usinagem");
    });

    it("renderiza SegmentedControl de Tipo de referência com 4 opções", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      const radiogroup = screen.getByRole("radiogroup", {
        name: "Tipo de referência",
      });
      expect(radiogroup).toBeInTheDocument();
      expect(radiogroup.getAttribute("data-value")).toBe("lote");
    });
  });

  describe("referência dinâmica (ref_tipo)", () => {
    it("ref_tipo='lote' renderiza <select> de lotes", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      expect(screen.getByTestId("ensaio-ref_id")).toBeInTheDocument();
      expect(screen.queryByTestId("ensaio-ref_label")).not.toBeInTheDocument();
    });

    it("trocar ref_tipo para 'rodovia_km' troca para <input> texto livre", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // default é select (ref_id)
      expect(screen.getByTestId("ensaio-ref_id")).toBeInTheDocument();
      expect(screen.queryByTestId("ensaio-ref_label")).not.toBeInTheDocument();

      // Troca para rodovia_km
      fireEvent.click(
        screen.getByRole("radio", { name: /Rodovia \/ KM/i })
      );

      // Agora deve mostrar input texto
      expect(screen.queryByTestId("ensaio-ref_id")).not.toBeInTheDocument();
      const input = screen.getByTestId("ensaio-ref_label");
      expect(input).toBeInTheDocument();
      expect(input.getAttribute("placeholder")).toMatch(/BR-116 km/);
    });

    it("trocar ref_tipo para 'projeto_dosagem' renderiza <select> de projetos", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(
        screen.getByRole("radio", { name: /Projeto de dosagem/i })
      );
      const select = screen.getByTestId("ensaio-ref_id") as HTMLSelectElement;
      expect(select).toBeInTheDocument();
      // option do projeto PD-001
      expect(
        select.querySelector(
          'option[value="77777777-7777-7777-7777-777777777777"]'
        )?.textContent
      ).toContain("PD-001");
    });

    it("trocar ref_tipo para 'ficha' renderiza <input> texto livre", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("radio", { name: /Ficha de ensaio/i }));
      const input = screen.getByTestId("ensaio-ref_label");
      expect(input).toBeInTheDocument();
      expect(input.getAttribute("placeholder")).toMatch(/CPA-0001 ou CPC-0001-1/);
    });

    it("lotes vazios mostra option disabled com mensagem de empty state", () => {
      render(
        <EnsaioFormPanel lotes={[]} projetosDosagem={PROJETOS} defaultOpen />
      );
      const select = screen.getByTestId("ensaio-ref_id");
      const emptyOption = select.querySelector('option[disabled]');
      expect(emptyOption?.textContent).toMatch(/Nenhum lote disponível/);
    });

    it("T-71: trocar ref_tipo para 'estudo_solo' renderiza <select> de estudos de solo", () => {
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          estudosSolo={[{ id: "es-1", nome: "Jazida Km 42", codigo: "ES-001" }]}
        />
      );
      fireEvent.click(screen.getByRole("radio", { name: /Estudo de solo/i }));
      const select = screen.getByTestId("ensaio-ref_id") as HTMLSelectElement;
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value="es-1"]')?.textContent).toContain("ES-001");
    });

    it("T-71: trocar ref_tipo para 'estudo_concreto' renderiza <select> de traços", () => {
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          estudosConcreto={[{ id: "ec-1", nome: "CCP fck 30MPa", codigo: "TC-001" }]}
        />
      );
      fireEvent.click(screen.getByRole("radio", { name: /Estudo de concreto/i }));
      const select = screen.getByTestId("ensaio-ref_id") as HTMLSelectElement;
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value="ec-1"]')?.textContent).toContain("TC-001");
    });

    it("T-71: sem estudos cadastrados, mostra mensagem orientando pra Estudos › Solo", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("radio", { name: /Estudo de solo/i }));
      const select = screen.getByTestId("ensaio-ref_id") as HTMLSelectElement;
      expect(select.textContent).toContain("Estudos › Solo");
    });
  });

  describe("validação client-side (RHF + zod)", () => {
    it("submit com campos vazios mostra erros dos obrigatórios", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));
      expect(await screen.findByText(/Tipo de ensaio é obrigatório/)).toBeInTheDocument();
      expect(createEnsaioActionMock).not.toHaveBeenCalled();
    });

    it("data obrigatória mostra erro quando vazia", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // Preenche tipo para isolar o erro de data
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));
      expect(
        await screen.findByText(/Data do ensaio é obrigatória/)
      ).toBeInTheDocument();
    });

    it("resultado_valor vazio mostra erro", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));
      expect(
        await screen.findByText(/Valor do resultado é obrigatório/)
      ).toBeInTheDocument();
    });

    it("tipo maior que 100 caracteres mostra erro", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "x".repeat(101) },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));
      expect(
        await screen.findByText(/Máximo 100 caracteres/)
      ).toBeInTheDocument();
    });
  });

  describe("fluxo de submit (caminho feliz)", () => {
    it("preenche form válido → chama createEnsaioAction com FormData correto", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // Defaults: familia=misturas_asfalticas, etapa=usinagem, ref_tipo=lote.
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_unidade"), {
        target: { value: "%" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(createEnsaioActionMock).toHaveBeenCalledTimes(1)
      );

      const fd = createEnsaioActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("familia")).toBe("misturas_asfalticas");
      expect(fd.get("etapa")).toBe("usinagem");
      expect(fd.get("ref_tipo")).toBe("lote");
      expect(fd.get("ref_id")).toBe("550e8400-e29b-41d4-a716-446655440000");
      expect(fd.get("tipo")).toBe("teor_de_ligante");
      expect(fd.get("resultado_valor")).toBe("5,2");
      expect(fd.get("resultado_unidade")).toBe("%");
      expect(fd.get("data")).toBe("2026-07-29T10:30");
    });

    it("submit com sucesso mostra mensagem de sucesso", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(screen.getByTestId("ensaio-form-success")).toBeInTheDocument()
      );
    });

    it("submit com sucesso limpa o campo tipo", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() => {
        const input = screen.getByTestId("ensaio-tipo") as HTMLInputElement;
        expect(input.value).toBe("");
      });
    });
  });

  describe("botão Limpar", () => {
    it("clica em Limpar reseta o campo tipo", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Limpar/ }));
      const input = screen.getByTestId("ensaio-tipo") as HTMLInputElement;
      expect(input.value).toBe("");
    });
  });

  describe("erros da server action", () => {
    it("erro top-level da action é exibido na caixa de alerta", async () => {
      createEnsaioActionMock.mockResolvedValue({
        ok: false,
        error: "Acesso negado: você não tem permissão nesta obra.",
      });
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(
          screen.getByTestId("ensaio-form-server-error")
        ).toBeInTheDocument()
      );
      expect(
        screen.getByTestId("ensaio-form-server-error").textContent
      ).toContain("Acesso negado");
    });

    it("fieldError da action aparece sob o campo correspondente", async () => {
      createEnsaioActionMock.mockResolvedValue({
        ok: false,
        fieldErrors: { tipo: "Tipo inválido para esta família." },
      });
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(screen.getByText(/Tipo inválido para esta família/)).toBeInTheDocument()
      );
    });
  });

  describe("T-16.y — props inline (initialValues / lockRef / onCreated)", () => {
    it("initialValues sobrepõe-se aos BASE_DEFAULTS", () => {
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          initialValues={{
            tipo: "teor_de_ligante",
            familia: "solos_agregados",
            etapa: "aplicacao",
          }}
        />
      );
      // tipo pré-preenchido no input
      const tipoInput = screen.getByTestId("ensaio-tipo") as HTMLInputElement;
      expect(tipoInput.value).toBe("teor_de_ligante");
      // familia/etapa pré-preenchidos via SegmentedControl (data-value)
      const familiaRg = screen.getByRole("radiogroup", { name: "Família do ensaio" });
      expect(familiaRg.getAttribute("data-value")).toBe("solos_agregados");
      const etapaRg = screen.getByRole("radiogroup", { name: "Etapa do ensaio" });
      expect(etapaRg.getAttribute("data-value")).toBe("aplicacao");
    });

    it("T-193: formulário livre NÃO oferece \"Camada de sondagem\" (a camada é escolhida na página do furo)", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      expect(screen.queryByRole("radio", { name: /Camada de sondagem/i })).not.toBeInTheDocument();
      // as demais opções continuam
      expect(screen.getByRole("radio", { name: /Rodovia \/ KM/i })).toBeInTheDocument();
    });

    it("T-193: deep-link travado de camada continua funcionando (hidden inputs com sondagem_camada)", () => {
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          lockRef
          lockRefTexto="Ensaio vinculado à camada SP-001."
          initialValues={{
            ref_tipo: "sondagem_camada",
            ref_id: "550e8400-e29b-41d4-a716-446655440000",
            ref_label: "SP-001 · 1,00–2,45 m",
          }}
        />
      );
      expect((screen.getByTestId("ensaio-ref_tipo-hidden") as HTMLInputElement).value).toBe("sondagem_camada");
      expect((screen.getByTestId("ensaio-ref_id-hidden") as HTMLInputElement).value).toBe(
        "550e8400-e29b-41d4-a716-446655440000"
      );
    });

    it("T-193: ajuda do formulário livre cita que ensaios de camada são registrados na página do furo", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      expect(document.body.textContent).toMatch(/página do furo/);
    });

    it("lockRef=true esconde o SegmentedControl de ref_tipo + RefValueField", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} lockRef />);
      // bloqueado: não há radiogroup de "Tipo de referência"
      expect(
        screen.queryByRole("radiogroup", { name: "Tipo de referência" })
      ).not.toBeInTheDocument();
      // nem o select de lotes (RefValueField)
      expect(screen.queryByTestId("ensaio-ref_id")).not.toBeInTheDocument();
      // banner informativo presente
      expect(screen.getByTestId("ensaio-ref-locked")).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-ref-locked").textContent).toMatch(
        /vinculado a este lote/
      );
    });

    it("lockRef=true renderiza 3 hidden inputs com ref_* pré-preenchidos", () => {
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          lockRef
          initialValues={{
            ref_tipo: "lote",
            ref_id: "550e8400-e29b-41d4-a716-446655440000",
            ref_label: "045820 (2026-07-16)",
          }}
        />
      );
      const refTipo = screen.getByTestId(
        "ensaio-ref_tipo-hidden"
      ) as HTMLInputElement;
      const refId = screen.getByTestId("ensaio-ref_id-hidden") as HTMLInputElement;
      const refLabel = screen.getByTestId(
        "ensaio-ref_label-hidden"
      ) as HTMLInputElement;
      expect(refTipo.type).toBe("hidden");
      expect(refId.type).toBe("hidden");
      expect(refLabel.type).toBe("hidden");
      expect(refTipo.value).toBe("lote");
      expect(refId.value).toBe("550e8400-e29b-41d4-a716-446655440000");
      expect(refLabel.value).toBe("045820 (2026-07-16)");
    });

    it("onCreated é chamado com ensaioId após submit com sucesso", async () => {
      const onCreated = vi.fn();
      render(<EnsaioFormPanel {...DEFAULT_PROPS} onCreated={onCreated} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
      expect(onCreated).toHaveBeenCalledWith("ensaio-new");
    });

    it("onCreated NÃO é chamado quando a action retorna erro", async () => {
      const onCreated = vi.fn();
      createEnsaioActionMock.mockResolvedValue({
        ok: false,
        error: "Acesso negado.",
      });
      render(<EnsaioFormPanel {...DEFAULT_PROPS} onCreated={onCreated} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "5,2" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(screen.getByTestId("ensaio-form-server-error")).toBeInTheDocument()
      );
      expect(onCreated).not.toHaveBeenCalled();
    });
  });

  describe("T-25+ — catálogo canônico (datalist + auto-fill norma)", () => {
    it("datalist de tipo é renderizado com options filtrados pela familia inicial (misturas_asfalticas → 7)", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // familia default = misturas_asfalticas → 7 entries catalogadas
      const datalist = screen.getByTestId("ensaio-tipo-list");
      const options = datalist.querySelectorAll("option");
      expect(options).toHaveLength(7);
      // Spot-check slugs catalogados para misturas_asfalticas
      const values = Array.from(options).map((o) => o.getAttribute("value"));
      expect(values).toContain("teor_de_ligante");
      expect(values).toContain("marshall_estabilidade");
      expect(values).toContain("rice");
      expect(values).toContain("grau_compactacao");
    });

    it("trocar familia atualiza options do datalist (misturas → solos_agregados → 1 option)", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // Default misturas_asfalticas → 7 options
      expect(
        screen.getByTestId("ensaio-tipo-list").querySelectorAll("option")
      ).toHaveLength(7);

      // Troca para Solos / Agregados
      fireEvent.click(screen.getByRole("radio", { name: /Solos \/ Agregados/i }));

      // Solos/agregados Wave 1 tem apenas 1 entry (compactacao_isc_cbr)
      const options = screen
        .getByTestId("ensaio-tipo-list")
        .querySelectorAll("option");
      expect(options).toHaveLength(1);
      expect(options[0].getAttribute("value")).toBe("compactacao_isc_cbr");
    });

    it("familia geral (sem entries) renderiza datalist vazio", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("radio", { name: /Geral/i }));
      expect(
        screen.getByTestId("ensaio-tipo-list").querySelectorAll("option")
      ).toHaveLength(0);
    });

    it("concreto_portland (T-67: FE07+FE08) renderiza 2 entries no datalist", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(
        screen.getByRole("radio", { name: /Concreto Portland/i })
      );
      const options = screen
        .getByTestId("ensaio-tipo-list")
        .querySelectorAll("option");
      expect(options).toHaveLength(2);
      const values = Array.from(options).map((o) => o.getAttribute("value"));
      expect(values).toEqual(
        expect.arrayContaining(["compressao_axial", "tracao_flexao"])
      );
    });

    it("selecionar tipo catalogado auto-preenche norma (marshall_estabilidade → ASTM D6307)", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "marshall_estabilidade" },
      });
      await waitFor(() => {
        const norma = screen.getByTestId("ensaio-norma") as HTMLInputElement;
        expect(norma.value).toBe("ASTM D6307");
      });
    });

    it("auto-fill é case-insensitive (RICE → rice → DNIT 427/2020-ME)", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // familia default é misturas_asfalticas; etapa default é usinagem.
      // `rice` pertence ao par (misturas_asfalticas, laboratorio) — mas o
      // lookup `findEntryByTipo` é só por string (sem checagem de etapa), e
      // o datalist mostra todas as entries da familia independentemente da
      // etapa. Logo o auto-fill deve funcionar mesmo com etapa=usinagem.
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "RICE" },
      });
      await waitFor(() => {
        const norma = screen.getByTestId("ensaio-norma") as HTMLInputElement;
        expect(norma.value).toBe("DNIT 427/2020-ME (equivalente ASTM D2041)");
      });
    });

    it("digitar norma manualmente seta dirty-flag — tipo subsequente NÃO sobrescreve", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // 1. usuário digita norma manualmente
      fireEvent.change(screen.getByTestId("ensaio-norma"), {
        target: { value: "Norma manual do operador" },
      });
      // 2. usuário seleciona um tipo catalogado (que teria norma "DNER-ME 053/94")
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      // 3. Aguarda para confirmar que o auto-fill NÃO dispara
      await waitFor(() => {
        const norma = screen.getByTestId("ensaio-norma") as HTMLInputElement;
        expect(norma.value).toBe("Norma manual do operador");
      });
    });

    it("tipo free-text (fora do catálogo) é aceito e submete sem auto-fill", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "penetracao_legacy_25C" },
      });
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "55" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(createEnsaioActionMock).toHaveBeenCalledTimes(1)
      );
      const fd = createEnsaioActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("tipo")).toBe("penetracao_legacy_25C");
      // Norma não foi auto-preenchida (tipo fora do catálogo) —FD.get()
      // retorna null quando o campo não é appendado (linha ~175 do form
      // faz `if (values.norma) fd.append(...)`).
      expect(fd.get("norma")).toBeNull();
    });

    it("hint de mismatch renderiza quando tipo não consta no catálogo da familia", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // familia default = misturas_asfalticas; tipo "compactacao_isc_cbr"
      // pertence a solos_agregados → mismatch ao trocar de familia.
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "compactacao_isc_cbr" },
      });
      await waitFor(() =>
        expect(screen.getByTestId("ensaio-tipo-mismatch")).toBeInTheDocument()
      );
      // Texto livre ainda é aceito — botão Salvar permanece habilitado
      expect(
        screen.getByRole("button", { name: /Salvar ensaio/ })
      ).not.toBeDisabled();
    });

    it("mismatch NÃO aparece quando tipo pertence ao catálogo da familia", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "teor_de_ligante" },
      });
      // Pequeno delay para garantir que nenhum efeito posterior dispare
      await waitFor(() => {
        expect(screen.queryByTestId("ensaio-tipo-mismatch")).not.toBeInTheDocument();
      });
    });

    it("T-16.y: initialValues com norma NÃO é sobrescrito pelo auto-fill no mount", async () => {
      // Cenário crítico: deep-link addEnsaio com norma vinda da pendência
      // T-24.B. Sem o guard `normaDirtyRef = useRef(Boolean(initialValues?.norma))`,
      // o useEffect dispararia no mount com tipo="teor_de_ligante" e
      // sobrescreveria a norma do usuário.
      render(
        <EnsaioFormPanel
          {...DEFAULT_PROPS}
          lockRef
          initialValues={{
            tipo: "teor_de_ligante",
            norma: "Norma custom do projeto de dosagem",
            ref_tipo: "lote",
            ref_id: "550e8400-e29b-41d4-a716-446655440000",
            ref_label: "045820 (2026-07-16)",
          }}
        />
      );
      // Hook useEffect roda após mount; darmos um tick para confirmar
      // que ele NÃO sobrescreveu.
      const norma = screen.getByTestId("ensaio-norma") as HTMLInputElement;
      // Espera estabilizar — se o efeito fosse disparar, seria agora.
      await waitFor(() => {
        expect(norma.value).toBe("Norma custom do projeto de dosagem");
      });
      // Segunda verificação após mais um ciclo para garantir idempotência
      expect(norma.value).toBe("Norma custom do projeto de dosagem");
    });

    it("reset() (botão Limpar) re-arma dirty-flag — próximo tipo catalogado volta a auto-preencher", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} />);
      // 1. digita norma manual
      fireEvent.change(screen.getByTestId("ensaio-norma"), {
        target: { value: "Manual" },
      });
      // 2. clica em Limpar (reseta form + normaDirtyRef)
      fireEvent.click(screen.getByRole("button", { name: /Limpar/ }));
      // 3. agora norma voltou a ser vazia e dirty-flag voltou a false
      expect((screen.getByTestId("ensaio-norma") as HTMLInputElement).value).toBe("");
      // 4. seleciona tipo catalogado → auto-fill deve re-acionar
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "rice" },
      });
      await waitFor(() => {
        const norma = screen.getByTestId("ensaio-norma") as HTMLInputElement;
        expect(norma.value).toBe("DNIT 427/2020-ME (equivalente ASTM D2041)");
      });
    });
  });

  describe("T-69 — equipamento(s) usado(s)", () => {
    const EQUIPAMENTOS = [
      {
        id: "eq-1",
        codigo: "EQ-000001",
        descricao: "Densímetro nuclear",
        data_validade: "2030-01-01", // válido
        tipos_ensaio: ["grau_compactacao"],
      },
      {
        id: "eq-2",
        codigo: "EQ-000002",
        descricao: "Balança vencida",
        data_validade: "2020-01-01", // vencido
        tipos_ensaio: ["grau_compactacao"],
      },
      {
        id: "eq-3",
        codigo: "EQ-000003",
        descricao: "Termômetro (outro tipo)",
        data_validade: "2030-01-01",
        tipos_ensaio: ["rice"],
      },
    ];

    it("sem tipo selecionado, nenhum equipamento aparece", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} equipamentos={EQUIPAMENTOS} />);
      expect(screen.queryByTestId("ensaio-equipamento-eq-1")).not.toBeInTheDocument();
    });

    it("seleciona tipo → só mostra equipamentos aptos àquele tipo", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} equipamentos={EQUIPAMENTOS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "grau_compactacao" },
      });
      expect(screen.getByTestId("ensaio-equipamento-eq-1")).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-equipamento-eq-2")).toBeInTheDocument();
      expect(screen.queryByTestId("ensaio-equipamento-eq-3")).not.toBeInTheDocument();
    });

    it("selecionar equipamento vencido mostra alerta, mas não desabilita o submit", () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} equipamentos={EQUIPAMENTOS} />);
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "grau_compactacao" },
      });
      expect(screen.queryByTestId("ensaio-equipamento-vencido-alerta")).not.toBeInTheDocument();

      fireEvent.click(
        screen.getByTestId("ensaio-equipamento-eq-2").querySelector("input")!
      );
      expect(screen.getByTestId("ensaio-equipamento-vencido-alerta")).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-submit")).not.toBeDisabled();
    });

    it("equipamento(s) selecionado(s) vão no FormData como equipamento_id", async () => {
      render(<EnsaioFormPanel {...DEFAULT_PROPS} equipamentos={EQUIPAMENTOS} />);
      // Defaults: familia=misturas_asfalticas, etapa=usinagem, ref_tipo=lote.
      fireEvent.change(screen.getByTestId("ensaio-ref_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("ensaio-tipo"), {
        target: { value: "grau_compactacao" },
      });
      fireEvent.click(
        screen.getByTestId("ensaio-equipamento-eq-1").querySelector("input")!
      );
      fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
        target: { value: "98" },
      });
      fireEvent.change(screen.getByTestId("ensaio-data"), {
        target: { value: "2026-07-29T10:30" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

      await waitFor(() =>
        expect(createEnsaioActionMock).toHaveBeenCalledTimes(1)
      );
      const fd = createEnsaioActionMock.mock.calls[0][1] as FormData;
      expect(fd.getAll("equipamento_id")).toEqual(["eq-1"]);
    });
  });
});
