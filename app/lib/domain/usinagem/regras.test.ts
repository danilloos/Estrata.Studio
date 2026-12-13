import { describe, it, expect } from "vitest";
import {
  teorReal,
  toleranciaTeor,
  toleranciaTemperatura,
  balancoMassaCAP,
  produtividade,
  validaReusoRap,
  TOLERANCIA_TEOR_PP,
  ATENCAO_TEOR_FRACAO,
  ATENCAO_REUSO_FRACAO,
} from "./index";

// ──────────────────────────────────────────────────────────────────────
// Fixtures — exemplo canônico do README §7 (CalcPopover default)
// Lote de 100 toneladas, teor alvo 5,0%, massa CAP 5.200 kg → teor 5,20%
// ──────────────────────────────────────────────────────────────────────

const LOTE_EXEMPLO = {
  massaTotal: 100_000, // 100 t em kg
  massaCap: 5_200, // 5,20% × 100.000 = 5.200 kg
  teorProjeto: 5.0,
  teorAferido: 5.2,
};

describe("teorReal", () => {
  it("calcula o exemplo canônico do README: 5.200 / 100.000 = 5,20%", () => {
    const r = teorReal({
      massaCap: LOTE_EXEMPLO.massaCap,
      massaTotal: LOTE_EXEMPLO.massaTotal,
    });
    expect(r.value).toBe("5,20%");
  });

  it("formula e vars estão no contrato do CalcPopover", () => {
    const r = teorReal({ massaCap: 5200, massaTotal: 100_000 });
    expect(r.formula).toBe("Teor real = (Massa CAP ÷ Massa total) × 100");
    expect(r.vars).toEqual([
      { label: "Massa CAP", value: "5.200 kg" },
      { label: "Massa total", value: "100.000 kg" },
    ]);
  });

  it("vincula a regra de dosagem do CBUQ", () => {
    const r = teorReal({ massaCap: 1, massaTotal: 100 });
    expect(r.norm).toBe("Dosagem do CBUQ");
  });

  it("formata massa com separador de milhar pt-BR", () => {
    const r = teorReal({ massaCap: 12_345, massaTotal: 234_567 });
    expect(r.vars[0].value).toBe("12.345 kg");
    expect(r.vars[1].value).toBe("234.567 kg");
  });

  it("retorna '—' para massaTotal ≤ 0 (não lança, não divide por zero)", () => {
    expect(teorReal({ massaCap: 100, massaTotal: 0 }).value).toBe("—");
    expect(teorReal({ massaCap: 100, massaTotal: -1 }).value).toBe("—");
  });

  it("retorna '—' para inputs NaN/Infinity", () => {
    expect(teorReal({ massaCap: NaN, massaTotal: 100 }).value).toBe("—");
    expect(teorReal({ massaCap: Infinity, massaTotal: 100 }).value).toBe("—");
  });
});

