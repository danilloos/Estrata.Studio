import { describe, expect, it } from "vitest";
import { lerNfeDanfe } from "../danfe";
import { montarChave } from "./exemplo";

// Texto do DANFE como o leitor de PDF entrega: linha por "\n", células da mesma linha separadas por "\t".
// Empresa, CNPJ e chave são inventados (a chave tem dígito verificador válido).

const CHAVE = montarChave(); // série 1, número 1234, CNPJ 11222333000181
const CHAVE_IMPRESSA = CHAVE.replace(/(\d{4})(?=\d)/g, "$1 ");

const CANHOTO =
  "RECEBEMOS DE DISTRIBUIDORA EXEMPLO DE LIGANTES LTDA OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA ABAIXO";

const LINHA_ITEM = (o: { cod?: string; desc?: string; un?: string; qtd?: string; vun?: string; vtot?: string } = {}) =>
  [
    o.cod ?? "CAP5070",
    o.desc ?? "Cimento asfaltico de petroleo CAP 50/70",
    "27132000",
    "000",
    "5102",
    o.un ?? "T",
    o.qtd ?? "30,5000",
    o.vun ?? "3.000,0000",
    o.vtot ?? "91.500,00",
    "91.500,00",
    "0,00",
  ].join("\t");

const CABECALHO_ITENS =
  "CÓDIGO\tDESCRIÇÃO DOS PRODUTOS/SERVIÇOS\tNCM/SH\tCST\tCFOP\tUNIDADE\tQUANTIDADE\tVALOR UNITÁRIO\tVALOR TOTAL\tB.CÁLC.ICMS\tVALOR ICMS";

/** Cada campo com o rótulo numa linha e o valor na linha de baixo (como a maioria dos emissores desenha). */
function caixa(rotulo: string, valor: string): string {
  return `${rotulo}\n${valor}`;
}

function danfePorCaixa(o: { itens?: string[]; extra?: string; semTransporte?: boolean; semCnpjDestinatario?: boolean } = {}): string {
  return [
    CANHOTO,
    "DANFE",
    caixa("CHAVE DE ACESSO", CHAVE_IMPRESSA),
    caixa("NATUREZA DA OPERAÇÃO", "Venda de producao do estabelecimento"),
    "DESTINATÁRIO/REMETENTE",
    caixa("RAZÃO SOCIAL", "Concessionaria Exemplo"),
    ...(o.semCnpjDestinatario ? [] : [caixa("CNPJ/CPF", "11.444.777/0001-61")]),
    caixa("DATA DA EMISSÃO", "15/12/2026"),
    "CÁLCULO DO IMPOSTO",
    caixa("BASE DE CÁLCULO DO ICMS", "91.500,00"),
    caixa("VALOR DO ICMS", "0,00"),
    caixa("BASE DE CÁLCULO DO ICMS ST", "0,00"),
    caixa("VALOR DO ICMS ST", "12,34"),
    caixa("VALOR TOTAL DOS PRODUTOS", "91.500,00"),
    caixa("VALOR DO FRETE", "1.500,00"),
    caixa("VALOR DO SEGURO", "10,00"),
    caixa("DESCONTO", "5,00"),
    caixa("OUTRAS DESPESAS ACESSÓRIAS", "7,00"),
    caixa("VALOR DO IPI", "0,00"),
    caixa("VALOR TOTAL DA NOTA", "91.500,00"),
    "TRANSPORTADOR/VOLUMES TRANSPORTADOS",
    ...(o.semTransporte
      ? [caixa("FRETE POR CONTA DE", "9-Sem Ocorrência de Transporte")]
      : [
          caixa("RAZÃO SOCIAL", "Transportes Exemplo Ltda"),
          caixa("FRETE POR CONTA DE", "0-Remetente"),
          caixa("PLACA DO VEÍCULO", "ABC1D23"),
          caixa("UF", "SP"),
          caixa("CNPJ/CPF", "11.444.777/0001-61"),
          caixa("UF", "RJ"),
          caixa("QUANTIDADE DE VOLUMES", "1"),
          caixa("PESO BRUTO", "45.000,000"),
          caixa("PESO LÍQUIDO", "30.500,000"),
        ]),
    "DADOS DOS PRODUTOS/SERVIÇOS",
    CABECALHO_ITENS,
    ...(o.itens ?? [LINHA_ITEM()]),
    "DADOS ADICIONAIS",
    o.extra ?? "INFORMAÇÕES COMPLEMENTARES",
  ].join("\n");
}

