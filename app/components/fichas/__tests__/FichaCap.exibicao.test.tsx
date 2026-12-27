/**
 * Exibição da ficha do CAP (DECISÃO-430): alerta em campo vazio, veredito repetido, casas decimais e
 * grupo único. Só exibição: nenhuma fórmula muda.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { GradeSidebar } from "../GradeSidebar";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { agruparPorBanda } from "@/lib/domain/ficha_catalogo/_bandas";
import { getSpec, validar } from "@/lib/domain/ficha_catalogo/_helpers";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";

vi.mock("@/app/(operacao)/fichas/actions", () => ({
  updateFichaStatusAction: vi.fn(async () => ({ ok: true as const, fichaId: "f" })),
}));

const CAP = getSpec("FE17")!;
const CAP_30_45 = getSpec("FE17", "cap_30_45")!;

function resumo(spec: FichaSpec, calc: Record<string, unknown>) {
  const { container } = render(
    <GradeSidebar spec={spec} resultadoCalc={calc} inconsistencias={[]} status="em_ensaio" podeValidar={false} fichaId="f" />
  );
  return (nome: string) => container.querySelector(`[data-output-name="${nome}"]`)!;
}

describe("alerta de faixa só com valor digitado", () => {
  for (const fe of Object.keys(FICHA_CATALOG)) {
    for (const vazio of [undefined, null, ""]) {
      it(`${fe} com campos ${JSON.stringify(vazio) ?? "ausentes"} não alerta`, () => {
        const spec = FICHA_CATALOG[fe];
        const valores = Object.fromEntries([...spec.atributos, ...spec.resultado_bruto].map((c) => [c.name, vazio]));
        const deFaixa = new Set(
          [...spec.atributos, ...spec.resultado_bruto].flatMap((c) =>
            (c.validations ?? []).filter((v) => v.tipo === "range").map((v) => `${c.name}:${v.mensagem}`)
          )
        );
        expect(validar(spec, valores).filter((i) => deFaixa.has(`${i.campo}:${i.mensagem}`))).toEqual([]);
      });
    }
  }

  it("zero e valor fora da faixa continuam alertando", () => {
    const campos = validar(CAP, { penetracao_r1: 0, penetracao_r2: 95, penetracao_r3: 60 }).map((i) => i.campo);
    expect(campos).toEqual(["penetracao_r1", "penetracao_r2"]);
  });
});

describe("resumo da ficha", () => {
  it("mostra o veredito uma vez só", () => {
    const item = resumo(CAP, { pen_status: 1, pa_status: 0 });
    expect(item("pen_status").textContent!.match(/Aprovado/g)).toHaveLength(1);
    expect(item("pa_status").textContent!.match(/Reprovado/g)).toHaveLength(1);
  });

  for (const [nome, spec] of [["50/70", CAP], ["30/45", CAP_30_45]] as const) {
    it(`CAP ${nome}: média e índice com até 2 casas`, () => {
      const item = resumo(spec, {
        penetracao_media: 172 / 3,
        ponto_amolecimento_media: 50.3,
        penetracao_index_PI: -0.79871,
      });
      const valor = (n: string) => item(n).querySelector("[data-output-value]")!.textContent;
      expect(valor("penetracao_media")).toBe("57,33");
      expect(valor("ponto_amolecimento_media")).toBe("50,3");
      expect(valor("penetracao_index_PI")).toBe("-0,8");
    });
  }

  it("saída sem casas declaradas segue com até 4", () => {
    const spec = { ...CAP, formulas: CAP.formulas.map((f) => ({ ...f, decimals: undefined })) };
    const item = resumo(spec, { penetracao_media: 172 / 3 });
    expect(item("penetracao_media").querySelector("[data-output-value]")!.textContent).toBe("57,3333");
  });
});

describe("grupos da ficha do CAP", () => {
  it("separa os 28 campos por ensaio, na ordem do laboratório", () => {
    const grupos = agruparPorBanda([...CAP.atributos, ...CAP.resultado_bruto]);
    expect(grupos.map((g) => [g.banda, g.campos.length])).toEqual([
      ["Cabeçalho", 4],
      ["Penetração", 3],
      ["Ponto de amolecimento", 2],
      ["Ductilidade", 3],
      ["Envelhecimento RTFOT", 6],
      ["Viscosidade e ponto de fulgor", 4],
      ["Penetração e ductilidade após o RTFOT", 6],
    ]);
  });
});