describe("toleranciaTeor", () => {
  describe("decisão de status", () => {
    it("Δ dentro da tolerância → valido", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.2 });
      // Δ = 0,2 p.p. ≤ 0,3 p.p.
      expect(d.status).toBe("valido");
    });

    it("Δ exatamente no limite → atencao (no limite, zona amarela)", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.3 });
      // Δ = 0,3 p.p. = limite; não bloqueia (regra é > 0,3), mas já está
      // na zona de atenção (Δ > 0,24 = 80% do limite)
      expect(d.status).toBe("atencao");
    });

    it("Δ um abaixo do limite inferior da atenção → valido", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.23 });
      // Δ = 0,23 p.p. — abaixo de 0,24 → valido
      expect(d.status).toBe("valido");
    });

    it("Δ acima do limite → bloqueado", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.5 });
      // Δ = 0,5 p.p. > 0,3 p.p.
      expect(d.status).toBe("bloqueado");
    });

    it("Δ em zona de atenção (entre 80% e 100% do limite) → atencao", () => {
      // 80% de 0,3 = 0,24. Δ entre 0,24 e 0,30 → atencao
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.27 });
      // Δ = 0,27 p.p. — dentro do limite mas acima de 0,24
      expect(d.status).toBe("atencao");
      expect(d.calc.value).toBe("0,27 p.p.");
    });

    it("Δ abaixo da zona de atenção → valido", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.1 });
      // Δ = 0,1 p.p. — abaixo de 0,24
      expect(d.status).toBe("valido");
    });

    it("Δ negativo (aferido < projeto) também conta em módulo", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 4.5 });
      // |Δ| = 0,5 → bloqueado
      expect(d.status).toBe("bloqueado");
    });
  });

  describe("CalcResultado exposto", () => {
    it("value é o delta em p.p. (não em %)", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.5 });
      expect(d.calc.value).toBe("0,50 p.p.");
    });

    it("formula mostra o limite normativo", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.0 });
      expect(d.calc.formula).toContain("0,30 p.p.");
      expect(d.calc.formula).toMatch(/Δ\s*=/);
    });

    it("vincula a regra de tolerância do teor", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.0 });
      expect(d.calc.norm).toBe("Tolerância do teor de ligante");
    });

    it("vars incluem projeto, aferido e tolerância", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.2 });
      const labels = d.calc.vars.map((v) => v.label);
      expect(labels).toContain("Teor de projeto");
      expect(labels).toContain("Teor aferido");
      expect(labels).toContain("Tolerância (norma)");
    });

    it("detalhe menciona bloqueio quando bloqueado", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 6.0 });
      expect(d.detalhe).toMatch(/bloqueado/i);
      expect(d.detalhe).toContain("Tolerância do teor de ligante");
    });

    it("detalhe menciona 'atenção' quando em zona amarela", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.25 });
      expect(d.detalhe).toMatch(/aten/i); // "atenção"
    });

    it("detalhe afirma 'dentro da tolerância' quando valido", () => {
      const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.1 });
      expect(d.detalhe).toMatch(/dentro da toler/i);
    });
  });

  describe("constantes são configuráveis (provisórias)", () => {
    it("TOLERANCIA_TEOR_PP = 0,3 (README; confirmar com engenharia)", () => {
      expect(TOLERANCIA_TEOR_PP).toBe(0.3);
    });

    it("ATENCAO_TEOR_FRACAO = 0,8 (80% do limite)", () => {
      expect(ATENCAO_TEOR_FRACAO).toBe(0.8);
    });
  });
});