describe("lerNfeDanfe: DANFE completo", () => {
  it("lê chave, partes da chave, rótulos, totais, transporte e item", () => {
    const n = lerNfeDanfe(danfePorCaixa());
    expect(n.cabecalho).toEqual({
      chave_acesso: CHAVE,
      numero: "1234",
      serie: "1",
      modelo: "55",
      data_nf: "2026-12-15",
      data_emissao: null,
      natureza_operacao: "Venda de producao do estabelecimento",
      quantidade_t: "30.5",
      autorizada: false,
      homologacao: false,
    });
    expect(n.emitente).toEqual({ emitente_cnpj: "11222333000181", emitente_nome: "DISTRIBUIDORA EXEMPLO DE LIGANTES LTDA" });
    expect(n.totais).toEqual({
      valor_produtos: "91500.00",
      valor_frete: "1500.00",
      valor_seguro: "10.00",
      valor_desconto: "5.00",
      valor_outros: "7.00",
      valor_icms: "0.00",
      valor_icms_st: "12.34",
      valor_ipi: "0.00",
      valor_pis: null,
      valor_cofins: null,
      valor_total: "91500.00",
    });
    expect(n.transporte).toEqual({
      frete_modalidade: "0 - Remetente (CIF)",
      transportador_nome: "Transportes Exemplo Ltda",
      transportador_documento: "11444777000161",
      veiculo_placa: "ABC1D23",
      veiculo_uf: "SP",
      peso_liquido_kg: "30500.000",
      peso_bruto_kg: "45000.000",
      volumes: "1",
    });
    expect(n.itens).toEqual([
      {
        numero_item: 1,
        codigo: "CAP5070",
        descricao: "Cimento asfaltico de petroleo CAP 50/70",
        ncm: "27132000",
        cfop: "5102",
        unidade: "T",
        quantidade: "30.5000",
        valor_unitario: "3000.0000",
        valor_total: "91500.00",
        valor_icms: null,
        valor_ipi: null,
        valor_pis: null,
        valor_cofins: null,
      },
    ]);
    expect(n.camposNaoLidos).toEqual([]);
  });

  it("lê CNPJ e razão social do quadro do destinatário", () => {
    const n = lerNfeDanfe(danfePorCaixa());
    expect(n.destinatario).toEqual({ destinatario_cnpj: "11444777000161", destinatario_nome: "Concessionaria Exemplo" });
  });

  it("o CNPJ do transportador não vira o do destinatário", () => {
    const n = lerNfeDanfe(danfePorCaixa({ semCnpjDestinatario: true }));
    expect(n.transporte.transportador_documento).toBe("11444777000161");
    expect(n.destinatario.destinatario_cnpj).toBeNull();
    expect(n.camposNaoLidos).toContain("destinatario_cnpj");
  });

  it("sem o quadro do destinatário os dois campos entram nos não lidos", () => {
    const texto = danfePorCaixa()
      .split("\n")
      .filter((l) => l !== "DESTINATÁRIO/REMETENTE")
      .join("\n");
    const n = lerNfeDanfe(texto);
    expect(n.destinatario).toEqual({ destinatario_cnpj: null, destinatario_nome: null });
    expect(n.camposNaoLidos).toEqual(expect.arrayContaining(["destinatario_cnpj", "destinatario_nome"]));
  });

  it("transporte sem ocorrência: só a modalidade, o resto fica vazio sem aviso", () => {
    const n = lerNfeDanfe(danfePorCaixa({ semTransporte: true }));
    expect(n.transporte.frete_modalidade).toBe("9 - Sem ocorrência de transporte");
    expect(n.transporte.transportador_nome).toBeNull();
    expect(n.camposNaoLidos).toEqual(expect.arrayContaining(["veiculo_placa", "veiculo_uf"]));
  });

  it("rótulo e valor em linhas separadas por linha de rótulos e linha de valores (colunas lado a lado)", () => {
    const texto = [
      `${CANHOTO}\nDANFE\nCHAVE DE ACESSO\n${CHAVE}\nNATUREZA DA OPERAÇÃO\nVenda\nDATA DA EMISSÃO\n15/12/2026`,
      "CÁLCULO DO IMPOSTO",
      "BASE DE CÁLCULO DO ICMS\tVALOR DO ICMS\tBASE DE CÁLCULO DO ICMS ST\tVALOR DO ICMS ST\tVALOR TOTAL DOS PRODUTOS",
      "91.500,00\t0,00\t0,00\t12,34\t91.500,00",
      "VALOR DO FRETE\tVALOR DO SEGURO\tDESCONTO\tOUTRAS DESPESAS ACESSÓRIAS\tVALOR DO IPI\tVALOR TOTAL DA NOTA",
      "1.500,00\t10,00\t5,00\t7,00\t0,00\t91.500,00",
      "DADOS DOS PRODUTOS/SERVIÇOS",
      CABECALHO_ITENS,
      LINHA_ITEM(),
    ].join("\n");
    const n = lerNfeDanfe(texto);
    expect(n.totais.valor_produtos).toBe("91500.00");
    expect(n.totais.valor_icms_st).toBe("12.34");
    expect(n.totais.valor_frete).toBe("1500.00");
    expect(n.totais.valor_ipi).toBe("0.00");
    expect(n.totais.valor_total).toBe("91500.00");
  });

  it("número de linha de valores diferente do de rótulos: não chuta, lista os campos", () => {
    const texto = [
      `DANFE\nCHAVE DE ACESSO\n${CHAVE}`,
      "CÁLCULO DO IMPOSTO",
      "VALOR DO FRETE\tVALOR DO SEGURO\tDESCONTO",
      "1.500,00\t10,00",
      "DADOS DOS PRODUTOS/SERVIÇOS",
    ].join("\n");
    const n = lerNfeDanfe(texto);
    expect(n.totais.valor_frete).toBeNull();
    expect(n.totais.valor_seguro).toBeNull();
    expect(n.camposNaoLidos).toEqual(expect.arrayContaining(["valor_frete", "valor_seguro", "valor_desconto"]));
  });
});

