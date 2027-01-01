import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { HistoricoVersoes } from "../HistoricoVersoes";
import { FresagemDetalhe } from "@/app/(operacao)/fresagem/[id]/FresagemDetalhe";
import type { AuditoriaRow } from "@/lib/admin/schema";
import type { FresagemDetail } from "@/lib/fresagem/schema";

/**
 * Erro de hidratação do React (#418) em /fresagem/<id>: as datas com hora (histórico de versões, "Cadastrado em",
 * "atualizado em") eram escritas no fuso do ambiente que renderiza: o servidor (UTC) e o navegador (fuso da pessoa)
 * escreviam horas diferentes e o React reclamava. A tela promete Brasília: o texto tem de ser o MESMO em qualquer fuso.
 */
vi.mock("@/lib/auditoria/actions", () => ({ restaurarVersaoAction: vi.fn() }));
vi.mock("@/lib/hooks/useGeoCaptura", () => ({ useGeoCaptura: () => vi.fn(async () => ({ lat: null, lng: null })) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(operacao)/fresagem/actions", () => ({ atualizarFresagemAction: vi.fn() }));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({ usePodeEscrever: () => false }));

const TZ_ORIGINAL = process.env.TZ;
afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env.TZ;
  else process.env.TZ = TZ_ORIGINAL;
});

// 01:30 UTC de 11/12 = 22:30 de 10/12 em Brasília.
const TS = "2026-12-11T01:30:00Z";
const versao: AuditoriaRow = {
  id: "aud-1",
  ts: TS,
  acao: "UPDATE",
  entidade_tipo: "fresagem_registro",
  entidade_id: "f-1",
  user_id: "u-1",
  autor_nome: "Maria",
  antes: { volume_m3: 40 },
  depois: { volume_m3: 50 },
  capturado_lat: null,
  capturado_lng: null,
};
const fresagem = {
  id: "f-1",
  data: "2026-12-10",
  medida: "volume_solto",
  quantidade: 50,
  massa: null,
  cancelado_em: null,
  cancelamento_motivo: null,
  largura_m: 3,
  placa_caminhao: "ABC1D23",
  observacao: null,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_a",
  criado_em: TS,
  atualizado_em: TS,
  criado_por_nome: "Maria",
} as unknown as FresagemDetail;

describe("datas com hora de /fresagem/<id> (#418)", () => {
  for (const tz of ["UTC", "America/Sao_Paulo", "Asia/Tokyo"]) {
    it(`histórico de versões escreve a hora de Brasília com o ambiente em ${tz}`, () => {
      process.env.TZ = tz;
      render(<HistoricoVersoes entidadeTipo="fresagem_registro" entidadeId="f-1" versoes={[versao]} podeRestaurar={false} path="/fresagem/f-1" />);
      expect(document.body.textContent).toContain("10/12/2026, 22:30");
    });

    it(`"Cadastrado em" e "atualizado em" escrevem a hora de Brasília com o ambiente em ${tz}`, () => {
      process.env.TZ = tz;
      render(<FresagemDetalhe fresagem={fresagem} versoes={[]} podeRestaurar={false} podeCancelar={false} />);
      const texto = document.body.textContent ?? "";
      expect(texto).toMatch(/Cadastrado em 10\/12\/2026,? 22:30/);
      expect(texto).toMatch(/atualizado em 10\/12\/2026,? 22:30/i);
    });
  }
});