describe("toleranciaTemperatura", () => {
  // DECISÃO-52: alvo do traço ± tol_c, e piso de compactação.
  // Alvo 160, tol 5 → faixa 155–165 (largura 10, margem de atenção 2°C:
  // atenção em [155,157) e (163,165]); piso de compactação 145.
  const REGRA = { temperaturaProjeto: 160, tolC: 5, compactacaoMinC: 145, tetoSemAlvoC: 177 };

  describe("decisão de status (com temperatura de projeto)", () => {
    it("no alvo → valido", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 160, ...REGRA }).status).toBe("valido");
    });
    it("acima de alvo + tol → bloqueado", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 166, ...REGRA }).status).toBe("bloqueado");
    });
    it("abaixo de alvo − tol → bloqueado", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 154, ...REGRA }).status).toBe("bloqueado");
    });
    it("exatamente em alvo ± tol → não bloqueia (fronteira inclusiva)", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 155, ...REGRA }).status).not.toBe("bloqueado");
      expect(toleranciaTemperatura({ temperaturaMistura: 165, ...REGRA }).status).not.toBe("bloqueado");
    });
    it("perto da borda → atencao", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 156, ...REGRA }).status).toBe("atencao");
      expect(toleranciaTemperatura({ temperaturaMistura: 164, ...REGRA }).status).toBe("atencao");
    });
    it("abaixo do piso de compactação bloqueia mesmo dentro de alvo ± tol", () => {
      const r = { temperaturaProjeto: 148, tolC: 5, compactacaoMinC: 145, tetoSemAlvoC: 177 };
      expect(toleranciaTemperatura({ temperaturaMistura: 144, ...r }).status).toBe("bloqueado");
    });
    it("tolerância apertada pelo contrato", () => {
      expect(
        toleranciaTemperatura({ temperaturaMistura: 163, ...REGRA, tolC: 2 }).status
      ).toBe("bloqueado");
    });
  });

  describe("traço sem temperatura de projeto", () => {
    const SEM = { temperaturaProjeto: null, tolC: 5, compactacaoMinC: 145, tetoSemAlvoC: 177 };
    it("3 faixas: abaixo do mínimo e acima do teto reprovam; entre os dois é válido (DECISÃO-54)", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 144, ...SEM }).status).toBe("bloqueado");
      expect(toleranciaTemperatura({ temperaturaMistura: 145, ...SEM }).status).toBe("valido");
      expect(toleranciaTemperatura({ temperaturaMistura: 160, ...SEM }).status).toBe("valido");
      expect(toleranciaTemperatura({ temperaturaMistura: 177, ...SEM }).status).toBe("valido");
      expect(toleranciaTemperatura({ temperaturaMistura: 178, ...SEM }).status).toBe("bloqueado");
      expect(toleranciaTemperatura({ temperaturaMistura: 190, ...SEM }).detalhe).toMatch(/acima do teto/i);
    });
    it("teto configurável: teto menor reprova antes", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 170, ...SEM, tetoSemAlvoC: 165 }).status).toBe("bloqueado");
    });
    it("devolve o aviso", () => {
      const d = toleranciaTemperatura({ temperaturaMistura: 150, ...SEM });
      expect(d.detalhe).toContain("Traço sem temperatura de projeto — preencha no projeto de dosagem");
    });
  });

  describe("CalcResultado exposto", () => {
    it("value é a temperatura formatada em °C", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 155.4, ...REGRA }).calc.value).toBe("155,4 °C");
    });
    it("formula mostra alvo ± tolerância e o mínimo", () => {
      const f = toleranciaTemperatura({ temperaturaMistura: 160, ...REGRA }).calc.formula;
      expect(f).toContain("160");
      expect(f).toContain("5");
      expect(f).toContain("145");
    });
    it("vincula a regra da faixa de temperatura (provisório)", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 160, ...REGRA }).calc.norm).toBe("Faixa de temperatura da mistura");
    });
    it("vars incluem temperatura aferida, projeto, tolerância e mínimo", () => {
      const labels = toleranciaTemperatura({ temperaturaMistura: 160, ...REGRA }).calc.vars.map((v) => v.label);
      expect(labels).toEqual([
        "Temperatura da mistura",
        "Temperatura de projeto",
        "Tolerância",
        "Mínimo de compactação",
      ]);
    });
    it("detalhe menciona bloqueio quando fora", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 170, ...REGRA }).detalhe).toMatch(/bloqueado/i);
    });
    it("detalhe menciona faixa quando dentro (confirmação)", () => {
      expect(toleranciaTemperatura({ temperaturaMistura: 160, ...REGRA }).detalhe).toMatch(/dentro da faixa/i);
    });
  });
});

describe("balancoMassaCAP", () => {
  it("deriva massa CAP esperada do teor + massa total", () => {
    const r = balancoMassaCAP({ massaTotal: 100_000, teorProjeto: 5.0 });
    // 5,0% × 100.000 = 5.000 kg
    expect(r.value).toBe("5.000 kg");
  });

  it("formula e vars no contrato do CalcPopover", () => {
    const r = balancoMassaCAP({ massaTotal: 100_000, teorProjeto: 5.0 });
    expect(r.formula).toBe("Massa CAP = (Teor de projeto ÷ 100) × Massa total");
    expect(r.vars).toEqual([
      { label: "Teor de projeto", value: "5,00%" },
      { label: "Massa total", value: "100.000 kg" },
    ]);
  });

  it("inclui 'Massa CAP informada' quando fornecida (validação manual)", () => {
    const r = balancoMassaCAP({
      massaTotal: 100_000,
      teorProjeto: 5.0,
      massaCapInformada: 5_200,
    });
    const labels = r.vars.map((v) => v.label);
    expect(labels).toContain("Massa CAP informada");
    expect(r.vars.find((v) => v.label === "Massa CAP informada")?.value).toBe(
      "5.200 kg"
    );
  });

  it("omite 'Massa CAP informada' quando ausente", () => {
    const r = balancoMassaCAP({ massaTotal: 100_000, teorProjeto: 5.0 });
    expect(r.vars).toHaveLength(2);
  });

  it("vincula a regra de dosagem do CBUQ", () => {
    const r = balancoMassaCAP({ massaTotal: 100, teorProjeto: 5 });
    expect(r.norm).toBe("Dosagem do CBUQ");
  });

  it("retorna '—' para inputs inválidos", () => {
    expect(
      balancoMassaCAP({ massaTotal: NaN, teorProjeto: 5 }).value
    ).toBe("—");
    expect(
      balancoMassaCAP({ massaTotal: 100, teorProjeto: Infinity }).value
    ).toBe("—");
  });
});

