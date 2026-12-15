/**
 * Faixas de plausibilidade dos campos numéricos das fichas: guardas do catálogo
 * (todo campo tem bloqueio; aviso dentro do bloqueio; bloqueio nunca mais estreito
 * que o da fotografia `faixas_eba0c4c.json`) e regras de cada grupo de grandeza.
 */
import { describe, it, expect } from "vitest";
import fotografia from "./__fixtures__/faixas_eba0c4c.json";
import { FICHA_CATALOG } from "./index";
import { GRANDEZAS, LIMITE_ABSOLUTO } from "./_grandezas";
import { avaliarNumero, declaracoesNumericas, limitesDe } from "./_faixas";
import { buildFieldSchema, buildZodSchema, getSpec } from "./_helpers";

/** Exceções conscientes à regra de ouro (decisão do dono). Ver o teste "exceções decididas pelo dono". */
const EXCECOES_REGRA_DE_OURO: Record<string, string> = {};

const FOTO = fotografia as Record<string, { min: number | null; max: number | null }>;

const todas = Object.entries(FICHA_CATALOG).flatMap(([fe, spec]) =>
  declaracoesNumericas(spec).map((d) => ({ fe, ...d }))
);

/** Gerador determinístico (sem dependência nova): mesma sequência em toda rodada. */
function sequencia(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("guarda do catálogo — campos numéricos digitáveis", () => {
  it("enumera os 465 campos digitáveis (atributo, resultado bruto, coluna de registro, célula)", () => {
    expect(todas.length).toBe(465);
  });

  it("(a) todo campo digitável tem limite de bloqueio resolvido", () => {
    const sem = todas.filter((d) => !d.limites?.bloqueio).map((d) => d.chave);
    expect(sem).toEqual([]);
  });

  it("(a) o grupo de grandeza citado existe", () => {
    const orfas = todas
      .filter((d) => d.limites?.grandeza && !GRANDEZAS[d.limites.grandeza])
      .map((d) => d.chave);
    expect(orfas).toEqual([]);
  });

  it("(b) o aviso está sempre contido no bloqueio", () => {
    const fora = todas
      .filter((d) => {
        const l = d.limites;
        return l?.aviso && (l.aviso.min < l.bloqueio.min || l.aviso.max > l.bloqueio.max);
      })
      .map((d) => d.chave);
    expect(fora).toEqual([]);
  });

  it("(c) nenhum bloqueio é mais estreito que a faixa de eba0c4c para o mesmo campo", () => {
    const estreitos = todas
      .filter((d) => FOTO[d.chave] && !(d.chave in EXCECOES_REGRA_DE_OURO))
      .filter((d) => {
        const antigo = FOTO[d.chave];
        const b = d.limites!.bloqueio;
        return (
          (antigo.min !== null && b.min > antigo.min) || (antigo.max !== null && b.max < antigo.max)
        );
      })
      .map((d) => d.chave);
    expect(estreitos).toEqual([]);
  });

  it("(c) exceções decididas pelo dono são explícitas e cada uma é necessária", () => {
    // Lista de campos em que o bloqueio novo é MAIS estreito que o de eba0c4c por decisão do dono
    // (chave do campo → motivo). Hoje vazia: o teto de 300 mm (diâmetro) e 400 mm (altura) do corpo
    // de prova cilíndrico fica acima de tudo o que o código antigo aceitava nesses campos.
    // Só entra campo aqui com ok do dono, comentando o motivo; a guarda (c) acima não é afrouxada.
    expect(Object.keys(EXCECOES_REGRA_DE_OURO)).toEqual([]);
    for (const chave of Object.keys(EXCECOES_REGRA_DE_OURO)) {
      const d = todas.find((x) => x.chave === chave)!;
      const antigo = FOTO[chave];
      const b = d.limites!.bloqueio;
      expect(
        (antigo.min !== null && b.min > antigo.min) || (antigo.max !== null && b.max < antigo.max),
        `${chave} está na lista mas não é mais estreito`
      ).toBe(true);
    }
  });

  it("(c) a fotografia cobre os 303 campos que tinham faixa em eba0c4c", () => {
    expect(Object.keys(FOTO).length).toBe(303);
    const chaves = new Set(todas.map((d) => d.chave));
    expect(Object.keys(FOTO).filter((k) => !chaves.has(k))).toEqual([]);
  });

  it("regra de ouro (propriedade): valor dentro da faixa antiga nunca é bloqueado", () => {
    const rnd = sequencia(20260101);
    for (const d of todas) {
      const antigo = FOTO[d.chave];
      if (!antigo) continue;
      const lo = antigo.min ?? 0;
      const hi = antigo.max ?? lo + 1000;
      for (let i = 0; i < 25; i++) {
        const v = i === 0 ? lo : i === 1 ? hi : lo + rnd() * (hi - lo);
        expect(avaliarNumero(v, d.limites).estado, `${d.chave} = ${v}`).not.toBe("bloqueio");
      }
    }
  });

  it("nenhum bloqueio chega a 1e9 e nenhum limite é infinito", () => {
    for (const d of todas) {
      const b = d.limites!.bloqueio;
      expect(Number.isFinite(b.min) && Number.isFinite(b.max), d.chave).toBe(true);
      expect(Math.max(Math.abs(b.min), Math.abs(b.max)), d.chave).toBeLessThan(LIMITE_ABSOLUTO);
    }
  });
});

describe("grupos de grandeza — regras de bloqueio da coordenação", () => {
  const grupos = Object.entries(GRANDEZAS);

  it("há grupos declarados (42 do levantamento + casos especiais)", () => {
    expect(grupos.length).toBeGreaterThanOrEqual(42);
  });

  it("toda grandeza declara nome, unidade e origem", () => {
    for (const [id, g] of grupos) {
      expect(g.nome.length, id).toBeGreaterThan(0);
      expect(["código", "física", "prática — CONFERIR"], id).toContain(g.origem);
    }
  });

  it("temperatura bloqueia abaixo de -273,15 e acima de 1000 °C (negativo é permitido)", () => {
    const temps = grupos.filter(([, g]) => g.unidade === "°C");
    expect(temps.length).toBeGreaterThan(0);
    for (const [id, g] of temps) {
      expect(g.bloqueio, id).toEqual({ min: -273.15, max: 1000 });
    }
  });

  it("fração de um todo bloqueia fora de 0–100 %", () => {
    for (const id of ["G-PCT", "G-TEOR-LIGANTE"]) {
      expect(GRANDEZAS[id].bloqueio, id).toEqual({ min: 0, max: 100 });
    }
  });

  it("umidade pode passar de 100 %: bloqueia só abaixo de zero (mais o teto de digitação)", () => {
    const b = GRANDEZAS["G-UMIDADE"].bloqueio;
    expect(b.min).toBe(0);
    expect(b.max).toBeGreaterThan(100);
  });

  it("grandeza sem valor negativo bloqueia abaixo de zero e o teto é no mínimo 10× o usual", () => {
    for (const id of ["G-MASSA-SOLO", "G-MASSA-CP", "G-VOL", "G-DIM-VIGA-MM", "G-FORCA-KN", "G-PEN", "G-VISC", "G-IDADE"]) {
      const g = GRANDEZAS[id];
      expect(g.bloqueio.min, id).toBe(0);
      expect(g.bloqueio.max, id).toBeGreaterThanOrEqual(10 * g.aviso!.max);
    }
  });

  it("exemplos do enunciado: massa -5 e 1e+23 são impossíveis; massa 250 g é usual", () => {
    const massa = limitesDe({ grandeza: "G-MASSA-SOLO" });
    expect(avaliarNumero(-5, massa).estado).toBe("bloqueio");
    expect(avaliarNumero(1e23, massa).estado).toBe("bloqueio");
    expect(avaliarNumero(250, massa).estado).toBe("ok");
  });
});

describe("teto contra erro de digitação: 10× o usual (ou o máximo antigo, o maior)", () => {
  const comTeto = todas.filter((d) => {
    const g = d.limites?.grandeza ? GRANDEZAS[d.limites.grandeza] : null;
    return g?.tetoDigitacao && d.limites!.aviso;
  });

  it("há campos com teto de digitação", () => {
    expect(comTeto.length).toBeGreaterThan(300);
  });

  it("bloqueio máximo de cada campo = maior entre 10× o aviso do campo e o máximo antigo do código", () => {
    for (const d of comTeto) {
      const antigo = FOTO[d.chave]?.max ?? 0;
      const esperado = Math.max(10 * d.limites!.aviso!.max, antigo);
      expect(d.limites!.bloqueio.max, d.chave).toBeCloseTo(esperado, 6);
    }
  });

  it("valor a 5× o usual grava com aviso (nunca bloqueia)", () => {
    for (const d of comTeto) {
      const v = 5 * d.limites!.aviso!.max;
      if (v <= d.limites!.aviso!.max) continue;
      expect(avaliarNumero(v, d.limites).estado, `${d.chave} = ${v}`).toBe("aviso");
    }
  });

  it("valor a 11× o usual bloqueia, salvo se o código antigo já aceitava", () => {
    for (const d of comTeto) {
      const usual = d.limites!.aviso!.max;
      const v = 11 * usual;
      if (v <= 0 || v <= (FOTO[d.chave]?.max ?? 0)) continue;
      expect(avaliarNumero(v, d.limites).estado, `${d.chave} = ${v}`).toBe("bloqueio");
    }
  });
});

describe("avaliarNumero", () => {
  const massa = () => limitesDe({ grandeza: "G-MASSA-SOLO" });

  it("NaN, Infinity e módulo ≥ 1e9 bloqueiam em qualquer campo, mesmo sem grandeza", () => {
    for (const lim of [massa(), null, limitesDe({ label: "Campo solto" })]) {
      expect(avaliarNumero(Number.NaN, lim).estado).toBe("bloqueio");
      expect(avaliarNumero(Number.POSITIVE_INFINITY, lim).estado).toBe("bloqueio");
      expect(avaliarNumero(-1e9, lim).estado).toBe("bloqueio");
      expect(avaliarNumero(1e9, lim).estado).toBe("bloqueio");
    }
  });

  it("vazio (null, undefined, texto vazio) não é avaliado", () => {
    for (const v of [null, undefined, ""]) expect(avaliarNumero(v, massa()).estado).toBe("ok");
  });

  it("mensagem de bloqueio cita a grandeza, a faixa em pt-BR e a unidade", () => {
    const a = avaliarNumero(-5, massa());
    expect(a.estado).toBe("bloqueio");
    expect("mensagem" in a && a.mensagem).toBe("Valor impossível para massa: aceito de 0 a 100.000 g");
  });

  it("mensagem de aviso cita a faixa usual com vírgula decimal e a unidade", () => {
    const t = limitesDe({ grandeza: "G-T-LAB" });
    const a = avaliarNumero(101.5, t);
    expect(a.estado).toBe("aviso");
    expect("mensagem" in a && a.mensagem).toBe("Fora do usual (0 a 100 °C). Confira antes de salvar.");
  });

  it("texto numérico (como o corpo JSON de registro) é coagido; texto não numérico bloqueia", () => {
    expect(avaliarNumero("1e+23", massa()).estado).toBe("bloqueio");
    expect(avaliarNumero("12,5", massa()).estado).toBe("bloqueio");
    expect(avaliarNumero("abc", massa()).estado).toBe("bloqueio");
    expect(avaliarNumero("12.5", massa()).estado).toBe("ok");
  });

  it("campo solto com min/max legados: o legado vira bloqueio (compatibilidade)", () => {
    const l = limitesDe({ label: "X", min: 0, max: 10 });
    expect(avaliarNumero(11, l).estado).toBe("bloqueio");
    expect(avaliarNumero(10, l).estado).toBe("ok");
  });

  it("campo pode sobrescrever o aviso do grupo", () => {
    const l = limitesDe({ grandeza: "G-ALT-CP-MM", aviso: { min: 50, max: 70 } });
    expect(avaliarNumero(72, l).estado).toBe("aviso");
    expect(avaliarNumero(60, l).estado).toBe("ok");
    expect(avaliarNumero(72, l).estado).not.toBe("bloqueio");
  });
});

describe("faixas que deixaram de bloquear e passaram a avisar", () => {
  it("CP de 72 mm de altura (FE19) passa pelo esquema do servidor e só avisa", () => {
    const spec = getSpec("FE19")!;
    const campo = spec.resultado_bruto.find((c) => c.name === "altura_cp_1")!;
    expect(buildFieldSchema(campo).safeParse(72).success).toBe(true);
    const l = limitesDe(campo);
    expect(avaliarNumero(72, l).estado).toBe("aviso");
    expect(avaliarNumero(45, l).estado).toBe("aviso");
    expect(avaliarNumero(-1, l).estado).toBe("bloqueio");
  });

  it("buildZodSchema recusa massa negativa e notação científica absurda em campo de topo", () => {
    const spec = getSpec("FE22")!;
    const r = buildZodSchema(spec).partial().safeParse({ cp_massa_ar: 1e23 });
    expect(r.success).toBe(false);
    const r2 = buildZodSchema(spec).partial().safeParse({ cp_massa_ar: -5 });
    expect(r2.success).toBe(false);
    const ok = buildZodSchema(spec).partial().safeParse({ cp_massa_ar: 4500, umidade_material_pct: 45 });
    expect(ok.success).toBe(true);
  });
});

describe("corpo de prova cilíndrico: teto próprio (diâmetro 300 mm, altura 400 mm)", () => {
  const bloqueio = (chave: string) => todas.find((d) => d.chave === chave)!.limites!.bloqueio;
  const DIAMETRO = ["FE19:R:diametro_cp"];
  const ALTURA = [
    "FE19:R:altura_cp_1", "FE19:R:altura_cp_2", "FE19:R:altura_cp_3",
    "FE19:R:altura_cond_1", "FE19:R:altura_cond_2", "FE19:R:altura_cond_3",
    "FE02:R:exp_altura_cp",
    "FE20:CR:ms_cp_tabela.cp1.espessura_mm", "FE20:CR:ms_cp_tabela.cp2.espessura_mm", "FE20:CR:ms_cp_tabela.cp3.espessura_mm",
  ];

  it("diâmetro bloqueia acima de 300 mm e altura acima de 400 mm nos campos de corpo de prova", () => {
    for (const k of DIAMETRO) expect(bloqueio(k), k).toEqual({ min: 0, max: 300 });
    for (const k of ALTURA) expect(bloqueio(k), k).toEqual({ min: 0, max: 400 });
  });

  it("concreto cilíndrico (cm): diâmetro 30 cm e altura 40 cm", () => {
    for (const cp of ["cp1", "cp2"]) {
      expect(bloqueio(`FE07:CR:fc_tabela.${cp}.diametro_cm`)).toEqual({ min: 0, max: 30 });
      expect(bloqueio(`FE07:CR:fc_tabela.${cp}.altura_cm`)).toEqual({ min: 0, max: 40 });
    }
  });

  it("viga, testemunho, camada e mancha ficam na regra de 10×", () => {
    for (const k of [
      "FE08:CR:tf_tabela.cp1.largura_mm", "FE08:CR:tf_tabela.cp1.altura_mm",
      "FE22:R:espessura_cp_cm", "FE22:R:altura_camada", "FE21:A:espessura_camada_cm",
    ]) {
      const l = todas.find((d) => d.chave === k)!.limites!;
      expect(GRANDEZAS[l.grandeza!].tetoDigitacao, k).toBe(true);
    }
  });
});
