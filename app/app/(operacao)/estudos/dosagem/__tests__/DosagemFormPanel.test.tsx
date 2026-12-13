/**
 * Testes do DosagemFormPanel (T-98 item 5).
 *
 * Cobertura:
 *   - renderização mestre + grid de componentes (1 row default + catálogos)
 *   - add/remove componente (useFieldArray)
 *   - submit create: chama criarDosagemAction com FormData
 *     (header + comp[0][...] / comp[1][...]) e navega para o detalhe
 *   - submit edit: chama atualizarDosagemAction com `id` + valores editados
 *   - validação client-side (zod): sem número, CAP sem ligante,
 *     XOR material em classe de ligante
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DosagemFormPanel } from "../DosagemFormPanel";
import type { DosagemDetalhe } from "@/lib/projeto_dosagem/schema";

// Mock das Server Actions.
const criarDosagemActionMock = vi.fn();
const atualizarDosagemActionMock = vi.fn();
vi.mock("../actions", () => ({
  criarDosagemAction: (prev: unknown, formData: FormData) =>
    criarDosagemActionMock(prev, formData),
  atualizarDosagemAction: (prev: unknown, formData: FormData) =>
    atualizarDosagemActionMock(prev, formData),
}));

// Mock do useRouter (navegação pós-salvar).
const pushMock = vi.fn();
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

const LIGANTE_A = "00000000-0000-0000-0000-0000000000a1";
const MATERIAL_B = "00000000-0000-0000-0000-0000000000b2";
const JAZIDA_C = "00000000-0000-0000-0000-0000000000c3";

const LIGANTES = [
  {
    id: LIGANTE_A,
    codigo: "CAP-5070",
    nome: "CAP 50/70",
    categoria: "cap_convencional" as const,
    nome_anp_oficial: null,
    descricao_padrao: null,
    norma_referencia: null,
    url_referencia: null,
    ativo: true,
    criado_em: "2026-01-01",
  },
];

const MATERIAIS = [
  {
    id: MATERIAL_B,
    codigo: "BRITA-1",
    nome: "Brita 1",
    categoria: "petreo" as const,
    densidade_solta_t_m3: null,
    densidade_compactada_t_m3: null,
    densidade_real_t_m3: null,
    descricao_padrao: null,
    norma_referencia: null,
    url_referencia: null,
    ativo: true,
    criado_em: "2026-01-01",
  },
];

const ORIGENS = [
  { id: JAZIDA_C, codigo: "JZ-01", nome_curto: "Jazida Primavera", tipo: "pedreira" as const },
];

const DOSAGEM_EDIT: DosagemDetalhe = {
  id: "dos-edit-1",
  project_id: "projeto-1",
  numero: "DOS-2026-001",
  tipo_ligante: "CAP 50/70",
  faixa: "B",
  teor_ligante_alvo: 5.5,
  teor_rap_alvo: 0,
  temperatura_alvo: 155,
  mistura_tipo: "cbuq_tradicional",
  status: "rascunho",
  ativo: true,
  criado_em: "2026-08-30T12:00:00Z",
  aprovado_por: null,
  aprovado_em: null,
  justificativa: null,
  curva: { "3_8": 80.5, "4": 60 },
  componentes: [
    {
      id: "comp-1",
      classe: "CAP",
      ligante_id: LIGANTE_A,
      material_petreo_id: null,
      percentual: 5.5,
      origem_id: null,
      ordem: 1,
    },
  ],
};

/** Preenche o form válido: header + row 0 (AGREGADO) + row 1 (CAP). */
function fillValidForm() {
  fireEvent.change(screen.getByTestId("dosagem-input-numero"), {
    target: { value: "DOS-2026-002" },
  });
  fireEvent.change(screen.getByTestId("dosagem-input-tipo_ligante"), {
    target: { value: "CAP 50/70" },
  });
  // Row 0 (default AGREGADO):
  fireEvent.change(screen.getByTestId("dosagem-comp-0-material_petreo_id"), {
    target: { value: MATERIAL_B },
  });
  fireEvent.change(screen.getByTestId("dosagem-comp-0-percentual"), {
    target: { value: "94.5" },
  });
  // Row 1 (CAP):
  fireEvent.click(screen.getByTestId("dosagem-comp-add"));
  fireEvent.change(screen.getByTestId("dosagem-comp-1-classe"), {
    target: { value: "CAP" },
  });
  fireEvent.change(screen.getByTestId("dosagem-comp-1-ligante_id"), {
    target: { value: LIGANTE_A },
  });
  fireEvent.change(screen.getByTestId("dosagem-comp-1-percentual"), {
    target: { value: "5.5" },
  });
}

