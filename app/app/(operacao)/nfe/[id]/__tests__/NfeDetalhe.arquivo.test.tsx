/** Detalhe da nota lida de arquivo: blocos Itens, Impostos e Transporte, origem e chave de acesso (tarefa 5). */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NfeDetalhe } from "../NfeDetalhe";
import type { NfeDetalhe as NfeDetalheData, NfeArquivoDados, NfeItemNota, NfeAnexo } from "@/lib/nfe/schema";

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const NF: NfeDetalheData = {
  id: "nf-1",
  numero: "123",
  data_nf: "2026-11-05",
  quantidade_t: 30.5,
  status: "rascunho",
  valor_unitario: null,
  data_chegada: null,
  ensaios: null,
  observacao: null,
  criado_em: "2026-11-05T10:00:00Z",
  atualizado_em: null,
  criado_por: null,
  fornecedor_id: null,
  fornecedor_nome: "Distribuidora Modelo Ltda",
  fornecedor_cnpj: "12345678000190",
  ligante_id: "lig-1",
  ligante_nome: "CAP 50/70",
  ligante_codigo: "COT.LIG.001",
  local_entrega_id: null,
  local_entrega_nome: null,
};

const VAZIO: NfeArquivoDados = {
  origem: "manual",
  chave_acesso: null,
  serie: null,
  modelo: null,
  emitente_cnpj: null,
  emitente_nome: null,
  data_emissao: null,
  natureza_operacao: null,
  valor_produtos: null,
  valor_frete: null,
  valor_seguro: null,
  valor_desconto: null,
  valor_outros: null,
  valor_icms: null,
  valor_icms_st: null,
  valor_ipi: null,
  valor_pis: null,
  valor_cofins: null,
  valor_total: null,
  frete_modalidade: null,
  transportador_nome: null,
  transportador_documento: null,
  veiculo_placa: null,
  veiculo_uf: null,
  peso_liquido_kg: null,
  peso_bruto_kg: null,
  volumes: null,
};

const ITENS: NfeItemNota[] = [
  {
    id: "i1",
    numero_item: 1,
    codigo: "CAP5070",
    descricao: "Cimento asfaltico de petroleo CAP 50/70",
    ncm: "27132000",
    cfop: "5102",
    unidade: "KG",
    quantidade: 30500,
    valor_unitario: 3,
    valor_total: 91500,
    valor_icms: null,
    valor_ipi: null,
    valor_pis: null,
    valor_cofins: null,
  },
];

function montar(arquivo: NfeArquivoDados | null, itens: NfeItemNota[] = [], anexos: NfeAnexo[] = []) {
  return render(<NfeDetalhe nf={NF} lotes={[]} anexos={anexos} arquivo={arquivo} itens={itens} />);
}

describe("NfeDetalhe — nota por arquivo", () => {
  it("nota digitada: mostra origem Digitada e nenhum bloco novo", () => {
    montar(VAZIO);
    expect(screen.getByTestId("nfe-field-origem")).toHaveTextContent("Digitada");
    expect(screen.queryByTestId("nfe-detalhe-itens")).toBeNull();
    expect(screen.queryByTestId("nfe-detalhe-impostos")).toBeNull();
    expect(screen.queryByTestId("nfe-detalhe-transporte")).toBeNull();
    expect(screen.queryByTestId("nfe-field-chave")).toBeNull();
  });

  it("sem os dados novos (tela antiga), não mostra origem nem blocos", () => {
    render(<NfeDetalhe nf={NF} lotes={[]} anexos={[]} />);
    expect(screen.queryByTestId("nfe-field-origem")).toBeNull();
    expect(screen.queryByTestId("nfe-detalhe-itens")).toBeNull();
  });

  it("nota de XML: origem XML, chave em grupos de 4, emitente e itens", () => {
    montar(
      {
        ...VAZIO,
        origem: "xml",
        chave_acesso: "35260112345678000190550010000001231000000010",
        serie: "1",
        emitente_nome: "Distribuidora Modelo Ltda",
        emitente_cnpj: "12345678000190",
        valor_total: 91500,
      },
      ITENS
    );
    expect(screen.getByTestId("nfe-field-origem")).toHaveTextContent("XML");
    expect(screen.getByTestId("nfe-field-chave")).toHaveTextContent("3526 0112 3456 7800 0190 5500 1000 0001 2310 0000 0010");
    expect(screen.getByTestId("nfe-field-serie")).toHaveTextContent("1");
    expect(screen.getByTestId("nfe-field-emitente")).toHaveTextContent("12.345.678/0001-90");
    const itens = screen.getByTestId("nfe-detalhe-itens");
    expect(within(itens).getByText("Cimento asfaltico de petroleo CAP 50/70")).toBeInTheDocument();
    expect(within(itens).getByText("KG")).toBeInTheDocument();
    expect(within(itens).getByText("30.500")).toBeInTheDocument();
  });

  it("nota de PDF: origem PDF", () => {
    montar({ ...VAZIO, origem: "pdf" });
    expect(screen.getByTestId("nfe-field-origem")).toHaveTextContent("PDF");
  });

  it("bloco Impostos aparece só com algum imposto e esconde o que não tem", () => {
    montar({ ...VAZIO, origem: "xml", valor_icms: 1200.5, valor_pis: 10 });
    const b = screen.getByTestId("nfe-detalhe-impostos");
    expect(within(b).getByText("ICMS")).toBeInTheDocument();
    expect(within(b).getByText("PIS")).toBeInTheDocument();
    expect(within(b).queryByText("IPI")).toBeNull();
    expect(within(b).queryByText("COFINS")).toBeNull();
  });

  it("bloco Transporte aparece só com dado de transporte", () => {
    montar({ ...VAZIO, origem: "xml", transportador_nome: "Transportes Exemplo", veiculo_placa: "ABC1D23", veiculo_uf: "SP", peso_liquido_kg: 30500 });
    const b = screen.getByTestId("nfe-detalhe-transporte");
    expect(within(b).getByText("Transportes Exemplo")).toBeInTheDocument();
    expect(within(b).getByText(/ABC1D23/)).toBeInTheDocument();
    expect(within(b).getByText(/30\.500/)).toBeInTheDocument();
  });

  it("arquivo original XML entra na lista de anexos para baixar", () => {
    const anexo: NfeAnexo = { id: "a1", storage_key: "k", nome_arquivo: "nota.xml", mime: "application/xml", tamanho_bytes: 2048, criado_em: "2026-11-05T10:00:00Z" };
    render(<NfeDetalhe nf={NF} lotes={[]} anexos={[anexo]} anexoUrls={new Map([["a1", "https://exemplo.test/nota.xml"]])} arquivo={{ ...VAZIO, origem: "xml" }} itens={[]} />);
    const item = screen.getByTestId("nfe-anexo-item");
    expect(item).toHaveAttribute("href", "https://exemplo.test/nota.xml");
    expect(item).toHaveTextContent("XML");
  });
});
