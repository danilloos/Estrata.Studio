/**
 * Testes do EnsaioCampoFormPanel (T-61.4 — fecha gap: único painel
 * offline-wired do T-60 sem suite própria).
 *
 * Cobertura:
 *   - renderização master-detail (form + botão add CP)
 *   - submit ONLINE happy-path: chama createEnsaioCampoAction com FormData
 *     (header + cp[0][...]) e mostra sucesso
 *   - caminho OFFLINE (T-60): navigator.onLine=false → enfileira no store
 *     (mock) e mostra "salvo OFFLINE" sem chamar a action
 *   - validação client-side: sem CP mostra erro "Adicione pelo menos 1"
 *   - CP add/remove via useFieldArray
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EnsaioCampoFormPanel } from "../EnsaioCampoFormPanel";

// Mock da Server Action createEnsaioCampoAction.
const createEnsaioCampoActionMock = vi.fn();
vi.mock("../actions", () => ({
  createEnsaioCampoAction: (prev: unknown, formData: FormData) =>
    createEnsaioCampoActionMock(prev, formData),
}));

// T-60: mock do store offline (fila IndexedDB) — MemoryStore capturável.
const offlineStore = new Map<string, Record<string, unknown>>();
vi.mock("@/lib/offline/db", () => ({
  openOfflineStore: async () => ({
    all: async () => [...offlineStore.values()],
    put: async (op: Record<string, unknown>) =>
      void offlineStore.set(op.id as string, op),
    delete: async (id: string) => void offlineStore.delete(id),
    clear: async () => void offlineStore.clear(),
  }),
}));

const APLICACOES = [
  { id: "550e8400-e29b-41d4-a716-446655440000", nome: "Aplicação 2026-08-10" },
];

/** Preenche o form válido (header + 1 CP). */
function fillValidForm() {
  fireEvent.change(screen.getByTestId("ensaio-campo-rodovia"), {
    target: { value: "BR-116" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-km_inicial"), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-km_final"), {
    target: { value: "11" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-latitude"), {
    target: { value: "-20.5" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-longitude"), {
    target: { value: "-45.6" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-data_ensaio"), {
    target: { value: "2026-08-16" },
  });
  // 1º CP (grid default tem 1 row — BASE_DEFAULTS corpos_prova[1]):
  fireEvent.change(screen.getByTestId("ensaio-campo-cp-0-cp_numero"), {
    target: { value: "CP-01" },
  });
  fireEvent.change(screen.getByTestId("ensaio-campo-cp-0-data_extracao"), {
    target: { value: "2026-08-16" },
  });
  fireEvent.change(
    screen.getByTestId("ensaio-campo-cp-0-densidade_cp_extraido"),
    { target: { value: "2.350" } }
  );
  fireEvent.change(
    screen.getByTestId("ensaio-campo-cp-0-densidade_dosagem_laboratorio"),
    { target: { value: "2.400" } }
  );
}

describe("EnsaioCampoFormPanel", () => {
  beforeEach(() => {
    createEnsaioCampoActionMock.mockReset();
    createEnsaioCampoActionMock.mockResolvedValue({
      ok: true,
      ensaioCampoId: "ec-new",
    });
    offlineStore.clear();
    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
  });

  describe("renderização básica", () => {
    it("renderiza painel com campos do trecho e grid de CP", () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      // Painel identificado pelo título (FormPanel só repassa testid via prop `testId`)
      expect(
        screen.getAllByText("Cadastrar ensaio de campo")[0]
      ).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-campo-trecho-fields")).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-campo-cp-row-0")).toBeInTheDocument();
      expect(screen.getByTestId("ensaio-campo-add-cp")).toBeInTheDocument();
    });

    it("o exemplo do número do CP é o código da peça extraída da pista (CPA-0001)", () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      expect(screen.getByTestId("ensaio-campo-cp-0-cp_numero")).toHaveAttribute("placeholder", "CPA-0001");
    });

    it("renderiza select de aplicações com option do catálogo", () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      const select = screen.getByTestId("ensaio-campo-aplicacao_id");
      expect(select).toBeInTheDocument();
      expect(
        screen.getByText("Aplicação 2026-08-10")
      ).toBeInTheDocument();
    });
  });

  describe("submit ONLINE (fast-path)", () => {
    it("form válido chama createEnsaioCampoAction com header + cp[0]", async () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      fillValidForm();
      fireEvent.click(screen.getByTestId("ensaio-campo-submit"));

      await waitFor(() => {
        expect(createEnsaioCampoActionMock).toHaveBeenCalledTimes(1);
      });
      const fd = createEnsaioCampoActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("rodovia")).toBe("BR-116");
      expect(fd.get("km_inicial")).toBe("10");
      expect(fd.get("cp[0][cp_numero]")).toBe("CP-01");
      expect(fd.get("cp[0][densidade_cp_extraido]")).toBe("2.35");

      expect(
        await screen.findByTestId("ensaio-campo-form-success")
      ).toHaveTextContent(/Ensaio de campo salvo/);
      expect(offlineStore.size).toBe(0); // nada enfileirado online
    });

    it("sem CP preenchido mostra erro de validação (zod)", async () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      // Header válido, CP vazio:
      fireEvent.change(screen.getByTestId("ensaio-campo-rodovia"), {
        target: { value: "BR-116" },
      });
      fireEvent.change(screen.getByTestId("ensaio-campo-km_inicial"), {
        target: { value: "10" },
      });
      fireEvent.change(screen.getByTestId("ensaio-campo-km_final"), {
        target: { value: "11" },
      });
      fireEvent.change(screen.getByTestId("ensaio-campo-latitude"), {
        target: { value: "-20.5" },
      });
      fireEvent.change(screen.getByTestId("ensaio-campo-longitude"), {
        target: { value: "-45.6" },
      });
      fireEvent.change(screen.getByTestId("ensaio-campo-data_ensaio"), {
        target: { value: "2026-08-16" },
      });
      fireEvent.click(screen.getByTestId("ensaio-campo-submit"));

      expect(
        await screen.findByText(/Nº do CP é obrigatório/)
      ).toBeInTheDocument();
      expect(createEnsaioCampoActionMock).not.toHaveBeenCalled();
    });
  });

  describe("submit OFFLINE (T-60 — fila IndexedDB)", () => {
    it("offline: enfileira em vez de chamar a action e mostra salvo OFFLINE", async () => {
      Object.defineProperty(navigator, "onLine", {
        value: false,
        configurable: true,
      });
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      fillValidForm();
      fireEvent.click(screen.getByTestId("ensaio-campo-submit"));

      await waitFor(() => {
        expect(offlineStore.size).toBe(1);
      });
      // action online NÃO foi chamada
      expect(createEnsaioCampoActionMock).not.toHaveBeenCalled();
      // feedback otimista
      expect(
        await screen.findByTestId("ensaio-campo-form-success")
      ).toHaveTextContent(/OFFLINE/i);

      // op enfileirada com kind correto e UUIDs client preenchidos
      const [op] = [...offlineStore.values()] as Array<{
        kind: string;
        payload: {
          entries: Record<string, string>;
          trechoId: string;
          ensaioCampoId: string;
          cpIds: string[];
        };
      }>;
      expect(op.kind).toBe("ensaio_campo_create");
      expect(op.payload.entries["rodovia"]).toBe("BR-116");
      expect(op.payload.trechoId).toMatch(/^[0-9a-f-]{36}$/);
      expect(op.payload.ensaioCampoId).toMatch(/^[0-9a-f-]{36}$/);
      expect(op.payload.cpIds).toHaveLength(1);
    });
  });

  describe("grid de CPs (useFieldArray)", () => {
    it("add CP adiciona row e remove a última", async () => {
      render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);
      expect(screen.getByTestId("ensaio-campo-cp-row-0")).toBeInTheDocument();

      fireEvent.click(screen.getByTestId("ensaio-campo-add-cp"));
      expect(screen.getByTestId("ensaio-campo-cp-row-1")).toBeInTheDocument();

      // botão remover é renderizado quando há mais de 1 CP (onRemove definido)
      fireEvent.click(screen.getByTestId("ensaio-campo-cp-1-remove"));
      await waitFor(() => {
        expect(
          screen.queryByTestId("ensaio-campo-cp-row-1")
        ).not.toBeInTheDocument();
      });
    });
  });
});
