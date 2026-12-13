import { describe, it, expect } from "vitest";
import {
  ACCENT_PADRAO_VDC,
  accentCssVars,
  buildAccentRamp,
  contrastRatio,
  darkenUntilContrast,
  hexToRgb,
  isHex,
  lightenUntilContrast,
  luminance,
  rgbToChannels,
  rgbToHex,
  validateAccent,
} from "../accent";

const PARCHMENT = { r: 247, g: 246, b: 242 };
const FOREST_INK = { r: 0, g: 31, b: 31 };

describe("conversão de cor", () => {
  it("aceita só #RRGGBB", () => {
    expect(isHex("#22B8B5")).toBe(true);
    expect(isHex("#22b8b5")).toBe(true);
    expect(isHex("#2B5")).toBe(false);
    expect(isHex("22B8B5")).toBe(false);
    expect(isHex("#22B8B5FF")).toBe(false);
    expect(isHex("rgb(34,184,181)")).toBe(false);
  });

  it("hex → rgb → hex é ida e volta", () => {
    expect(rgbToHex(hexToRgb("#22b8b5"))).toBe("#22b8b5");
    expect(hexToRgb("#000000")).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb("#ffffff")).toEqual({ r: 255, g: 255, b: 255 });
  });

  it("hex inválido levanta erro em vez de devolver lixo", () => {
    expect(() => hexToRgb("nope")).toThrow(/inválida/);
  });

  it("canais saem no formato que a CSS var espera", () => {
    expect(rgbToChannels(hexToRgb("#22B8B5"))).toBe("34 184 181");
  });
});

describe("contraste WCAG", () => {
  it("preto sobre branco é 21:1", () => {
    expect(
      contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })
    ).toBeCloseTo(21, 1);
  });

  it("cor contra ela mesma é 1:1", () => {
    expect(contrastRatio(FOREST_INK, FOREST_INK)).toBeCloseTo(1, 5);
  });

  it("é simétrico — ordem dos argumentos não importa", () => {
    const a = hexToRgb("#a36a14");
    expect(contrastRatio(a, PARCHMENT)).toBeCloseTo(
      contrastRatio(PARCHMENT, a),
      10
    );
  });

  it("reproduz os pares publicados no anexo de a11y da DS", () => {
    // Forest Ink sobre parchment — texto primário, "15,8:1 AAA".
    expect(contrastRatio(FOREST_INK, PARCHMENT)).toBeCloseTo(15.8, 0);
    // Saffron sobre parchment — valor técnico, "4,6:1 AA".
    expect(contrastRatio(hexToRgb("#a36a14"), PARCHMENT)).toBeCloseTo(4.6, 0);
    // Âmbar puro sobre parchment — "2,3:1", reprovado para texto de propósito.
    expect(contrastRatio(hexToRgb("#D7A84A"), PARCHMENT)).toBeLessThan(3);
  });

  it("luminância cresce monotonicamente do preto ao branco", () => {
    expect(luminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
    expect(luminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(luminance(hexToRgb("#808080"))).toBeGreaterThan(0.1);
    expect(luminance(hexToRgb("#808080"))).toBeLessThan(0.3);
  });
});

describe("calibragem por busca binária", () => {
  it("devolve a cor intacta quando ela já passa", () => {
    const jaEscuro = hexToRgb("#0b6f6c");
    expect(darkenUntilContrast(jaEscuro, PARCHMENT, 4.5)).toEqual(jaEscuro);
  });

  it("escurece o mínimo necessário para bater o alvo", () => {
    const verde = hexToRgb("#52AE32");
    expect(contrastRatio(verde, PARCHMENT)).toBeLessThan(4.5);

    const calibrado = darkenUntilContrast(verde, PARCHMENT, 4.5);
    const ratio = contrastRatio(calibrado, PARCHMENT);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    // "mínimo necessário": não passa muito do alvo. Se passasse, estaria
    // escurecendo demais e descaracterizando a cor do cliente.
    expect(ratio).toBeLessThan(4.75);
  });

  it("clareia contra fundo escuro (caminho do passo 300)", () => {
    const escuro = hexToRgb("#0b6f6c");
    expect(contrastRatio(escuro, FOREST_INK)).toBeLessThan(4.5);

    const calibrado = lightenUntilContrast(escuro, FOREST_INK, 4.5);
    expect(contrastRatio(calibrado, FOREST_INK)).toBeGreaterThanOrEqual(4.5);
  });

  it("é determinística — mesma entrada, mesma saída", () => {
    const a = darkenUntilContrast(hexToRgb("#52AE32"), PARCHMENT, 4.5);
    const b = darkenUntilContrast(hexToRgb("#52AE32"), PARCHMENT, 4.5);
    expect(a).toEqual(b);
  });

  it("não entra em loop com alvo inalcançável — devolve o extremo", () => {
    // 21:1 contra parchment é impossível (só preto sobre branco puro dá 21).
    const r = darkenUntilContrast(hexToRgb("#52AE32"), PARCHMENT, 21);
    expect(r).toEqual({ r: 0, g: 0, b: 0 });
  });
});