describe("lerNfeDanfe: chave de acesso", () => {
  it("escolhe a primeira sequência de 44 dígitos com dígito verificador válido", () => {
    const errada = CHAVE.slice(0, 43) + String((Number(CHAVE[43]) + 1) % 10);
    const n = lerNfeDanfe(`DANFE\n${errada}\n${CHAVE}\n`);
    expect(n.cabecalho.chave_acesso).toBe(CHAVE);
  });

  it("aceita a chave impressa em onze blocos de quatro dígitos e em 44 dígitos colados", () => {
    expect(lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE_IMPRESSA}`).cabecalho.chave_acesso).toBe(CHAVE);
    expect(lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE}`).cabecalho.chave_acesso).toBe(CHAVE);
  });

  it("chave só com dígito verificador errado não vale", () => {
    const errada = CHAVE.slice(0, 43) + String((Number(CHAVE[43]) + 1) % 10);
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${errada}`);
    expect(n.cabecalho.chave_acesso).toBe("");
    expect(n.camposNaoLidos).toContain("chave_acesso");
  });

  it("número de 44 dígitos no meio de outros números não é chave (pertence a outro campo)", () => {
    const n = lerNfeDanfe(`1${CHAVE}2`);
    expect(n.cabecalho.chave_acesso).toBe("");
  });

  it("modelo, série, número e CNPJ saem da chave", () => {
    const outra = montarChave({ cnpj: "11444777000161", serie: "12", nnf: "98765", mod: "55" });
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${outra}`);
    expect(n.cabecalho).toMatchObject({ numero: "98765", serie: "12", modelo: "55" });
    expect(n.emitente.emitente_cnpj).toBe("11444777000161");
  });
});

