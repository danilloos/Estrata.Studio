import { describe, expect, it } from "vitest";
import { montarLinhaDoTempo } from "../timeline";
import type { TarefaTimelineEvent } from "../schema";

const ev = (p: Partial<TarefaTimelineEvent>): TarefaTimelineEvent => ({
  ts: "2026-12-15T15:30:00Z",
  user_id: "u1",
  acao: "UPDATE",
  antes: null,
  depois: null,
  ...p,
});

describe("montarLinhaDoTempo", () => {
  it("ordena do mais antigo ao mais novo e formata hora de Brasília", () => {
    const l = montarLinhaDoTempo(
      [
        ev({ ts: "2026-12-15T15:30:00Z", acao: "UPDATE", antes: { status: "aberta" }, depois: { status: "em_andamento" } }),
        ev({ ts: "2026-12-15T02:10:00Z", acao: "INSERT", depois: { status: "aberta" } }),
      ],
      { u1: "Gabriela Gestora" }
    );
    expect(l.map((x) => x.texto)).toEqual(["Tarefa criada", "Status: Aberta → Em andamento"]);
    expect(l[0].quando).toBe("14/12/2026 23:10");
    expect(l[1].quando).toBe("15/12/2026 12:30");
    expect(l[0].autor).toBe("Gabriela Gestora");
  });

  it("lista só os campos que mudaram, ignora ruído e traduz valores", () => {
    const [x] = montarLinhaDoTempo(
      [
        ev({
          antes: { prioridade: "baixa", data_fim_planejada: null, atualizado_em: "a", posicao: 1 },
          depois: { prioridade: "urgente", data_fim_planejada: "2026-12-20", atualizado_em: "b", posicao: 2 },
        }),
      ],
      {}
    );
    expect(x.texto).toBe("Prioridade: Baixa → Urgente; Término planejado: vazio → 20/12/2026");
  });

  it("autor desconhecido e atualização sem campo relevante", () => {
    const l = montarLinhaDoTempo(
      [
        ev({ user_id: null, antes: { posicao: 1 }, depois: { posicao: 2 } }),
        ev({ user_id: "zz", acao: "DELETE", antes: { status: "aberta" } }),
      ],
      {}
    );
    expect(l[0].autor).toBe("Sistema");
    expect(l[0].texto).toBe("Tarefa atualizada");
    expect(l[1].autor).toBe("Usuário");
    expect(l[1].texto).toBe("Tarefa excluída");
  });
});
