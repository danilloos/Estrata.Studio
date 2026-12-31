/**
 * Testes do GradeTableLogRows (T-40.NN.6).
 *
 * Cobre:
 *   - Render de N linhas × colunas (input + calculadas)
 *   - Adicionar linha (onChange com array +1)
 *   - Remover linha (onChange com array -1, índice correto)
 *   - Editar célula de input (onChange preserva outras linhas)
 *   - Coluna calculada usa calcularLinhasLog (não editável, valor derivado)
 *   - Coluna calculada usa atributosContext (caso FE24 fator_correcao)
 *   - Limite maxLinhas desabilita "Adicionar linha"
 *   - Modo somente-leitura esconde botões add/remove
 *   - Estado vazio (0 linhas) mostra mensagem
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GradeTableLogRows } from "../GradeTableLogRows";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

function buildCampo(overrides: Partial<Campo> = {}): Campo {
  return {
    name: "registros",
    label: "Registros",
    tipo: "table_log_rows",
    required: false,
    logRowsConfig: {
      maxLinhas: 3,
      colunas: [
        { name: "temp_1", label: "1ª leitura", tipo: "number" },
        { name: "temp_2", label: "2ª leitura", tipo: "number" },
        {
          name: "temp_media",
          label: "Média",
          tipo: "number",
          formula_expr: "(temp_1 + temp_2) / 2",
        },
      ],
    },
    ...overrides,
  };
}

describe("GradeTableLogRows — render", () => {
  it("a largura das colunas não alarga a grade de fora: o cabeçalho da ficha continua na tela", () => {
    render(
      <GradeTableLogRows campo={buildCampo()} value={[{}]} severidade={null} isReadOnly={false} atributosContext={{}} onChange={() => {}} />
    );
    const caixa = screen.getByTestId("grade-table-log-rows-registros");
    expect(caixa.className).toContain("contain-inline-size");
    expect(caixa.querySelector("table")!.parentElement!.className).toContain("overflow-x-auto");
  });

  it("estado vazio mostra mensagem 'Nenhum registro ainda'", () => {
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={undefined}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    expect(
      screen.getByTestId("grade-table-log-rows-empty-registros")
    ).toBeDefined();
    expect(screen.getByTestId("grade-table-log-rows-count-registros").textContent).toContain(
      "0"
    );
  });

  it("renderiza 1 linha com inputs para colunas editáveis", () => {
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 150, temp_2: 152 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    const input1 = screen.getByTestId(
      "grade-table-log-rows-input-registros-0-temp_1"
    ) as HTMLInputElement;
    expect(input1.value).toBe("150");
  });

  it("coluna calculada renderiza valor derivado, não input", () => {
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 150, temp_2: 152 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    const cell = screen.getByTestId(
      "grade-table-log-rows-cell-registros-0-temp_media"
    );
    expect(cell.textContent).toBe("151");
    expect(
      screen.queryByTestId("grade-table-log-rows-input-registros-0-temp_media")
    ).toBeNull();
  });
});

describe("GradeTableLogRows — contador (T-248)", () => {
  const contador = (value: unknown, campo = buildCampo()) => {
    const { unmount } = render(
      <GradeTableLogRows campo={campo} value={value} severidade={null} isReadOnly={false} atributosContext={{}} onChange={() => {}} />
    );
    const texto = screen.getByTestId("grade-table-log-rows-count-registros").textContent?.replace(/\s+/g, " ").trim();
    unmount();
    return texto;
  };

  it("sem limite: 1 linha no singular, 2 no plural", () => {
    const sem = { ...buildCampo(), logRowsConfig: { ...buildCampo().logRowsConfig!, maxLinhas: undefined } };
    expect(contador([{}], sem)).toBe("1 linha");
    expect(contador([{}, {}], sem)).toBe("2 linhas");
  });

  it("com limite, 'N / M linhas' (o limite é plural)", () => {
    const com = { ...buildCampo(), logRowsConfig: { ...buildCampo().logRowsConfig!, maxLinhas: 10 } };
    expect(contador([{}], com)).toBe("1 / 10 linhas");
  });
});

describe("GradeTableLogRows — add/remove linha", () => {
  it("Adicionar linha chama onChange com array +1 (linha vazia)", () => {
    const onChange = vi.fn();
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 150, temp_2: 152 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByTestId("grade-table-log-rows-add-registros"));
    expect(onChange).toHaveBeenCalledWith([{ temp_1: 150, temp_2: 152 }, {}]);
  });

  it("Remover linha 0 de 2 preserva só a linha 1", () => {
    const onChange = vi.fn();
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 100, temp_2: 100 }, { temp_1: 200, temp_2: 200 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByTestId("grade-table-log-rows-remove-registros-0"));
    expect(onChange).toHaveBeenCalledWith([{ temp_1: 200, temp_2: 200 }]);
  });

  it("editar célula preserva as outras linhas inalteradas", () => {
    const onChange = vi.fn();
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 100, temp_2: 100 }, { temp_1: 200, temp_2: 200 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={onChange}
      />
    );
    fireEvent.change(
      screen.getByTestId("grade-table-log-rows-input-registros-1-temp_1"),
      { target: { value: "999" } }
    );
    expect(onChange).toHaveBeenCalledWith([
      { temp_1: 100, temp_2: 100 },
      { temp_1: 999, temp_2: 200 },
    ]);
  });

  it("limite maxLinhas desabilita botão Adicionar linha", () => {
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{}, {}, {}]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    const btn = screen.getByTestId(
      "grade-table-log-rows-add-registros"
    ) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("modo somente-leitura esconde botões add/remove", () => {
    render(
      <GradeTableLogRows
        campo={buildCampo()}
        value={[{ temp_1: 100, temp_2: 100 }]}
        severidade={null}
        isReadOnly={true}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    expect(screen.queryByTestId("grade-table-log-rows-add-registros")).toBeNull();
    expect(
      screen.queryByTestId("grade-table-log-rows-remove-registros-0")
    ).toBeNull();
  });
});

describe("GradeTableLogRows — atributosContext (caso FE24 fator_correcao)", () => {
  const campoFE24Like = buildCampo({
    logRowsConfig: {
      colunas: [
        { name: "h", label: "H", tipo: "number" },
        {
          name: "d_mm",
          label: "D (mm)",
          tipo: "number",
          formula_expr: "h * fator_correcao",
        },
      ],
    },
  });

  it("usa atributosContext para resolver constante de ficha na fórmula", () => {
    render(
      <GradeTableLogRows
        campo={campoFE24Like}
        value={[{ h: 10 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{ fator_correcao: 3 }}
        onChange={() => {}}
      />
    );
    const cell = screen.getByTestId(
      "grade-table-log-rows-cell-registros-0-d_mm"
    );
    expect(cell.textContent).toBe("30");
  });

  it("atributosContext sem fator_correcao renderiza '—' (null propagation)", () => {
    render(
      <GradeTableLogRows
        campo={campoFE24Like}
        value={[{ h: 10 }]}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    const cell = screen.getByTestId(
      "grade-table-log-rows-cell-registros-0-d_mm"
    );
    expect(cell.textContent).toBe("—");
  });
});

describe("GradeTableLogRows — tooltip normativo no cabeçalho", () => {
  it("cabeçalho da coluna com tooltip tem title igual ao texto; sem tooltip, sem title", () => {
    const campo = buildCampo({
      logRowsConfig: {
        colunas: [
          {
            name: "temp_1",
            label: "1ª leitura",
            tipo: "number",
            tooltip: "±5 °C da temperatura de projeto",
          },
          { name: "temp_2", label: "2ª leitura", tipo: "number" },
        ],
      },
    });
    render(
      <GradeTableLogRows
        campo={campo}
        value={undefined}
        severidade={null}
        isReadOnly={false}
        atributosContext={{}}
        onChange={() => {}}
      />
    );
    const th1 = screen.getByRole("columnheader", { name: /1ª leitura/ });
    const th2 = screen.getByRole("columnheader", { name: /2ª leitura/ });
    expect(th1.getAttribute("title")).toBe("±5 °C da temperatura de projeto");
    expect(th2.hasAttribute("title")).toBe(false);
  });
});

// T-227 S3a: o limite configurado vem do contexto e não pode ser sobrescrito
// por um campo da linha com o mesmo nome (mesma regra da grade: lim_* por último).
describe("GradeTableLogRows — limites configurados", () => {
  it("usa o lim_* do contexto mesmo que a linha traga um lim_* forjado", () => {
    const campo = buildCampo({
      logRowsConfig: {
        maxLinhas: 3,
        colunas: [
          { name: "temp_1", label: "1ª leitura", tipo: "number" },
          { name: "status_t", label: "Status", tipo: "number", formula_expr: "temp_1 >= lim_min_c ? 1 : 0" },
        ],
      },
    });
    render(
      <GradeTableLogRows
        campo={campo}
        value={[{ temp_1: 150, lim_min_c: 100 }]}
        severidade={null}
        isReadOnly={true}
        atributosContext={{ lim_min_c: 160 }}
        onChange={() => {}}
      />
    );
    expect(screen.getByTestId("grade-table-log-rows-cell-registros-0-status_t").textContent).toContain("0");
  });
});
