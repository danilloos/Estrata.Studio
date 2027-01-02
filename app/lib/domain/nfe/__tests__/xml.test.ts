import { describe, expect, it } from "vitest";
import { lerNfeXml, somarToneladas, type NotaLida } from "../xml";
import { CNPJ_EMITENTE, CNPJ_TRANSPORTADORA, montarChave, nfeXml } from "./exemplo";

function ler(xml: string): NotaLida {
  const r = lerNfeXml(xml);
  if (!r.ok) throw new Error(`esperava ok, veio erro: ${r.erro}`);
  return r.nota;
}
function erro(xml: string): string {
  const r = lerNfeXml(xml);
  if (r.ok) throw new Error("esperava erro, veio ok");
  return r.erro;
}

describe("lerNfeXml: nota completa", () => {
  it("lê cabeçalho, emitente, totais, transporte e item de uma nota com protocolo", () => {
    const n = ler(nfeXml());
    expect(n.cabecalho).toEqual({
      chave_acesso: montarChave(),
      numero: "1234",
      serie: "1",
      modelo: "55",
      data_nf: "2026-12-15",
      data_emissao: "2026-12-15T10:30:00-03:00",
      natureza_operacao: "Venda de producao do estabelecimento",
      quantidade_t: "30.5",
      autorizada: true,
      homologacao: false,
    });
    expect(n.emitente).toEqual({ emitente_cnpj: CNPJ_EMITENTE, emitente_nome: "Distribuidora Exemplo de Ligantes Ltda" });
    expect(n.totais).toEqual({
      valor_produtos: "91500.00",
      valor_frete: "1500.00",
      valor_seguro: "10.00",
      valor_desconto: "5.00",
      valor_outros: "7.00",
      valor_icms: "0.00",
      valor_icms_st: "12.34",
      valor_ipi: "0.00",
      valor_pis: "594.75",
      valor_cofins: "2745.00",
      valor_total: "91500.00",
    });
    expect(n.transporte).toEqual({
      frete_modalidade: "0 - Remetente (CIF)",
      transportador_nome: "Transportes Exemplo Ltda",
      transportador_documento: CNPJ_TRANSPORTADORA,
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
        valor_unitario: "3000.0000000000",
        valor_total: "91500.00",
        valor_icms: "0.00",
        valor_ipi: null,
        valor_pis: "594.75",
        valor_cofins: "2745.00",
      },
    ]);
    expect(n.camposNaoLidos).toEqual([]);
  });

  it("aceita a nota solta, sem protocolo, e marca autorizada = false", () => {
    const n = ler(nfeXml({ cStat: false }));
    expect(n.cabecalho.chave_acesso).toBe(montarChave());
    expect(n.cabecalho.autorizada).toBe(false);
  });

  it("aceita autorização fora de prazo (150)", () => {
    expect(ler(nfeXml({ cStat: "150" })).cabecalho.autorizada).toBe(true);
  });

  it("sem transporte, deixa os campos em branco sem erro", () => {
    const n = ler(nfeXml({ transporte: false }));
    expect(n.transporte.frete_modalidade).toBe("9 - Sem ocorrência de transporte");
    expect(n.transporte.transportador_nome).toBeNull();
    expect(n.transporte.peso_liquido_kg).toBeNull();
    expect(n.transporte.volumes).toBeNull();
  });

  it("marca nota de ambiente de homologação", () => {
    expect(ler(nfeXml({ tpAmb: "2" })).cabecalho.homologacao).toBe(true);
  });

  it("lê CNPJ e razão social do destinatário", () => {
    const n = ler(nfeXml());
    expect(n.destinatario).toEqual({ destinatario_cnpj: "11444777000161", destinatario_nome: "Concessionaria Exemplo" });
  });

  it("destinatário com CPF fica nulo e entra nos campos não lidos", () => {
    const n = ler(nfeXml({ destinatario: "cpf" }));
    expect(n.destinatario.destinatario_cnpj).toBeNull();
    expect(n.destinatario.destinatario_nome).toBe("Concessionaria Exemplo");
    expect(n.camposNaoLidos).toContain("destinatario_cnpj");
  });

  it("nota sem grupo do destinatário não acusa campo não lido", () => {
    const n = ler(nfeXml({ destinatario: "ausente" }));
    expect(n.destinatario).toEqual({ destinatario_cnpj: null, destinatario_nome: null });
    expect(n.camposNaoLidos).not.toContain("destinatario_cnpj");
  });

  it("emitente com CPF: deixa o CNPJ em branco e avisa", () => {
    const n = ler(nfeXml({ emitenteSemCnpj: true }));
    expect(n.emitente.emitente_cnpj).toBeNull();
    expect(n.camposNaoLidos).toContain("emitente_cnpj");
  });
});

