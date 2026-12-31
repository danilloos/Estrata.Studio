import { describe, expect, it } from "vitest";
import { novaJanela, paraJanela, type FormJanela } from "../janela";
import { alternar, codigoProvisorio, comCamada, novaCamada, subir } from "../registro";

const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const HORA = new Date("2026-12-30T12:00:00.000Z");

function cheia(): FormJanela {
  return {
    ...novaJanela(G(1), { id: G(5), rodovias: ["BR-000/BA"] }, HORA),
    km: "12+300",
    pavSentido: "crescente",
    pavFaixa: "faixa_1",
    pavPista: "principal",
    pavTipoPista: "simples",
    comprimentoCm: "60",
    larguraCm: "40",
    defeitos: ["FI", "D"],
    camadas: [
      { ...novaCamada(G(2)), funcao: "revestimento", materialCod: "concreto_asfaltico", espessuraCm: "5", estados: ["desagregada", "deformada"] },
      { ...novaCamada(G(3)), funcao: "base", materialCod: "outro", materialTexto: "Solo-cal", tipoCamadaOutro: "cimentada", espessuraCm: "20", descricao: "Úmida no topo" },
    ],
  };
}
const erros = (f: FormJanela) => {
  const r = paraJanela(f);
  return r.ok ? {} : r.erros;
};

describe("formulário da janela", () => {
  it("cheio vira a operação do servidor, com camadas em ordem de cima para baixo", () => {
    const r = paraJanela(cheia());
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    expect(r.op).toMatchObject({
      kind: "janela_dados",
      sondagemId: G(1),
      projetoId: G(5),
      rodovia: "BR-000/BA",
      km: 12.3,
      comprimentoCm: 60,
      registradoEm: HORA.toISOString(),
      codigoProvisorio: codigoProvisorio("janela", G(1)),
    });
    if (r.op.kind !== "janela_dados") throw new Error();
    expect(r.op.camadas.map((c) => [c.ordem, c.espessuraCm, c.descricao])).toEqual([
      [1, 5, "Revestimento: Concreto asfáltico"],
      [2, 20, "Úmida no topo"],
    ]);
    // Em campo tudo é visto a olho: o que a norma pede ensaio já sobe como "a confirmar".
    expect(r.op.camadas[0]).toMatchObject({ estados: ["desagregada", "deformada"], estadosVisuais: ["desagregada"] });
  });

  it("corrigir depois não muda a hora em que a janela foi aberta", () => {
    const guardada = JSON.parse(JSON.stringify(cheia())) as FormJanela;
    const r = paraJanela({ ...guardada, observacao: "corrigida no dia seguinte" });
    expect(r.ok && r.op).toMatchObject({ registradoEm: HORA.toISOString() });
  });

  it("vazio diz em português o que falta, campo por campo", () => {
    const e = erros(novaJanela(G(1), { id: G(5), rodovias: ["BR-000/BA", "BR-111/BA"] }, HORA));
    expect(Object.keys(e).sort()).toEqual(
      ["camadas", "comprimentoCm", "defeitos", "km", "larguraCm", "pavFaixa", "pavPista", "pavSentido", "pavTipoPista", "rodovia"].sort(),
    );
    for (const frase of Object.values(e)) expect(frase).not.toMatch(/invalid|expected|too small|required/i);
  });

  it("aponta a camada com problema e recusa centímetro quebrado", () => {
    const f = cheia();
    f.camadas[1] = { ...f.camadas[1]!, espessuraCm: "5,5" };
    expect(erros(f)).toEqual({ "camadas.1.espessuraCm": "Informe a espessura em centímetros inteiros." });
  });

  it("acostamento pede o lado", () => {
    expect(erros({ ...cheia(), pavFaixa: "acostamento" })).toHaveProperty("lado");
    expect(erros({ ...cheia(), pavFaixa: "acostamento", lado: "LD" })).toEqual({});
  });

  it("km escrito com vírgula ou com mais", () => {
    for (const km of ["12+300", "12,3", " 12+300 "]) expect(erros({ ...cheia(), km })).toEqual({});
    expect(erros({ ...cheia(), km: "doze" })).toHaveProperty("km");
  });

  it("faixa que não é acostamento não leva lado marcado antes", () => {
    const r = paraJanela({ ...cheia(), lado: "LE" });
    expect(r.ok && r.op).not.toHaveProperty("lado", "LE");
  });

  it("trocar o material tira os estados que não valem mais e os campos de Outro", () => {
    const c = comCamada({ ...cheia().camadas[0]! }, { materialCod: "brita_graduada" });
    expect(c.estados).toEqual(["deformada"]);
    const d = comCamada(cheia().camadas[1]!, { materialCod: "macadame" });
    expect(d).toMatchObject({ materialTexto: "", tipoCamadaOutro: "" });
    expect(comCamada({ ...cheia().camadas[0]!, estados: ["outro"], estadoOutroTexto: "x" }, { estados: [] }).estadoOutroTexto).toBe("");
  });

  it("marca exclusiva tira as outras, e outra marca tira a exclusiva", () => {
    expect(alternar(["FI", "D"], "sem_defeito", "sem_defeito")).toEqual(["sem_defeito"]);
    expect(alternar(["sem_defeito"], "FI", "sem_defeito")).toEqual(["FI"]);
    expect(alternar(["FI", "D"], "FI", "sem_defeito")).toEqual(["D"]);
  });

  it("camada sobe uma posição sem perder as outras", () => {
    expect(subir(["a", "b", "c", "d"], 2)).toEqual(["a", "c", "b", "d"]);
    expect(subir(["a", "b"], 1)).toEqual(["b", "a"]);
  });

  it("código provisório sai do id: curto, sem letra que se confunde à mão", () => {
    const c = codigoProvisorio("janela", "3f2504e0-4f89-41d3-9a0c-0305e82c3301");
    expect(c).toMatch(/^J-[2-9A-HJ-NP-Z]{6}$/);
    expect(codigoProvisorio("testemunho", "3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe(`T${c.slice(1)}`);
    expect(codigoProvisorio("janela", "3f2504e1-4f89-41d3-9a0c-0305e82c3301")).not.toBe(c);
  });
});