describe("DosagemFormPanel", () => {
  beforeEach(() => {
    criarDosagemActionMock.mockReset();
    criarDosagemActionMock.mockResolvedValue({ ok: true, id: "dos-new-1" });
    atualizarDosagemActionMock.mockReset();
    atualizarDosagemActionMock.mockResolvedValue({
      ok: true,
      id: "dos-edit-1",
    });
    pushMock.mockReset();
    refreshMock.mockReset();
  });

  describe("renderização básica", () => {
    it("renderiza painel com campos do mestre, 1 componente default e catálogos", () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      expect(screen.getAllByText("Cadastrar dosagem CBUQ")[0]).toBeInTheDocument();
      expect(screen.getByTestId("dosagem-comp-row-0")).toBeInTheDocument();
      expect(screen.getByTestId("dosagem-comp-add")).toBeInTheDocument();
      expect(screen.getByTestId("dosagem-btn-salvar")).toBeInTheDocument();
      // Catálogo de material renderizado no select da row AGREGADO:
      expect(screen.getByText("Brita 1")).toBeInTheDocument();
      // Trocando a classe para CAP, o select passa a exibir o catálogo de ligantes:
      fireEvent.change(screen.getByTestId("dosagem-comp-0-classe"), {
        target: { value: "CAP" },
      });
      expect(screen.getByText("CAP 50/70")).toBeInTheDocument();
    });

    it("exibe teores live (soma/ligante/RAP) a partir dos componentes", () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      fireEvent.change(screen.getByTestId("dosagem-comp-0-percentual"), {
        target: { value: "100" },
      });
      expect(screen.getByTestId("dosagem-teores-live")).toHaveTextContent(
        /100/
      );
    });

    it("modo edit pré-popula mestre e componentes da dosagem", () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          dosagem={DOSAGEM_EDIT}
          defaultOpen
        />
      );
      expect(screen.getByTestId("dosagem-input-numero")).toHaveValue(
        "DOS-2026-001"
      );
      expect(screen.getByTestId("dosagem-comp-0-classe")).toHaveValue("CAP");
      expect(screen.getByTestId("dosagem-comp-0-ligante_id")).toHaveValue(
        LIGANTE_A
      );
      expect(screen.getByTestId("dosagem-comp-0-percentual")).toHaveValue(5.5);
    });
  });

  describe("grid de componentes (useFieldArray)", () => {
    it("add adiciona row e remove a última", async () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      expect(screen.getByTestId("dosagem-comp-row-0")).toBeInTheDocument();

      fireEvent.click(screen.getByTestId("dosagem-comp-add"));
      expect(screen.getByTestId("dosagem-comp-row-1")).toBeInTheDocument();

      // Remover só aparece com mais de 1 row:
      fireEvent.click(screen.getByTestId("dosagem-comp-1-remove"));
      await waitFor(() => {
        expect(
          screen.queryByTestId("dosagem-comp-row-1")
        ).not.toBeInTheDocument();
      });
    });
  });

  describe("submit create", () => {
    it("form válido chama criarDosagemAction com header + comp[N][...] e navega", async () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      fillValidForm();
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));

      await waitFor(() => {
        expect(criarDosagemActionMock).toHaveBeenCalledTimes(1);
      });
      const fd = criarDosagemActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("numero")).toBe("DOS-2026-002");
      expect(fd.get("tipo_ligante")).toBe("CAP 50/70");
      expect(fd.get("ativo")).toBe("true");
      expect(fd.get("comp[0][classe]")).toBe("AGREGADO");
      expect(fd.get("comp[0][material_petreo_id]")).toBe(MATERIAL_B);
      expect(fd.get("comp[0][percentual]")).toBe("94.5");
      expect(fd.get("comp[1][classe]")).toBe("CAP");
      expect(fd.get("comp[1][ligante_id]")).toBe(LIGANTE_A);
      expect(fd.get("comp[1][percentual]")).toBe("5.5");

      expect(
        await screen.findByTestId("dosagem-form-success")
      ).toBeInTheDocument();
      expect(pushMock).toHaveBeenCalledWith("/estudos/dosagem/dos-new-1");
      expect(refreshMock).toHaveBeenCalled();
    });

    it("sem número mostra erro zod e NÃO chama a action", async () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      // Header vazio, componente com material (só o erro de numero importa):
      fireEvent.change(screen.getByTestId("dosagem-comp-0-material_petreo_id"), {
        target: { value: MATERIAL_B },
      });
      fireEvent.change(screen.getByTestId("dosagem-comp-0-percentual"), {
        target: { value: "100" },
      });
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));

      expect(
        await screen.findByText(/Número é obrigatório/)
      ).toBeInTheDocument();
      expect(criarDosagemActionMock).not.toHaveBeenCalled();
    });

    it("CAP sem ligante mostra erro XOR e NÃO chama a action", async () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          defaultOpen
        />
      );
      fireEvent.change(screen.getByTestId("dosagem-input-numero"), {
        target: { value: "DOS-2026-003" },
      });
      fireEvent.change(screen.getByTestId("dosagem-input-tipo_ligante"), {
        target: { value: "CAP 50/70" },
      });
      fireEvent.change(screen.getByTestId("dosagem-comp-0-classe"), {
        target: { value: "CAP" },
      });
      fireEvent.change(screen.getByTestId("dosagem-comp-0-percentual"), {
        target: { value: "5.5" },
      });
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));

      expect(
        await screen.findByText(/Selecione o ligante/)
      ).toBeInTheDocument();
      expect(criarDosagemActionMock).not.toHaveBeenCalled();
    });
  });

  describe("curva granulométrica de projeto (T-245)", () => {
    it("mostra as 12 peneiras da série, com a retida calculada ao lado do passante", () => {
      render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} defaultOpen />);
      for (const p of ["1", "3_4", "1_2", "3_8", "1_4", "4", "8", "16", "30", "50", "100", "200"]) {
        expect(screen.getByTestId(`dosagem-curva-${p}`)).toBeInTheDocument();
      }
      fireEvent.change(screen.getByTestId("dosagem-curva-4"), { target: { value: "60" } });
      expect(screen.getByTestId("dosagem-curva")).toHaveTextContent("retida 40%");
    });

    it("envia curva[peneira] só das peneiras preenchidas (vírgula decimal aceita)", async () => {
      render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} defaultOpen />);
      fillValidForm();
      fireEvent.change(screen.getByTestId("dosagem-curva-3_8"), { target: { value: "80,5" } });
      fireEvent.change(screen.getByTestId("dosagem-curva-4"), { target: { value: "60" } });
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));
      await waitFor(() => expect(criarDosagemActionMock).toHaveBeenCalledTimes(1));
      const fd = criarDosagemActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("curva[3_8]")).toBe("80,5");
      expect(fd.get("curva[4]")).toBe("60");
      expect(fd.get("curva[200]")).toBeNull();
    });

    it("modo edição pré-popula a curva do traço", () => {
      render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} dosagem={DOSAGEM_EDIT} defaultOpen />);
      expect(screen.getByTestId("dosagem-curva-3_8")).toHaveValue("80,5");
      expect(screen.getByTestId("dosagem-curva-4")).toHaveValue("60");
      expect(screen.getByTestId("dosagem-curva-200")).toHaveValue("");
    });

    it("erro de campo do servidor aparece na peneira", async () => {
      criarDosagemActionMock.mockResolvedValue({ ok: false, error: "Verifique os campos destacados.", fieldErrors: { "curva.4": "O passante não pode crescer da peneira maior para a menor" } });
      render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} defaultOpen />);
      fillValidForm();
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));
      expect(await screen.findByText(/não pode crescer/)).toBeInTheDocument();
    });
  });

  describe("submit edit", () => {
    it("chama atualizarDosagemAction com id e valor editado", async () => {
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          dosagem={DOSAGEM_EDIT}
          defaultOpen
        />
      );
      fireEvent.change(screen.getByTestId("dosagem-comp-0-percentual"), {
        target: { value: "6.0" },
      });
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));

      await waitFor(() => {
        expect(atualizarDosagemActionMock).toHaveBeenCalledTimes(1);
      });
      const fd = atualizarDosagemActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("id")).toBe("dos-edit-1");
      expect(fd.get("comp[0][percentual]")).toBe("6");

      expect(
        await screen.findByTestId("dosagem-form-success")
      ).toBeInTheDocument();
      expect(pushMock).toHaveBeenCalledWith("/estudos/dosagem/dos-edit-1");
    });

    it("erro de servidor é exibido (não navega)", async () => {
      atualizarDosagemActionMock.mockResolvedValue({
        ok: false,
        error: "Acesso negado neste projeto.",
      });
      render(
        <DosagemFormPanel
          ligantes={LIGANTES}
          materiaisPetreos={MATERIAIS}
          origens={ORIGENS}
          dosagem={DOSAGEM_EDIT}
          defaultOpen
        />
      );
      fireEvent.click(screen.getByTestId("dosagem-btn-salvar"));

      expect(
        await screen.findByTestId("dosagem-form-server-error")
      ).toHaveTextContent(/Acesso negado/);
      expect(pushMock).not.toHaveBeenCalled();
    });
  });
});
