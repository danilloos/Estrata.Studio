import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import type { TarefaDetalhe, TarefaMinhaRow } from "@/lib/tarefa/schema";
import { TarefaModal } from "../TarefaModal";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../actions", () => ({
  createTarefaAction: vi.fn(),
  criarSubtarefaAction: vi.fn(),
  excluirSubtarefaAction: vi.fn(),
  toggleSubtarefaAction: vi.fn(),
  updateTarefaAction: vi.fn(),
}));
vi.mock("@/lib/tarefa/actions", () => ({
  comentarTarefaAction: vi.fn(),
  anexarArquivoTarefaAction: vi.fn(),
  excluirAnexoTarefaAction: vi.fn(),
}));
vi.mock("../TarefaFormPanel", () => ({
  TarefaFormPanel: () => <div data-testid="tarefa-form-stub" />,
}));

const TAREFA: TarefaMinhaRow = {
  id: "t-1",
  tenant_id: "tn",
  obra_id: "ob",
  titulo: "Revisar laudo",
  descricao: "Conferir o laudo do lote",
  status: "aberta",
  prioridade: "media",
  origem_tipo: "manual",
  origem_id: null,
  origem_href: null,
  data_inicio_planejada: null,
  data_fim_planejada: null,
  data_conclusao: null,
  concluida_por: null,
  criado_por: null,
  criado_em: "2026-08-16T10:00:00Z",
  atualizado_em: "2026-08-16T10:00:00Z",
  meu_papel: "responsavel",
  posicao: 1,
};

const DETALHE: TarefaDetalhe = {
  tarefa: TAREFA,
  atribuicoes: [],
  subtarefas: [
    {
      id: "s-1",
      tarefa_id: "t-1",
      ordem: 1,
      titulo: "Passo um",
      concluida: false,
      concluida_por: null,
      concluida_em: null,
      criado_por: null,
    },
  ],
  comentarios: [],
  timeline: [],
  anexos: [],
};

function montar(podeEscrever: boolean) {
  return render(
    <PodeEscreverProvider podeEscrever={podeEscrever}>
      <TarefaModal open onOpenChange={vi.fn()} membros={[]} detalhe={DETALHE} />
    </PodeEscreverProvider>,
  );
}

describe("TarefaModal — papel leitor (T-214 D2)", () => {
  it("quem escreve ve form, sub-tarefas editaveis e anexar", () => {
    montar(true);
    expect(screen.getByTestId("tarefa-form-stub")).toBeInTheDocument();
    expect(screen.getByTestId("subtarefa-nova")).toBeInTheDocument();
    expect(screen.getByTestId("subtarefa-check-1")).toBeInTheDocument();
    expect(screen.getByTestId("subtarefa-excluir-1")).toBeInTheDocument();
    expect(screen.getByTestId("anexo-input")).toBeInTheDocument();
  });

  it("leitor nao ve form, adicionar/concluir/excluir sub-tarefa nem anexar", () => {
    montar(false);
    expect(screen.queryByTestId("tarefa-form-stub")).toBeNull();
    expect(screen.queryByTestId("subtarefa-nova")).toBeNull();
    expect(screen.queryByTestId("subtarefa-btn-add")).toBeNull();
    expect(screen.queryByTestId("subtarefa-check-1")).toBeNull();
    expect(screen.queryByTestId("subtarefa-excluir-1")).toBeNull();
    expect(screen.queryByTestId("anexo-input")).toBeNull();
    expect(screen.queryByTestId("anexo-btn-enviar")).toBeNull();
    // leitura continua: titulo da sub-tarefa e descricao
    expect(screen.getByText("Passo um")).toBeInTheDocument();
    expect(screen.getByText("Conferir o laudo do lote")).toBeInTheDocument();
  });

  it("leitor nao ve campo de comentario no chat", () => {
    montar(false);
    fireEvent.click(screen.getByTestId("tarefa-modal-aba-chat"));
    expect(screen.getByTestId("tarefa-modal-chat")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-textarea")).toBeNull();
    expect(screen.queryByTestId("chat-btn-enviar")).toBeNull();
  });
});

describe("TarefaModal — linha do tempo", () => {
  it("mostra a trilha em ordem cronológica, com autor e hora de Brasília, só leitura", () => {
    const detalhe: TarefaDetalhe = {
      ...DETALHE,
      timeline: [
        { ts: "2026-12-15T15:30:00Z", user_id: "u", autor_nome: "Gabriela Gestora", acao: "UPDATE", antes: { status: "aberta" }, depois: { status: "em_andamento" } },
        { ts: "2026-12-15T02:10:00Z", user_id: "u", autor_nome: "Gabriela Gestora", acao: "INSERT", antes: null, depois: { status: "aberta" } },
      ],
    };
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <TarefaModal open onOpenChange={vi.fn()} membros={[]} detalhe={detalhe} />
      </PodeEscreverProvider>,
    );
    const itens = screen.getAllByTestId("tarefa-timeline-item");
    expect(itens).toHaveLength(2);
    expect(itens[0].textContent).toContain("14/12/2026 23:10");
    expect(itens[0].textContent).toContain("Tarefa criada");
    expect(itens[1].textContent).toContain("Gabriela Gestora");
    expect(itens[1].textContent).toContain("Status: Aberta → Em andamento");
    expect(screen.getByTestId("tarefa-timeline").querySelector("button, input")).toBeNull();
  });

  it("sem eventos visíveis: aviso, não some em silêncio", () => {
    montar(false);
    expect(screen.getByTestId("tarefa-timeline").textContent).toMatch(/Sem histórico/);
  });
});
