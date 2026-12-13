import { describe, it, expect } from "vitest";
import { destinoNoLink, mensagemMotorista, urlTicketCarga } from "./ticket";

describe("urlTicketCarga (L6: QR com o km visível no texto)", () => {
  it("monta /c/<código>?destino=<rodovia>-km-<km com 3 casas>", () => {
    expect(urlTicketCarga("https://app.x", "K7M2-Q9T6", "BR-116", 412.3)).toBe(
      "https://app.x/c/K7M2-Q9T6?destino=BR-116-km-412.300"
    );
  });
  it("tira barra do fim da base e espaços da rodovia", () => {
    expect(urlTicketCarga("https://app.x/", "K7M2-Q9T6", "br 116", 7)).toBe(
      "https://app.x/c/K7M2-Q9T6?destino=BR116-km-7.000"
    );
  });
  it("destinoNoLink isolado", () => {
    expect(destinoNoLink("BA-099", 0.5)).toBe("BA-099-km-0.500");
  });
});

describe("mensagemMotorista", () => {
  it("leva código, placa, destino e o link", () => {
    const m = mensagemMotorista({ codigo: "K7M2-Q9T6", placa: "ABC1D23", destino: "BR-116 km 412,300", url: "https://app.x/c/K7M2-Q9T6" });
    expect(m).toContain("K7M2-Q9T6");
    expect(m).toContain("ABC1D23");
    expect(m).toContain("BR-116 km 412,300");
    expect(m).toContain("https://app.x/c/K7M2-Q9T6");
  });

  it("T-269: termina com a linha de privacidade e o link /c/<código>/privacidade (política do cliente dono da carga)", () => {
    const m = mensagemMotorista({ codigo: "K7M2-Q9T6", placa: "ABC1D23", destino: "BR-116 km 412,300", url: "https://app.x/c/K7M2-Q9T6?destino=BR-116-km-412.300" });
    expect(m.split("\n").pop()).toBe("Seus dados (nome e WhatsApp) são usados só para identificar esta carga. Saiba mais: https://app.x/c/K7M2-Q9T6/privacidade");
  });

  it("T-259: URL inválida não quebra a mensagem", () => {
    expect(mensagemMotorista({ codigo: "A", placa: "B", destino: "C", url: "nao-e-url" })).not.toContain("privacidade");
  });
});
