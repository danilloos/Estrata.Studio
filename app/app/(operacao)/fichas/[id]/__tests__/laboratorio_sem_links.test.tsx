/**
 * 0228: o laboratório só navega em /fichas e /perfil. Dentro da tela da ficha, todo atalho que levaria para fora
 * (NF-e, ensaio, projeto de dosagem, lote) vira texto para ele. Varredura por todos os status e por vários tipos de
 * ensaio, nas duas telas (grade e detalhe). Quem não é laboratório segue com os links de sempre.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import { FICHA_STATUSES } from "@/lib/ficha/status";

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/fichas/x" }));
vi.mock("../../actions", () => ({ updateFichaStatusAction: vi.fn() }));
vi.mock("../grade/GradeFicha", () => ({ GradeFicha: () => null }));
vi.mock("../grade/actions", () => ({ updateFichaBodyAction: vi.fn(), updateFichaLoteAction: vi.fn() }));
vi.mock("../EquipamentosDaFicha", () => ({ EquipamentosDaFicha: () => null }));
vi.mock("@/lib/hooks/useFichaAutoSave", () => ({
  useFichaAutoSave: () => ({ status: "idle", lastSavedAt: null, lastError: null, versao: null, flush: vi.fn() }),
}));

import { FichaDetalhe } from "../FichaDetalhe";
import { GradeFichaPanel } from "../grade/GradeFichaPanel";

const FES = ["FE02", "FE04", "FE17", "FE19", "FE20", "FE22", "FE33", "FE34", "FE99"];

function ficha(status: string, fe: string): FichaDetalheRow {
  return {
    id: "ficha-1", unique_id: "X-1", codigo_exibicao: "PCS-1", fe_code: fe, familia: "ligantes", variante: null,
    unidade: "U", obra: "Obra", rodovia: null, pista: null, registro_num: null, estaca_km: "1+000", faixa: null, posicao: null,
    hora_ensaio: null, contrato: "C", data_coleta: "2031-08-01", data_ensaio: "2031-08-02", atributos: {}, resultado_bruto: {},
    resultado_calc: null, inconsistencias: null, status, parecer: null, versao: 1, motivo_reprovacao: null,
    coletado_por: null, ensaiado_por: null, validado_por: null, validado_em: null,
    ensaio_id: "en-1", projeto_dosagem_id: "pd-1", lote_usinagem_id: "lo-1", nfe_id: "nf-1", nfe_numero: "NF-1",
    criado_por: null, criado_em: "2031-08-01T10:00:00Z", atualizado_em: "2031-08-01T10:00:00Z", badge_status: "rascunho",
  } as unknown as FichaDetalheRow;
}

/** Destinos de navegação da página; downloads (/api/) não são navegação para outra tela. */
function destinos(container: HTMLElement): string[] {
  return [...container.querySelectorAll("a[href]")]
    .map((a) => a.getAttribute("href") ?? "")
    .filter((h) => !h.startsWith("/api/"));
}
const dentroDoPermitido = (h: string) => /^\/(fichas|perfil)(\/|\?|$)/.test(h);

describe("laboratório: nenhum atalho para fora de /fichas e /perfil", () => {
  for (const status of FICHA_STATUSES) {
    for (const fe of FES) {
      it(`detalhe · ${fe} · ${status}`, () => {
        const { container } = render(<FichaDetalhe ficha={ficha(status, fe)} versoes={[]} soLaboratorio />);
        expect(destinos(container).filter((h) => !dentroDoPermitido(h))).toEqual([]);
      });
      it(`grade · ${fe} · ${status}`, () => {
        const { container } = render(<GradeFichaPanel ficha={ficha(status, fe)} versoes={[]} soLaboratorio />);
        expect(destinos(container).filter((h) => !dentroDoPermitido(h))).toEqual([]);
      });
    }
  }

  it("o texto continua na tela (o laboratório vê o vínculo, só não clica)", () => {
    const { getByTestId, queryByTestId } = render(<FichaDetalhe ficha={ficha("em_ensaio", "FE17")} versoes={[]} soLaboratorio />);
    expect(getByTestId("ficha-detalhe-nfe-origem").textContent).toContain("NF-1");
    expect(getByTestId("ficha-detalhe-nfe-origem").tagName).not.toBe("A");
    expect(getByTestId("ficha-detalhe-vinculos").textContent).toContain("Lote de usinagem");
    expect(queryByTestId("ficha-detalhe-vinculos")?.querySelectorAll("a").length).toBe(0);
  });
});

describe("outros papéis: os links seguem como antes", () => {
  it("detalhe: NF-e, ensaio, projeto e lote são links", () => {
    const { container } = render(<FichaDetalhe ficha={ficha("em_ensaio", "FE17")} versoes={[]} />);
    expect(destinos(container)).toEqual(
      expect.arrayContaining(["/nfe/nf-1", "/ensaios/en-1", "/projetos/pd-1", "/lotes/lo-1"])
    );
  });
  it("grade: o link da NF-e continua", () => {
    const { container } = render(<GradeFichaPanel ficha={ficha("em_ensaio", "FE17")} versoes={[]} />);
    expect(destinos(container)).toContain("/nfe/nf-1");
  });
});
