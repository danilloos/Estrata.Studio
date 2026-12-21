import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { PontoProjetoIntervalo, PontoTerrenoIntervalo } from "@/lib/domain/cadastro/perfil_intervalo";
import { PerfilTopografiaTabela } from "../PerfilTopografiaTabela";

const ROTULO = "Baixar topografia do trecho (CSV)";
const NOME_TABELA = "Topografia do intervalo (resumo a cada 100 m)";

// 20 pontos, de 20 m em 20 m, do km 20,00 ao 20,38 (km SNV = km do marco - 10)
const TOPO: PontoTerrenoIntervalo[] = Array.from({ length: 20 }, (_, i) => {
  const km = Math.round((20 + i * 0.02) * 1000) / 1000;
  return { km, cota: 100 + i * 0.1234, trecho: "999BBA0010", kmSnv: Math.round((km - 10) * 1000) / 1000 };
});

const proj = (km: number, cota: number, trecho = "999BBA0010"): PontoProjetoIntervalo => ({
  km,
  cota,
  trecho,
  kmSnv: km - 10,
  comp_curva_m: 0,
  rampa_entrada_pct: null,
  rampa_saida_pct: null,
});

function montar(terreno: PontoTerrenoIntervalo[], projeto: PontoProjetoIntervalo[] = [], mostrarProjeto = true) {
  return render(<PerfilTopografiaTabela de={20} ate={20.4} terreno={terreno} projeto={projeto} mostrarProjeto={mostrarProjeto} />);
}