describe("produtividade", () => {
  it("calcula toneladas por hora", () => {
    // 100 t em 8 h → 12,50 t/h
    const r = produtividade({ massaTotal: 100_000, duracaoHoras: 8 });
    expect(r.value).toBe("12,50 t/h");
  });

  it("formula e vars no contrato", () => {
    const r = produtividade({ massaTotal: 100_000, duracaoHoras: 8 });
    expect(r.formula).toBe(
      "Produtividade = (Massa total ÷ 1000) ÷ Tempo de usinagem"
    );
    expect(r.vars).toEqual([
      { label: "Massa total", value: "100.000 kg" },
      { label: "Tempo de usinagem", value: "8,00 h" },
    ]);
  });

  it("NÃO vincula norma (BI/operacional, não normativo)", () => {
    const r = produtividade({ massaTotal: 100_000, duracaoHoras: 8 });
    expect(r.norm).toBeUndefined();
  });

  it("retorna '—' para duração ≤ 0 (não divide por zero)", () => {
    expect(
      produtividade({ massaTotal: 100_000, duracaoHoras: 0 }).value
    ).toBe("—");
    expect(
      produtividade({ massaTotal: 100_000, duracaoHoras: -1 }).value
    ).toBe("—");
  });
});

// ──────────────────────────────────────────────────────────────────────
// Teste de integração canônico — fixture do exemplo técnico do spec
// "Aceite: fixture do exemplo técnico passa"
// ──────────────────────────────────────────────────────────────────────

describe("fixture do exemplo técnico (spec T-14 aceite)", () => {
  it("lote 100t / teor 5,0% / aferido 5,2% → valido + teor real 5,20%", () => {
    const teor = teorReal({
      massaCap: LOTE_EXEMPLO.massaCap,
      massaTotal: LOTE_EXEMPLO.massaTotal,
    });
    const tol = toleranciaTeor({
      teorProjeto: LOTE_EXEMPLO.teorProjeto,
      teorAferido: LOTE_EXEMPLO.teorAferido,
    });
    const balanco = balancoMassaCAP({
      massaTotal: LOTE_EXEMPLO.massaTotal,
      teorProjeto: LOTE_EXEMPLO.teorProjeto,
      massaCapInformada: LOTE_EXEMPLO.massaCap,
    });

    // Teor real (memória de cálculo)
    expect(teor.value).toBe("5,20%");

    // Decisão de tolerância: 0,2 p.p. ≤ 0,3 → valido
    expect(tol.status).toBe("valido");
    expect(tol.calc.value).toBe("0,20 p.p.");

    // Balanço: massa CAP esperada para 5,0% × 100t = 5.000 kg
    expect(balanco.value).toBe("5.000 kg");

    // Todos os CalcResultados têm pelo menos 1 var e formula legível
    [teor, tol.calc, balanco].forEach((c) => {
      expect(c.vars.length).toBeGreaterThan(0);
      expect(c.formula.length).toBeGreaterThan(0);
    });
  });

  it("lote fora da tolerância: aferido 5,6% → bloqueado", () => {
    const tol = toleranciaTeor({
      teorProjeto: 5.0,
      teorAferido: 5.6,
    });
    expect(tol.status).toBe("bloqueado");
    expect(tol.calc.value).toBe("0,60 p.p.");
    expect(tol.detalhe).toMatch(/bloqueado/i);
  });
});