describe("lerNfeDanfe: números", () => {
  const comItem = (o: Parameters<typeof LINHA_ITEM>[0]) => lerNfeDanfe(danfePorCaixa({ itens: [LINHA_ITEM(o)] }));

  it("vírgula decimal brasileira, com e sem milhar", () => {
    const n = comItem({ qtd: "1.234,5000", vun: "10,0000", vtot: "12.345,00" });
    expect(n.itens[0].quantidade).toBe("1234.5000");
    expect(n.itens[0].valor_unitario).toBe("10.0000");
    expect(n.itens[0].valor_total).toBe("12345.00");
  });

  it("ponto decimal (sem vírgula) também é lido", () => {
    const n = comItem({ qtd: "30.5000", vun: "3000.0000", vtot: "91500.00" });
    expect(n.itens[0].quantidade).toBe("30.5000");
    expect(n.cabecalho.quantidade_t).toBe("30.5");
  });

  it("ponto sem vírgula com três casas é ambíguo (milhar ou decimal): não lê, avisa", () => {
    const n = comItem({ qtd: "1.500" });
    expect(n.itens[0].quantidade).toBeNull();
    expect(n.camposNaoLidos).toEqual(expect.arrayContaining(["itens[1].quantidade", "quantidade_t"]));
    expect(n.cabecalho.quantidade_t).toBeNull();
  });

  it("kg vira tonelada dividindo por mil; t fica como está", () => {
    const kg = comItem({ un: "KG", qtd: "30.500,000", vun: "3,0000", vtot: "91.500,00" });
    expect(kg.cabecalho.quantidade_t).toBe("30.5");
    const t = comItem({ un: "T", qtd: "30,5000" });
    expect(t.cabecalho.quantidade_t).toBe("30.5");
    const tn = comItem({ un: "TN", qtd: "0,5000", vun: "100,0000", vtot: "50,00" });
    expect(tn.cabecalho.quantidade_t).toBe("0.5");
  });

  it("unidade que não é kg nem t: quantidade_t fica em branco e é avisada", () => {
    const n = comItem({ un: "M3", qtd: "10,0000", vun: "9.150,0000", vtot: "91.500,00" });
    expect(n.itens[0].unidade).toBe("M3");
    expect(n.cabecalho.quantidade_t).toBeNull();
    expect(n.camposNaoLidos).toContain("quantidade_t");
  });

  it("valor total que não bate com quantidade x valor unitário não é lido", () => {
    const n = comItem({ qtd: "30,5000", vun: "3.000,0000", vtot: "9.150,00" });
    expect(n.itens[0].valor_total).toBeNull();
    expect(n.camposNaoLidos).toContain("itens[1].valor_total");
  });

  it("coluna de desconto entre o unitário e o total: a ordem fica ambígua, o total não é lido", () => {
    const linha = ["X1", "Produto", "27132000", "000", "5102", "T", "2,0000", "50,0000", "0,00", "100,00"].join("\t");
    const n = lerNfeDanfe(danfePorCaixa({ itens: [linha] }));
    expect(n.itens[0]).toMatchObject({ quantidade: "2.0000", valor_unitario: "50.0000" });
    expect(n.itens[0].valor_total).toBeNull();
  });

  it("vários itens: numeração sequencial e soma em toneladas", () => {
    const n = lerNfeDanfe(
      danfePorCaixa({
        itens: [LINHA_ITEM(), LINHA_ITEM({ cod: "CAP3045", un: "KG", qtd: "500,000", vun: "3,0000", vtot: "1.500,00" })],
      }),
    );
    expect(n.itens.map((i) => i.numero_item)).toEqual([1, 2]);
    expect(n.cabecalho.quantidade_t).toBe("31");
  });
});

describe("lerNfeDanfe: o que falta vai para camposNaoLidos", () => {
  it("texto vazio: nota vazia, tudo avisado, sem lançar", () => {
    const n = lerNfeDanfe("");
    expect(n.cabecalho.chave_acesso).toBe("");
    expect(n.itens).toEqual([]);
    expect(n.camposNaoLidos).toEqual(
      expect.arrayContaining([
        "chave_acesso",
        "numero",
        "serie",
        "data_nf",
        "natureza_operacao",
        "emitente_cnpj",
        "emitente_nome",
        "quantidade_t",
        "itens",
        "valor_total",
        "valor_produtos",
        "frete_modalidade",
        "transportador_nome",
        "peso_bruto_kg",
      ]),
    );
  });

  it("sem tabela de itens: itens vazio e aviso", () => {
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE}`);
    expect(n.itens).toEqual([]);
    expect(n.camposNaoLidos).toEqual(expect.arrayContaining(["itens", "quantidade_t"]));
  });

  it("data da emissão que não é data: não lê", () => {
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE}\nDATA DA EMISSÃO\n32/13/2026`);
    expect(n.cabecalho.data_nf).toBeNull();
    expect(n.camposNaoLidos).toContain("data_nf");
  });

  it("valor que não é número fica em branco e avisado", () => {
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE}\nVALOR TOTAL DA NOTA\nabc`);
    expect(n.totais.valor_total).toBeNull();
    expect(n.camposNaoLidos).toContain("valor_total");
  });

  it("nome do emitente sem a frase do canhoto: não chuta", () => {
    const n = lerNfeDanfe(`DISTRIBUIDORA EXEMPLO\nDANFE\nCHAVE DE ACESSO\n${CHAVE}`);
    expect(n.emitente.emitente_nome).toBeNull();
    expect(n.camposNaoLidos).toContain("emitente_nome");
  });

  it("trechos demais na mesma linha (60 mil, acima dos 20 mil pedidos): leitura em menos de 1 segundo (tempo linear)", () => {
    const hostil = `CHAVE DE ACESSO\n${CHAVE}\n${CABECALHO_ITENS}\n${"x\t".repeat(60_000)}`;
    const t0 = Date.now();
    lerNfeDanfe(hostil);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("frase SEM VALOR FISCAL marca homologação", () => {
    const n = lerNfeDanfe(`CHAVE DE ACESSO\n${CHAVE}\nNF-E EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL`);
    expect(n.cabecalho.homologacao).toBe(true);
  });
});
