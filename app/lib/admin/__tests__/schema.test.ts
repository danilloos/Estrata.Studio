import { describe, it, expect } from "vitest";
import { calcularDiff, convidarUsuarioSchema, projetoFormSchema } from "../schema";

describe("projetoFormSchema — nome (P-10)", () => {
  const base = { nome: "Concessão Modelo", codigo: "", status: "ativo" };

  // Q-08 (r2): espaços internos seguidos viram um só, para criar e renomear (o índice do banco só faz btrim).
  it("junta espaços internos seguidos em um", () => {
    const r = projetoFormSchema.parse({ ...base, nome: "  Projeto   Alfa \t Beta  " });
    expect(r.nome).toBe("Projeto Alfa Beta");
  });

  it("'Projeto   Alfa' e 'Projeto Alfa' viram o mesmo nome (também no renomear)", () => {
    const criar = projetoFormSchema.parse({ ...base, nome: "Projeto   Alfa" }).nome;
    const renomear = projetoFormSchema.pick({ nome: true }).parse({ nome: "Projeto Alfa" }).nome;
    expect(criar).toBe(renomear);
  });

  it("aceita 120 caracteres", () => {
    expect(projetoFormSchema.safeParse({ ...base, nome: "a".repeat(120) }).success).toBe(true);
  });

  it("recusa mais de 120 com frase própria", () => {
    const r = projetoFormSchema.safeParse({ ...base, nome: "a".repeat(121) });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Nome deve ter no máximo 120 caracteres.");
  });
});

describe("convidarUsuarioSchema", () => {
  const base = {
    email: "novo@cliente.com",
    nome: "Ana Silva",
    projeto_id: "11111111-1111-1111-1111-111111111111",
    role: "operador",
  };

  it("aceita um convite válido", () => {
    expect(convidarUsuarioSchema.safeParse(base).success).toBe(true);
  });

  it("rejeita e-mail inválido", () => {
    const result = convidarUsuarioSchema.safeParse({ ...base, email: "não-é-email" });
    expect(result.success).toBe(false);
  });

  it("rejeita nome curto demais", () => {
    const result = convidarUsuarioSchema.safeParse({ ...base, nome: "A" });
    expect(result.success).toBe(false);
  });

  it("rejeita projeto_id que não é uuid", () => {
    const result = convidarUsuarioSchema.safeParse({ ...base, projeto_id: "abc" });
    expect(result.success).toBe(false);
  });

  it("rejeita role fora do enum", () => {
    const result = convidarUsuarioSchema.safeParse({ ...base, role: "superadmin" });
    expect(result.success).toBe(false);
  });
});

describe("calcularDiff", () => {
  it("INSERT — antes null, mostra tudo que veio em depois", () => {
    const diffs = calcularDiff(null, { nome: "Ana", is_tenant_admin: false });
    expect(diffs).toEqual([
      { campo: "is_tenant_admin", antes: null, depois: "false" },
      { campo: "nome", antes: null, depois: "Ana" },
    ]);
  });

  it("DELETE — depois null, mostra o que sumiu", () => {
    const diffs = calcularDiff({ nome: "Ana" }, null);
    expect(diffs).toEqual([{ campo: "nome", antes: "Ana", depois: null }]);
  });

  it("UPDATE — só os campos que mudaram", () => {
    const diffs = calcularDiff(
      { nome: "Ana", status: "rascunho", tenant_id: "t1" },
      { nome: "Ana", status: "válido", tenant_id: "t1" }
    );
    expect(diffs).toEqual([{ campo: "status", antes: "rascunho", depois: "válido" }]);
  });

  it("nenhum campo mudou → array vazio", () => {
    expect(calcularDiff({ nome: "Ana" }, { nome: "Ana" })).toEqual([]);
  });

  it("oculta atualizado_em/criado_em/id/tenant_id/project_id do ruído", () => {
    const diffs = calcularDiff(
      { id: "1", tenant_id: "t1", project_id: "p1", criado_em: "a", atualizado_em: "a" },
      { id: "1", tenant_id: "t1", project_id: "p1", criado_em: "a", atualizado_em: "b" }
    );
    expect(diffs).toEqual([]);
  });

  it("normaliza número e boolean para string comparável", () => {
    const diffs = calcularDiff({ gc: 96.4 }, { gc: 97.6 });
    expect(diffs).toEqual([{ campo: "gc", antes: "96.4", depois: "97.6" }]);
  });

  it("normaliza objeto/array para JSON — não quebra em campo estruturado", () => {
    const diffs = calcularDiff(
      { rodovias: ["BR-116"] },
      { rodovias: ["BR-116", "BR-381"] }
    );
    expect(diffs).toEqual([
      { campo: "rodovias", antes: '["BR-116"]', depois: '["BR-116","BR-381"]' },
    ]);
  });

  it("ordena os diffs alfabeticamente por campo — saída determinística", () => {
    const diffs = calcularDiff(
      { zulu: "a", alfa: "a" },
      { zulu: "b", alfa: "b" }
    );
    expect(diffs.map((d) => d.campo)).toEqual(["alfa", "zulu"]);
  });

  it("antes e depois ambos null → sem entrada", () => {
    const diffs = calcularDiff({ nota: null }, { nota: null });
    expect(diffs).toEqual([]);
  });
});
