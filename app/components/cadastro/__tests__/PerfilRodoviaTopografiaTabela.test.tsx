import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { DadosTrecho, TrechoSnv } from "@/lib/cadastro/greide/schema";

vi.mock("@/lib/cadastro/greide/actions", () => ({
  carregarTrechoAction: vi.fn(async () => ({ ok: false, error: "x" })),
  gravarGreideAction: vi.fn(),
  removerPontoGreideAction: vi.fn(),
}));

import { PerfilRodovia } from "../PerfilRodovia";

const EIXO = "44444444-4444-4444-4444-444444444444";
const TRECHOS: TrechoSnv[] = [{ trecho_snv: "999BBA0010", km_snv_ini: 20, km_snv_fim: 20.4 }];
// 20 pontos, de 20 m em 20 m, do km 20,00 ao 20,38
const TOPO = Array.from({ length: 20 }, (_, i) => ({ km: Math.round((20 + i * 0.02) * 1000) / 1000, cota: 100 + i * 0.1 }));

const BASE: DadosTrecho = {
  trecho: "999BBA0010",
  terreno: [
    { km: 20, cota: 100 },
    { km: 20.4, cota: 101 },
  ],
  greide: { EXISTENTE: [], PLANEJADO: [], EXECUTADO: [] },
};

function montar(dados: DadosTrecho) {
  return render(
    <PerfilRodovia eixoId={EIXO} eixoCodigo="BR999BA-PS" trechos={TRECHOS} indiceInicial={0} inicial={dados} podeEditar={false} />
  );
}

const ROTULO = "Baixar topografia do trecho (CSV)";

describe("PerfilRodovia: tabela da topografia", () => {
  it("sem topografia: nem tabela nem botão", () => {
    montar(BASE);
    expect(screen.queryByRole("table", { name: /topografia/i })).toBeNull();
    expect(screen.queryByRole("button", { name: ROTULO })).toBeNull();
  });

  it("com topografia vazia: nada novo", () => {
    montar({ ...BASE, topografia: [] });
    expect(screen.queryByRole("button", { name: ROTULO })).toBeNull();
  });

  it("com topografia: tabela resumida a cada 100 m, com cabeçalho e valores formatados", () => {
    montar({ ...BASE, topografia: TOPO });
    const tabela = screen.getByRole("table", { name: "Topografia do trecho (resumo a cada 100 m)" });
    const linhas = within(tabela).getAllByRole("row");
    expect(linhas).toHaveLength(1 + 5); // km 20,0 / 20,1 / 20,2 / 20,3 / 20,4 (o último pelo ponto 20,38, a 20 m)
    expect(within(tabela).getByRole("columnheader", { name: "Km" })).toBeInTheDocument();
    expect(within(tabela).getByRole("columnheader", { name: "Cota (m)" })).toBeInTheDocument();
    expect(within(linhas[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["20,000", "100,000"]);
  });

  it("a legenda diz por escrito que é resumo e quantos pontos existem", () => {
    montar({ ...BASE, topografia: TOPO });
    expect(screen.getByTestId("legenda-topografia").textContent).toBe(
      "Resumo da topografia: um ponto a cada 100 m. O trecho tem 20 pontos no total; baixe a planilha para ver todos."
    );
  });

  it("legenda no singular com 1 ponto", () => {
    montar({ ...BASE, topografia: [{ km: 20, cota: 100 }] });
    expect(screen.getByTestId("legenda-topografia").textContent).toContain("O trecho tem 1 ponto no total");
  });

  it("a tabela rola dentro de um recipiente, como as outras", () => {
    montar({ ...BASE, topografia: TOPO });
    const tabela = screen.getByRole("table", { name: /Topografia do trecho/ });
    expect(tabela.parentElement?.className).toMatch(/max-h-64/);
    expect(tabela.parentElement?.className).toMatch(/overflow-auto/);
  });

  it("botão acessível por nome, com alvo de 44 px no celular", () => {
    montar({ ...BASE, topografia: TOPO });
    const b = screen.getByRole("button", { name: ROTULO });
    expect(b).toHaveAttribute("type", "button");
    expect(b.className).toMatch(/btn/);
  });

  it("o <desc> do gráfico cita a topografia quando ela existe e não cita sem ela", () => {
    const { container, unmount } = montar({ ...BASE, topografia: TOPO });
    expect(container.querySelector("svg desc")?.textContent).toContain("Terreno da topografia: 20 pontos.");
    unmount();
    const r = montar(BASE);
    expect(r.container.querySelector("svg desc")?.textContent).not.toContain("topografia");
  });
});

describe("PerfilRodovia: baixar a planilha completa", () => {
  let blobs: Blob[];
  let baixados: { href: string; download: string }[];

  beforeEach(() => {
    blobs = [];
    baixados = [];
    vi.stubGlobal("URL", Object.assign(Object.create(URL), URL, {
      createObjectURL: vi.fn((b: Blob) => {
        blobs.push(b);
        return "blob:csv";
      }),
      revokeObjectURL: vi.fn(),
    }));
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

  it("baixa um CSV com BOM, cabeçalho, vírgula decimal e TODOS os pontos", async () => {
    montar({ ...BASE, topografia: TOPO });
    fireEvent.click(screen.getByRole("button", { name: ROTULO }));
    expect(blobs).toHaveLength(1);
    expect(baixados).toEqual([{ href: "blob:csv", download: "topografia-999BBA0010.csv" }]);
    const b = await bytes(blobs[0]);
    expect([...b.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder("utf-8", { ignoreBOM: true }).decode(b).slice(1);
    const linhas = texto.trimEnd().split("\r\n");
    expect(linhas[0]).toBe("Trecho SNV;Km;Cota (m)");
    expect(linhas).toHaveLength(1 + 20);
    expect(linhas[1]).toBe("999BBA0010;20,000;100,000");
    expect(linhas[2]).toBe("999BBA0010;20,020;100,100");
    expect(blobs[0].type).toMatch(/^text\/csv/);
  });
});
