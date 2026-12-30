import { describe, expect, it } from "vitest";
import {
  avisoFotoFechamento,
  erroFechamento,
  erroInstante,
  instanteDeBrasilia,
  motivoSemExtrair,
  motivoSemFechar,
  paraCampoLocal,
} from "../extracao";

const base = { podeEscrever: true, extraidoEm: null, tapadoEm: null, temFotoPista: true, temFotoTapamento: true };

describe("instanteDeBrasilia — campo de data e hora da tela para timestamptz", () => {
  it("lê a hora digitada como horário de Brasília (UTC-3) e devolve o instante com o deslocamento", () => {
    expect(instanteDeBrasilia("2026-12-24T14:30")).toBe("2026-12-24T14:30:00-03:00");
    // 22h em Brasília já é o dia seguinte em UTC: o servidor roda em UTC e não pode virar o dia.
    expect(new Date(instanteDeBrasilia("2026-12-24T22:30")!).toISOString()).toBe("2026-12-25T01:30:00.000Z");
  });

  it("recusa texto fora do formato e dia que não existe", () => {
    expect(instanteDeBrasilia("")).toBeNull();
    expect(instanteDeBrasilia("24/12/2026 14:30")).toBeNull();
    expect(instanteDeBrasilia("2026-12-24")).toBeNull();
    expect(instanteDeBrasilia("2026-12-24T25:00")).toBeNull();
    expect(instanteDeBrasilia("2026-02-31T10:00")).toBeNull();
  });
});

describe("paraCampoLocal — timestamptz do banco para o campo da tela", () => {
  it("mostra o horário de Brasília, não o de UTC", () => {
    expect(paraCampoLocal("2026-12-25T01:30:00.000Z")).toBe("2026-12-24T22:30");
    expect(paraCampoLocal(new Date("2026-12-24T17:30:00Z"))).toBe("2026-12-24T14:30");
  });

  it("ida e volta: o que se grava volta igual", () => {
    const local = "2026-03-05T08:07";
    expect(paraCampoLocal(instanteDeBrasilia(local)!)).toBe(local);
  });
});

describe("erroInstante", () => {
  const agora = new Date("2026-12-24T18:00:00Z"); // 15:00 em Brasília
  it("aceita agora e até 5 minutos à frente do relógio", () => {
    expect(erroInstante("2026-12-24T15:03:00-03:00", agora)).toBeNull();
  });
  it("recusa data e hora no futuro", () => {
    expect(erroInstante("2026-12-24T15:30:00-03:00", agora)).toBe("A data e a hora não podem estar no futuro.");
  });
});

describe("erroFechamento — nunca antes da extração", () => {
  it("recusa fechamento antes da extração e diz quando foi extraído", () => {
    expect(erroFechamento("2026-12-24T14:00:00-03:00", "2026-12-24T13:59:00-03:00")).toBe(
      "O fechamento não pode ser antes da extração (24/12/2026 14:00)."
    );
  });
  it("aceita no mesmo minuto e depois", () => {
    expect(erroFechamento("2026-12-24T14:00:00-03:00", "2026-12-24T14:00:00-03:00")).toBeNull();
    expect(erroFechamento("2026-12-24T14:00:00-03:00", "2026-12-25T08:00:00-03:00")).toBeNull();
  });
});

describe("motivoSemExtrair — por que o botão está desabilitado", () => {
  it("sem foto da pista, diz para anexar", () => {
    expect(motivoSemExtrair({ ...base, temFotoPista: false })).toBe("Anexe a foto da pista para marcar como extraído.");
  });
  it("já extraído, diz que já foi", () => {
    expect(motivoSemExtrair({ ...base, extraidoEm: "2026-12-24T17:00:00Z" })).toBe("Este testemunho já foi marcado como extraído.");
  });
  it("papel só de consulta, diz isso primeiro", () => {
    expect(motivoSemExtrair({ ...base, podeEscrever: false, temFotoPista: false })).toBe(
      "Seu papel nesta concessão é só de consulta."
    );
  });
  it("tudo certo: nenhum motivo", () => {
    expect(motivoSemExtrair(base)).toBeNull();
  });
});

describe("motivoSemFechar", () => {
  it("antes da extração, diz para extrair antes", () => {
    expect(motivoSemFechar(base)).toBe("Marque o testemunho como extraído antes de registrar o fechamento.");
  });
  it("fechamento já registrado", () => {
    expect(motivoSemFechar({ ...base, extraidoEm: "2026-12-24T17:00:00Z", tapadoEm: "2026-12-24T18:00:00Z" })).toBe(
      "O fechamento do furo já foi registrado."
    );
  });
  it("papel só de consulta", () => {
    expect(motivoSemFechar({ ...base, podeEscrever: false })).toBe("Seu papel nesta concessão é só de consulta.");
  });
  it("extraído e sem fechamento: livre, mesmo sem a foto do fechamento (só avisa)", () => {
    expect(motivoSemFechar({ ...base, extraidoEm: "2026-12-24T17:00:00Z", temFotoTapamento: false })).toBeNull();
  });
});

describe("avisoFotoFechamento — pede a foto e não trava", () => {
  it("avisa quando o testemunho foi extraído e falta a foto do fechamento", () => {
    expect(avisoFotoFechamento({ ...base, extraidoEm: "2026-12-24T17:00:00Z", temFotoTapamento: false })).toBe(
      "Falta a foto do fechamento do furo. Você pode registrar o fechamento assim mesmo e anexar a foto depois."
    );
  });
  it("não avisa com a foto, nem antes da extração", () => {
    expect(avisoFotoFechamento({ ...base, extraidoEm: "2026-12-24T17:00:00Z" })).toBeNull();
    expect(avisoFotoFechamento({ ...base, temFotoTapamento: false })).toBeNull();
  });
});