describe("rampa de acento", () => {
  it("preserva a semente crua em `seed`", () => {
    // A cor do cliente nunca se perde: fica disponível para superfície
    // preenchida, onde contraste de borda não se aplica.
    expect(buildAccentRamp("#52AE32").seed).toBe("#52ae32");
    expect(buildAccentRamp(ACCENT_PADRAO_VDC).seed).toBe("#22b8b5");
  });

  it("calibra o passo 500 — a regra da DS vence a amostra da DS", () => {
    // A prova viva lista 500 = semente crua e anota 3,4:1 para um verde
    // de cliente. O número não se sustenta: #52AE32 dá 2,60:1 sobre parchment e
    // o ciano VDC dá 2,26:1 — os dois acentos oficiais reprovariam no ≥3:1
    // que a própria DS exige para borda/foco. O anel de foco do produto
    // inteiro ficaria abaixo de WCAG 1.4.11, então o passo é calibrado.
    for (const semente of ["#52AE32", ACCENT_PADRAO_VDC]) {
      const ramp = buildAccentRamp(semente);
      expect(ramp[500]).not.toBe(ramp.seed);
      expect(
        contrastRatio(hexToRgb(ramp[500]), PARCHMENT)
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("deixa o 500 intacto quando a semente já rende 3:1", () => {
    const ramp = buildAccentRamp("#0b6f6c");
    expect(ramp[500]).toBe("#0b6f6c");
  });

  it("passo 50 é quase branco e 900 é o mais escuro", () => {
    const ramp = buildAccentRamp("#52AE32");
    expect(luminance(hexToRgb(ramp[50]))).toBeGreaterThan(0.8);
    expect(luminance(hexToRgb(ramp[900]))).toBeLessThan(
      luminance(hexToRgb(ramp[700]))
    );
  });
});

describe("validateAccent — os 3 pontos da DS", () => {
  it("VDC (ciano) passa nos 3 pontos depois da calibragem", () => {
    const v = validateAccent(ACCENT_PADRAO_VDC);
    expect(v.valido).toBe(true);
    expect(v.checks).toHaveLength(3);
    expect(v.checks.every((c) => c.passa)).toBe(true);
  });

  it("o 300 do ciano VDC bate os 7,1:1 que a DS publica", () => {
    // Ponto onde o cálculo confere exatamente com o anexo de a11y — serve
    // de âncora de que a fórmula de contraste está certa, e de que a
    // divergência do passo 500 é da amostra, não do motor.
    const v = validateAccent(ACCENT_PADRAO_VDC);
    const c300 = v.checks.find((c) => c.ponto.includes("300"));
    expect(c300?.ratio).toBeCloseTo(7.1, 1);
  });

  it("verde de cliente é aceito, com os 3 passos derivados", () => {
    // O verde cru tem 2,60:1 sobre parchment e seria ilegível como cor de
    // link. Em vez de rejeitar a cor do cliente, o sistema escurece.
    const v = validateAccent("#52AE32");
    expect(v.valido).toBe(true);
    expect(v.ramp.seed).toBe("#52ae32");
    expect(v.ramp[700]).not.toBe("#52ae32");
    expect(v.seedServeComoBorda).toBe(false);

    // O verde é escuro o bastante para servir cru como nav ativa sobre
    // Forest Ink (6,14:1), então o 300 NÃO desvia — só 500 e 700.
    expect(v.calibracoes.map((c) => c.passo).sort()).toEqual([500, 700]);
    expect(v.ramp[300]).toBe("#52ae32");
    expect(v.calibracoes.every((c) => c.de === "#52ae32")).toBe(true);
    expect(v.calibracoes.find((c) => c.passo === 700)?.motivo).toMatch(
      /4,5:1 sobre parchment/
    );

    expect(
      contrastRatio(hexToRgb(v.ramp[700]), PARCHMENT)
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("300 e 700 nunca são ambos a semente — os alvos são exclusivos", () => {
    // Não existe cor que renda 4,5:1 contra Forest Ink E contra parchment ao
    // mesmo tempo (precisaria de luminância ≥0,25 e ≤0,17). Logo, pelo menos
    // um dos dois passos sempre desvia. Um `calibrado` booleano genérico não
    // informaria nada útil; por isso o sinal exposto é o do passo 500.
    for (const semente of ["#52AE32", "#22B8B5", "#0b6f6c", "#7a2251"]) {
      const v = validateAccent(semente);
      const desviou = (p: 300 | 700) =>
        v.calibracoes.some((c) => c.passo === p);
      expect(desviou(300) || desviou(700)).toBe(true);
      expect(v.valido).toBe(true);
    }
  });

  it("semente escura o bastante serve de borda sem desvio", () => {
    const v = validateAccent("#0b6f6c");
    expect(v.seedServeComoBorda).toBe(true);
    expect(v.calibracoes.map((c) => c.passo)).not.toContain(500);
    expect(v.ramp[500]).toBe("#0b6f6c");
    expect(v.ramp[700]).toBe("#0b6f6c");
  });

  it("cada check carrega o mínimo que aplicou (4,5 texto / 3 não-texto)", () => {
    const v = validateAccent(ACCENT_PADRAO_VDC);
    const minimos = v.checks.map((c) => c.minimo);
    expect(minimos).toEqual([4.5, 4.5, 3]);
  });

  it("semente degenerada (quase-branco) ainda converge para algo válido", () => {
    // Escurecer um quase-branco funciona: vira cinza escuro. A cor deixa de
    // ser reconhecível como a do cliente, mas o produto continua acessível —
    // e o /admin mostra as 3 calibragens, deixando óbvio que a escolha foi
    // ruim sem bloquear o salvamento.
    const v = validateAccent("#fffefe");
    expect(v.valido).toBe(true);
    expect(v.seedServeComoBorda).toBe(false);
    expect(
      contrastRatio(hexToRgb(v.ramp[500]), PARCHMENT)
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("accentCssVars — injeção no shell", () => {
  it("emite as 5 vars em formato de canal", () => {
    const vars = accentCssVars("#22B8B5");
    expect(Object.keys(vars)).toEqual([
      "--accent-50",
      "--accent-300",
      "--accent-500",
      "--accent-700",
      "--accent-900",
    ]);
    // 500 sai CALIBRADO (a semente ciano não rende 3:1 sobre parchment), por
    // isso não é "34 184 181". O contrato aqui é o formato de canal.
    expect(vars["--accent-500"]).toMatch(/^\d+ \d+ \d+$/);
    expect(vars["--accent-300"]).toMatch(/^\d+ \d+ \d+$/);
  });

  it("cai no padrão VDC quando não há cor — sem explodir", () => {
    // Um hex corrompido no banco não pode derrubar a aplicação inteira.
    const padrao = accentCssVars(ACCENT_PADRAO_VDC);
    expect(accentCssVars(null)).toEqual(padrao);
    expect(accentCssVars(undefined)).toEqual(padrao);
    expect(accentCssVars("")).toEqual(padrao);
    expect(accentCssVars("lixo")).toEqual(padrao);
    expect(accentCssVars("#GGGGGG")).toEqual(padrao);
  });

  it("tenant diferente produz acento diferente", () => {
    expect(accentCssVars("#52AE32")).not.toEqual(accentCssVars("#22B8B5"));
  });
});
