import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { BalaoObra, BalaoPonto } from "../BalaoMapa";
import { LegendaMapa } from "../LegendaMapa";
import { ControleVista } from "../ControleVista";
import { SecaoFiltro } from "../SecaoFiltro";
import { adicionarCamadaPontos } from "../mapa_camadas";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";
import type { PontoMaterial } from "@/lib/domain/obra/pontos";

/** Contrato de movimento da T-212 (SPECS §Home-Obras §15.8): tokens do DS e desligado em movimento reduzido. */

const OBRA: ObraEscolha = {
  id: "a", nome: "Obra A", codigo: null, role: "gestor", situacao: "ativo", projeto_id: "p1", projeto_nome: "C",
  ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null,
};
const PONTO: PontoMaterial = {
  id: "s1", camada: "jazidas", titulo: "SP-01", codigo: null, detalhe: null, rodovia: null, km: null, coord: null,
  projeto_id: null, obra_id: null, furo_tipo: null, furo_status: null, furo_origem: null, jazida_status: null, jazida_conf: null,
};

afterEach(() => vi.unstubAllGlobals());

describe("movimento T-212", () => {
  it("balões entram com animação e a desligam em movimento reduzido", () => {
    render(<BalaoObra obra={OBRA} fixada={false} entrando={null} onEntrar={vi.fn()} onFechar={vi.fn()} />);
    render(<BalaoPonto ponto={PONTO} acao={{ tipo: "sem_obra" }} fixado={false} onAbrir={vi.fn()} onFechar={vi.fn()} />);
    for (const nome of ["Obra selecionada", "Ponto selecionado"]) {
      const c = screen.getByRole("region", { name: nome }).className;
      expect(c, nome).toMatch(/animate-page-enter/);
      expect(c, nome).toMatch(/motion-reduce:animate-none/);
    }
  });

  it("botões da legenda e das camadas mudam de cor com o token de estado", () => {
    render(<LegendaMapa contagem={{ ativo: 1, pausado: 0, encerrado: 0 }} situacoesAtivas={["ativo"]} onAlternarSituacao={vi.fn()}
      tipos={[{ token: "oae", rotulo: "OAE", n: 1, icone: "oae" }]} tiposAtivos={[]} onAlternarTipo={vi.fn()} />);
    render(<ControleVista vista="materiais" onMudarVista={vi.fn()} contagem={{ furos: 1, jazidas: 0, pedreiras: 0, usinas: 0 }}
      camadasAtivas={["furos"]} onAlternarCamada={vi.fn()} estado="pronto" />);
    for (const nome of [/Ativa/, /OAE/, /Furos de sondagem/]) {
      const c = screen.getByRole("button", { name: nome }).className;
      expect(c).toMatch(/transition-colors/);
      expect(c).toMatch(/duration-state/);
      expect(c).toMatch(/motion-reduce:transition-none/);
    }
  });

  it("corpo da seção de filtro anima as linhas com o token de painel", () => {
    render(<SecaoFiltro titulo="Geral"><p>x</p></SecaoFiltro>);
    const corpo = document.getElementById(screen.getByRole("button", { name: "Geral" }).getAttribute("aria-controls")!)!;
    expect(corpo.className).toMatch(/duration-panel/);
    expect(corpo.className).toMatch(/motion-reduce:transition-none/);
  });

  it("transição de opacidade das camadas do mapa vira 0 em movimento reduzido", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    const map = { hasImage: () => true, addImage: vi.fn(), addSource: vi.fn(), addLayer: vi.fn() };
    adicionarCamadaPontos(map as never, { type: "FeatureCollection", features: [] }, null);
    expect(map.addLayer.mock.calls[0][0].paint["icon-opacity-transition"]).toEqual({ duration: 0, delay: 0 });
  });
});