describe("lerNfeXml: recusas que dizem o que o arquivo é", () => {
  it("recusa nota cancelada (101, 151)", () => {
    expect(erro(nfeXml({ cStat: "101" }))).toMatch(/cancelada/i);
    expect(erro(nfeXml({ cStat: "151" }))).toMatch(/cancelada/i);
  });

  it("recusa nota denegada (110, 301, 302)", () => {
    for (const c of ["110", "301", "302"]) expect(erro(nfeXml({ cStat: c }))).toMatch(/denegada/i);
  });

  it("recusa situação de protocolo desconhecida", () => {
    expect(erro(nfeXml({ cStat: "999" }))).toMatch(/situação/i);
  });

  it("recusa NFC-e (modelo 65)", () => {
    const c = montarChave({ mod: "65" });
    expect(erro(nfeXml({ chave: c, mod: "65" }))).toMatch(/NFC-e/);
  });

  it("recusa evento de NF-e e diz se é cancelamento", () => {
    const ev = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00"><evento><infEvento><tpEvento>110111</tpEvento></infEvento></evento></procEventoNFe>`;
    expect(erro(ev)).toMatch(/evento/i);
    expect(erro(ev)).toMatch(/cancelamento/i);
    const cce = ev.replace("110111", "110110");
    expect(erro(cce)).toMatch(/evento/i);
    expect(erro(cce)).not.toMatch(/cancelamento/i);
  });

  it("recusa CT-e e NFS-e", () => {
    expect(erro(`<cteProc versao="4.00"><CTe><infCte/></CTe></cteProc>`)).toMatch(/CT-e/);
    expect(erro(`<CompNfse><Nfse><InfNfse/></Nfse></CompNfse>`)).toMatch(/NFS-e/);
  });

  it("recusa XML que não é nota fiscal, dizendo o elemento", () => {
    expect(erro(`<LandXML><Units/></LandXML>`)).toMatch(/LandXML/);
  });

  it("recusa chave com dígito verificador errado", () => {
    const c = montarChave();
    const errada = c.slice(0, 43) + String((Number(c[43]) + 1) % 10);
    expect(erro(nfeXml({ chave: errada }))).toMatch(/dígito verificador/i);
  });

  it("recusa chave que não confere com o número da nota", () => {
    expect(erro(nfeXml({ chave: montarChave({ nnf: "999" }) }))).toMatch(/não confere/i);
  });

  it("recusa nota sem item", () => {
    expect(erro(nfeXml({ itens: [] }))).toMatch(/item/i);
  });
});