// ──────────────────────────────────────────────────────────────────────
// T-21 — validaReusoRap
// Regra: novo lote não pode exceder (massaDisponivel − massaConsumida).
// Zona de atenção (80%) NÃO bloqueia — apenas warning.
// ──────────────────────────────────────────────────────────────────────

describe("validaReusoRap", () => {
  it("happy path: novo lote dentro do saldo → valido", () => {
    const d = validaReusoRap({
      massaDisponivel: 150, // 100 m³ × 1,5 t/m³
      massaConsumida: 50,
      massaNovoLote: 30,
    });
    expect(d.status).toBe("valido");
    // Saldo após este lote = 150 − 50 − 30 = 70 t
    expect(d.detalhe).toContain("70,00 t");
  });

  it("zona de atenção: ocupação após > 80% → atencao (não bloqueia)", () => {
    // 80% de 150 = 120. Consumida + novo = 60 + 70 = 130 → 86,7% (>80%)
    const d = validaReusoRap({
      massaDisponivel: 150,
      massaConsumida: 60,
      massaNovoLote: 70,
    });
    expect(d.status).toBe("atencao");
    expect(d.detalhe).toMatch(/limite|ocupação/i);
  });

  it("bloqueado quando novo lote excede o restante", () => {
    // Restante = 150 − 100 = 50; novo lote = 60 > 50
    const d = validaReusoRap({
      massaDisponivel: 150,
      massaConsumida: 100,
      massaNovoLote: 60,
    });
    expect(d.status).toBe("bloqueado");
    expect(d.detalhe).toMatch(/excede/i);
  });

  it("restante exatamente igual ao novo lote → valido (não > restante)", () => {
    // Restante = 150 − 100 = 50; novo lote = 50 — boundary inclusivo.
    // Ocupação após = 100% (atenção). Como primeiro check é >, e 50 não > 50,
    // passa para o check de atenção, que dá atencao.
    const d = validaReusoRap({
      massaDisponivel: 150,
      massaConsumida: 100,
      massaNovoLote: 50,
    });
    // Não bloqueia; cai em atencao por 100% > 80%.
    expect(d.status).toBe("atencao");
  });

  it("inputs NaN/Infinity → bloqueado defensivo (não lança)", () => {
    const d = validaReusoRap({
      massaDisponivel: NaN,
      massaConsumida: 10,
      massaNovoLote: 5,
    });
    expect(d.status).toBe("bloqueado");
    expect(d.detalhe).toMatch(/inválido/i);
  });

  it("massaDisponivel 0 → bloqueia qualquer novo lote (sem física)", () => {
    const d = validaReusoRap({
      massaDisponivel: 0,
      massaConsumida: 0,
      massaNovoLote: 1,
    });
    expect(d.status).toBe("bloqueado");
  });

  it("NÃO vincula norma (controle operacional, não PAV)", () => {
    const d = validaReusoRap({
      massaDisponivel: 100,
      massaConsumida: 0,
      massaNovoLote: 10,
    });
    expect(d.calc.norm).toBeUndefined();
  });

  it("vars expõe disponível, consumida, novo lote e saldo", () => {
    const d = validaReusoRap({
      massaDisponivel: 150,
      massaConsumida: 50,
      massaNovoLote: 30,
    });
    const labels = d.calc.vars.map((v) => v.label);
    expect(labels).toContain("Massa disponível");
    expect(labels).toContain("Massa já consumida");
    expect(labels).toContain("Massa do novo lote");
    expect(labels).toContain("Saldo após este lote");
  });

  it("constante ATENCAO_REUSO_FRACAO = 0,8 (mesmo padrão do teor)", () => {
    expect(ATENCAO_REUSO_FRACAO).toBe(0.8);
  });
});