describe("PerfilTopografiaTabela", () => {
  it("sem terreno: nem tabela nem botão", () => {
    montar([]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: ROTULO })).toBeNull();
  });

  it("resumo a cada 100 m, cota em 2 casas e km em 3", () => {
    montar(TOPO);
    const tabela = screen.getByRole("table", { name: NOME_TABELA });
    const linhas = within(tabela).getAllByRole("row");
    expect(linhas).toHaveLength(1 + 5);
    expect(within(tabela).getByRole("columnheader", { name: "Km" })).toBeInTheDocument();
    expect(within(tabela).getByRole("columnheader", { name: "Terreno (m)" })).toBeInTheDocument();
    expect(within(linhas[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["20,000", "100,00"]);
  });

  it("sem projeto: sem colunas de projeto, diferença e leitura", () => {
    montar(TOPO);
    expect(screen.queryByRole("columnheader", { name: "Projeto (m)" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Diferença (m)" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Leitura" })).toBeNull();
  });

  it("com projeto: Projeto, Diferença e leitura corte/aterro (terreno acima = corte)", () => {
    // projeto reto a 100,50 de 20,0 a 20,4: terreno 100,00 (aterro 0,50) no começo; 101,23 (corte) no fim
    montar(TOPO, [proj(20, 100.5), proj(20.4, 100.5)]);
    const tabela = screen.getByRole("table", { name: NOME_TABELA });
    expect(within(tabela).getByRole("columnheader", { name: "Projeto (m)" })).toBeInTheDocument();
    expect(within(tabela).getByRole("columnheader", { name: "Diferença (m)" })).toBeInTheDocument();
    expect(within(tabela).getByRole("columnheader", { name: "Leitura" })).toBeInTheDocument();
    const linhas = within(tabela).getAllByRole("row");
    expect(within(linhas[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["20,000", "100,00", "100,50", "0,50", "Aterro"]);
    const ultima = within(linhas[linhas.length - 1]).getAllByRole("cell");
    expect(ultima[4].textContent).toBe("Corte");
  });

  it("km sem projeto fica com traço nas colunas do projeto", () => {
    montar(TOPO, [proj(20.2, 100.5), proj(20.4, 100.5)]);
    const tabela = screen.getByRole("table", { name: NOME_TABELA });
    const linhas = within(tabela).getAllByRole("row");
    expect(within(linhas[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["20,000", "100,00", "—", "—", "—"]);
  });

  it("mostrarProjeto desligado: some as colunas do projeto", () => {
    montar(TOPO, [proj(20, 100.5), proj(20.4, 100.5)], false);
    expect(screen.queryByRole("columnheader", { name: "Projeto (m)" })).toBeNull();
  });

  it("a legenda diz que é resumo e quantos pontos existem", () => {
    montar(TOPO);
    expect(screen.getByTestId("legenda-topografia").textContent).toBe(
      "Terreno primitivo, em resumo: um ponto a cada 100 m. O intervalo tem 20 pontos no total; baixe a planilha para ver todos."
    );
  });

  it("legenda no singular com 1 ponto", () => {
    montar([TOPO[0]]);
    expect(screen.getByTestId("legenda-topografia").textContent).toContain("O intervalo tem 1 ponto no total");
  });

  it("tabela compacta: não estica na largura toda e rola dentro de um recipiente", () => {
    montar(TOPO);
    const tabela = screen.getByRole("table", { name: NOME_TABELA });
    expect(tabela.className).toMatch(/\bw-auto\b/);
    expect(tabela.className).not.toMatch(/\bw-full\b/);
    expect(tabela.parentElement?.className).toMatch(/max-h-64/);
    expect(tabela.parentElement?.className).toMatch(/overflow-auto/);
  });

  it("botão acessível por nome", () => {
    montar(TOPO);
    const b = screen.getByRole("button", { name: ROTULO });
    expect(b).toHaveAttribute("type", "button");
    expect(b.className).toMatch(/btn/);
  });
});

describe("PerfilTopografiaTabela: baixar a planilha completa", () => {
  let blobs: Blob[];
  let baixados: { href: string; download: string }[];

  beforeEach(() => {
    blobs = [];
    baixados = [];
    vi.stubGlobal(
      "URL",
      Object.assign(Object.create(URL), URL, {
        createObjectURL: vi.fn((b: Blob) => {
          blobs.push(b);
          return "blob:csv";
        }),
        revokeObjectURL: vi.fn(),
      })
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      baixados.push({ href: this.href, download: this.download });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const bytes = (b: Blob) =>
    new Promise<Uint8Array>((ok) => {
      const r = new FileReader();
      r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
      r.readAsArrayBuffer(b);
    });
  const linhasDo = async (b: Blob) => {
    const u = await bytes(b);
    return { u, linhas: new TextDecoder("utf-8", { ignoreBOM: true }).decode(u).slice(1).trimEnd().split("\r\n") };
  };

  it("um trecho: CSV com BOM, cabeçalho, vírgula decimal, valor gravado (3 casas) e TODOS os pontos", async () => {
    montar(TOPO);
    fireEvent.click(screen.getByRole("button", { name: ROTULO }));
    expect(blobs).toHaveLength(1);
    expect(baixados).toEqual([{ href: "blob:csv", download: "topografia-999BBA0010.csv" }]);
    const { u, linhas } = await linhasDo(blobs[0]);
    expect([...u.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(linhas[0]).toBe("Trecho SNV;Km;Cota (m)");
    expect(linhas).toHaveLength(1 + 20);
    expect(linhas[1]).toBe("999BBA0010;10,000;100,000");
    expect(linhas[2]).toBe("999BBA0010;10,020;100,123");
    expect(blobs[0].type).toMatch(/^text\/csv/);
  });

  it("vários trechos: um só cabeçalho e um BOM, linhas agrupadas por trecho com o km SNV gravado", async () => {
    const outro: PontoTerrenoIntervalo[] = [
      { km: 20.3, cota: 90, trecho: "999BBA0020", kmSnv: 0 },
      { km: 20.4, cota: 91, trecho: "999BBA0020", kmSnv: 0.1 },
    ];
    montar([...TOPO.filter((p) => p.km < 20.3), ...outro]);
    fireEvent.click(screen.getByRole("button", { name: ROTULO }));
    expect(baixados[0].download).toBe("topografia-marcos-20-a-20.4.csv");
    const { u, linhas } = await linhasDo(blobs[0]);
    expect([...u.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(linhas.filter((l) => l.startsWith("Trecho SNV"))).toHaveLength(1);
    expect(linhas).toHaveLength(1 + 15 + 2);
    expect(linhas[linhas.length - 2]).toBe("999BBA0020;0,000;90,000");
    expect(linhas[linhas.length - 1]).toBe("999BBA0020;0,100;91,000");
  });
});