describe("lerNfeXml: arquivo hostil ou quebrado (nunca trava)", () => {
  it("recusa DOCTYPE e entidade", () => {
    const x = nfeXml().replace("?>", `?><!DOCTYPE NFe [<!ENTITY x "aaaa">]>`);
    expect(erro(x)).toMatch(/DOCTYPE/);
  });

  it("recusa arquivo acima de 1 MB", () => {
    const x = nfeXml().replace("</infNFe>", `<infAdic><infCpl>${"a".repeat(1_100_000)}</infCpl></infAdic></infNFe>`);
    expect(erro(x)).toMatch(/1 MB/);
  });

  it("recusa profundidade absurda", () => {
    const fundo = "<a>".repeat(200) + "</a>".repeat(200);
    expect(erro(fundo)).toMatch(/profundidade/i);
  });

  it("recusa item repetido no mesmo XML, com frase própria", () => {
    const xml = nfeXml({ itens: [{}, {}] }).replace('<det nItem="2">', '<det nItem="1">');
    expect(erro(xml)).toBe("O XML traz dois itens com o mesmo número. Confira o arquivo.");
  });

  it("recusa codificação diferente de UTF-8, dizendo qual", () => {
    expect(erro(nfeXml({ encoding: "ISO-8859-1" }))).toMatch(/ISO-8859-1.*UTF-8/);
    expect(erro(nfeXml({ encoding: "ISO-8859-1" }))).toMatch(/Envie o arquivo original baixado do emissor ou do portal\.$/);
    expect(ler(nfeXml({ encoding: "utf-8" })).cabecalho.numero).toBe("1234");
  });

  it("recusa XML quebrado e texto que não é XML", () => {
    expect(erro(nfeXml().slice(0, 400))).toMatch(/malformado/i);
    expect(erro("isto não é xml")).toMatch(/malformado|XML/i);
    expect(erro("")).toMatch(/vazio|malformado/i);
  });

  it("não trava com 1 MB de aspas abertas", () => {
    const t0 = Date.now();
    expect(erro(`<a "`.repeat(250_000))).toMatch(/malformado/i);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("recusa chave com letras (CNPJ alfanumérico) com frase clara", () => {
    const c = montarChave();
    const comLetra = c.slice(0, 12) + "A" + c.slice(13);
    expect(erro(nfeXml({ chave: comLetra }))).toMatch(/alfanum/i);
  });
});

describe("lerNfeXml: vírgula, ponto, kg e t", () => {
  it("lê vírgula decimal e ponto decimal e devolve sempre ponto", () => {
    const a = ler(nfeXml({ itens: [{ qCom: "30,5000", vUnCom: "3000,00", vProd: "91500,00" }], vNF: "91.500,00" }));
    expect(a.itens[0].quantidade).toBe("30.5000");
    expect(a.itens[0].valor_unitario).toBe("3000.00");
    expect(a.itens[0].valor_total).toBe("91500.00");
    expect(a.totais.valor_total).toBe("91500.00");
    expect(a.cabecalho.quantidade_t).toBe("30.5");
    const b = ler(nfeXml({ itens: [{ qCom: "30.5" }] }));
    expect(b.cabecalho.quantidade_t).toBe("30.5");
  });

  it("item em kg vira toneladas (30500 kg = 30.5 t), com vírgula ou ponto", () => {
    expect(ler(nfeXml({ itens: [{ uCom: "KG", qCom: "30500.0000" }] })).cabecalho.quantidade_t).toBe("30.5");
    expect(ler(nfeXml({ itens: [{ uCom: "KG", qCom: "30500,0000" }] })).cabecalho.quantidade_t).toBe("30.5");
    expect(ler(nfeXml({ itens: [{ uCom: "kg", qCom: "1234.5" }] })).cabecalho.quantidade_t).toBe("1.2345");
  });

  it("soma itens em kg e em t juntos, sem perder casas", () => {
    const n = ler(nfeXml({ itens: [{ uCom: "KG", qCom: "1500" }, { uCom: "TN", qCom: "2" }, { uCom: "TON", qCom: "0.0005" }] }));
    expect(n.cabecalho.quantidade_t).toBe("3.5005");
    expect(n.itens).toHaveLength(3);
    expect(n.itens[1].numero_item).toBe(2);
  });

  it("outra unidade: deixa a soma em branco e avisa, sem chutar", () => {
    const n = ler(nfeXml({ itens: [{ uCom: "M3", qCom: "12.0000" }] }));
    expect(n.cabecalho.quantidade_t).toBeNull();
    expect(n.camposNaoLidos).toContain("quantidade_t");
  });

  it("número ilegível vira em branco e entra nos campos não lidos", () => {
    const n = ler(nfeXml({ itens: [{ qCom: "abc" }] }));
    expect(n.itens[0].quantidade).toBeNull();
    expect(n.camposNaoLidos).toContain("itens[1].quantidade");
    expect(n.cabecalho.quantidade_t).toBeNull();
    expect(n.camposNaoLidos).toContain("quantidade_t");
  });
});

describe("somarToneladas", () => {
  it("soma kg e t em decimal exato", () => {
    expect(somarToneladas([{ unidade: "KG", quantidade: "0.1" }, { unidade: "KG", quantidade: "0.2" }])).toBe("0.0003");
    expect(somarToneladas([{ unidade: "T", quantidade: "10" }, { unidade: "KG", quantidade: "500" }])).toBe("10.5");
    expect(somarToneladas([{ unidade: "T", quantidade: "1.10" }, { unidade: "T", quantidade: "2.20" }])).toBe("3.3");
  });

  it("devolve null com lista vazia, unidade estranha ou quantidade ausente", () => {
    expect(somarToneladas([])).toBeNull();
    expect(somarToneladas([{ unidade: "UN", quantidade: "1" }])).toBeNull();
    expect(somarToneladas([{ unidade: "T", quantidade: null }])).toBeNull();
    expect(somarToneladas([{ unidade: null, quantidade: "1" }])).toBeNull();
    expect(somarToneladas([{ unidade: "T", quantidade: "1" }, { unidade: "M3", quantidade: "1" }])).toBeNull();
  });

  it("aceita vírgula na entrada e devolve ponto", () => {
    expect(somarToneladas([{ unidade: "T", quantidade: "1,25" }])).toBe("1.25");
  });
});
