import { describe, it, expect } from "vitest";
import { autorDaVersao } from "../versao";

const UUID = "9f1c2d3e-aaaa-4bbb-8ccc-0123456789ab";

describe("autorDaVersao (T-248)", () => {
  it("usa o nome quando a consulta resolveu", () => {
    expect(autorDaVersao({ alterado_por: UUID, alterado_por_nome: "Maria Souza" })).toBe("Maria Souza");
  });

  it("nunca mostra o UUID do autor", () => {
    expect(autorDaVersao({ alterado_por: UUID, alterado_por_nome: null })).toBe("—");
    expect(autorDaVersao({ alterado_por: UUID })).toBe("—");
  });

  it("autor que não é UUID (e-mail de fixture ou conta externa) aparece como está", () => {
    expect(autorDaVersao({ alterado_por: "maria@pavicycle.dev", alterado_por_nome: null })).toBe("maria@pavicycle.dev");
  });

  it("sem autor, traço", () => {
    expect(autorDaVersao({ alterado_por: null })).toBe("—");
  });
});
