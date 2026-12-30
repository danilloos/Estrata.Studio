/**
 * Gera a planilha-modelo de sondagens (T-193 Task 9) a partir de COLUNAS — a mesma
 * constante que o parser usa (lib/domain/sondagem/planilha_colunas.ts).
 *
 * ONE-SHOT: rodar à mão (`node scripts/gerar-modelo-sondagens.mjs`, Node >= 22.18 por
 * causa do import de .ts) e COMMITAR public/modelos/modelo-sondagens.xlsx. O CI não
 * roda este script; o teste lib/sondagem/__tests__/modelo_sondagens.test.ts barra
 * divergência entre o arquivo commitado e COLUNAS.
 */
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ExcelJS from "exceljs";
import { COLUNAS, ABAS_PLANILHA, cabecalhoDaColuna } from "../lib/domain/sondagem/planilha_colunas.ts";
import { DEFEITOS_SUPERFICIE, ESTADOS_CAMADA } from "../lib/domain/sondagem/janela_pavimento.ts";
import { UNIDADES_PADRAO } from "../lib/domain/sondagem/unidades.ts";
import { NOME_PRODUTO } from "../lib/brand.ts";

const SAIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/modelos/modelo-sondagens.xlsx");
const LINHAS_COM_LISTA = 1000;

const INSTRUCOES = [
  ["Como preencher a planilha-modelo de sondagens", "t"],
  ["", ""],
  ["Estrutura", "h"],
  ["• LOCA: uma linha por furo (localização, execução, equipamento). É a aba mestra: todo furo das outras abas precisa existir aqui.", ""],
  ["• GEOL: camadas do furo. ISPT: golpes do SPT. WSTG: nível d'água. CORE: manobras de sondagem rotativa. DPRB: leituras do penetrômetro dinâmico (DCP). LAB: ensaios de laboratório por amostra.", ""],
  ["• LAB: uma linha por amostra; a coluna Amostra (SAMP_ID) precisa ser igual à coluna Amostra de uma camada do mesmo furo na GEOL. Cada linha vira ensaios ligados à camada (granulometria, limites, compactação/ISC, densidade in situ/GC), lançados na obra ativa e visíveis em toda a concessão. Densidades em g/cm³.", ""],
  ["• DPRB: uma linha por série de golpes, com a penetração acumulada lida na régua (mm). Só em furos DCP.", ""],
  ["• Nas abas GEOL, ISPT, WSTG e CORE a coluna \"Furo\" repete o código do furo da aba LOCA, exatamente igual.", ""],
  ["• O sistema lê as colunas pelo código entre parênteses no cabeçalho (ex.: LOCA_ID). Pode renomear o texto, não apague nem troque o código.", ""],
  ["• Não renomeie as abas nem apague colunas obrigatórias. Colunas que você não usa podem ficar vazias.", ""],
  ["• Tamanho do lote: para arquivos grandes, importe em lotes de até 200 furos (a gravação é furo a furo e arquivos enormes podem estourar o tempo). Limite absoluto: 10 MB e 2.000 furos.", ""],
  ["• Cada furo precisa ter um código único; código nas abas GEOL/ISPT/WSTG/CORE que não exista na LOCA é recusado. Um código quase igual ao da LOCA (SP-1 em vez de SP-01) exclui o furo da LOCA para não truncar os dados já salvos.", ""],
  ["", ""],
  ["Formatos aceitos", "h"],
  ["• Km: 56+300 ou 56,3 (vírgula decimal). Informe também a rodovia no formato BR-116/BA.", ""],
  ["• Números com vírgula decimal (10,45). Coordenada UTM: 485284,0024 — sem a vírgula o valor sai da faixa plausível e a linha é recusada.", ""],
  ["• Coordenada UTM exige zona (fuso, de 18 a 25) e datum (SIRGAS 2000, SAD69 ou WGS84). Alternativa: latitude e longitude em graus decimais.", ""],
  ["• Posição: informe km + rodovia, ou UTM (com fuso e datum), ou latitude/longitude. Com UTM, km e rodovia são opcionais.", ""],
  ["• Datas: dd/mm/aaaa. Hora: HH:MM. Campos Sim/Não: Sim ou Não.", ""],
  ["• Tipo do furo: SP (SPT), TR (trado), PI (poço de inspeção), PP (sondagem de pavimento), RT (rotativa), MI (mista) ou DCP (penetrômetro dinâmico).", ""],
  ["• Cota da boca: informe também a origem (levantamento RN, arbitrária ou cota do boletim, quando a RN não é declarada). Sem cota, o sistema estima pela malha/MDT depois.", ""],
  ["• Origem do dado: concessão (padrão), acervo DNIT ou acervo de terceiro, com o lote/projeto/contrato. Furo de acervo precisa de data: a de execução ou, sem ela, a Data do documento (referência), que não substitui a data de execução.", ""],
  ["• Acervo de projeto: Estaca de projeto e Referencial do estaqueamento (lote, eixo, via lateral) guardam a posição original do boletim. Km estimado por correlação = Sim marca o km como não medido. Fuso/datum inferido = Sim marca coordenada UTM cujo fuso e datum não estão no documento.", ""],
  ["• SPT: penetração de 0 a 15 cm (vazio = 15 cm); golpes inteiros, sem negativos. SPT só em furos SP e MI; manobras só em RT e MI; nível d'água não vale para sondagem de pavimento.", ""],
  ["", ""],
  ["Janela de pavimento (furo PP)", "h"],
  ["• Na LOCA, preencha Via, Tipo de pista, Faixa de tráfego, Sentido, Comprimento e Largura da janela (centímetros inteiros) e Defeitos da superfície. Estas colunas só valem para furo PP.", ""],
  ["• Vários valores na mesma célula: separe por ponto e vírgula. Exemplo de defeitos: J; P", ""],
  ["• Defeitos da superfície: escreva a sigla ou o nome, ou \"Sem defeito\" sozinho quando não houver nenhum. Siglas:", ""],
  [`  ${DEFEITOS_SUPERFICIE.map((d) => `${d.codigo} = ${d.nome}`).join("; ")}.`, ""],
  ["• Na GEOL, Material da lista, Estado da camada e as colunas ligadas a eles valem para furo PP e PI. Com o material \"Outro\", escreva o nome em Material do pavimento e escolha o Tipo do material Outro.", ""],
  [`• Estado da camada: ${ESTADOS_CAMADA.map((e) => e.rotulo).join("; ")}; Outro. As opções aceitas mudam com a função e o material da camada. Com \"Outro\", preencha a Descrição do estado Outro.`, ""],
  [`• Estado visto a olho, a confirmar: repita aqui o estado avaliado só a olho. Aceita: ${ESTADOS_CAMADA.filter((e) => e.visual).map((e) => e.rotulo).join("; ")}.`, ""],
  ["• A janela pode entrar incompleta. O que faltar aparece na ficha, na hora de conferir. As fotos são anexadas na ficha.", ""],
  ["", ""],
  ["Unidades geotécnicas (coluna Unidade da aba GEOL)", "h"],
  ["Informe o CÓDIGO da unidade da concessão. Código fora do catálogo gera aviso e a camada entra como \"não classificada\" (não bloqueia).", ""],
  ...UNIDADES_PADRAO.map((u) => [`• ${u.codigo} — ${u.nome}`, ""]),
  ["(a concessão pode ter acrescentado ou renomeado unidades: vale o catálogo da concessão.)", ""],
  ["", ""],
  ["O que acontece ao importar", "h"],
  ["1. O sistema analisa o arquivo e mostra um relatório linha a linha. Nada é gravado nessa etapa.", ""],
  ["2. Erro em qualquer linha de um furo (LOCA ou filhas) exclui o furo INTEIRO — nunca se grava furo pela metade. Aviso não bloqueia.", ""],
  ["3. Furo com código novo é criado; furo com código já existente na concessão é ATUALIZADO (os dados da LOCA são substituídos).", ""],
  ["4. Das abas GEOL, ISPT, WSTG, CORE e DPRB, só as que trazem linhas para o furo substituem a lista existente dele; as que não trazem ficam como estão. A LAB só acrescenta: ensaio do mesmo tipo já lançado na camada é mantido.", ""],
  ["5. Planilha antiga, sem as colunas da janela e do material e estado da camada: o que já está gravado nelas fica como está. Se uma camada com esses dados mudar de intervalo ou sair da lista, o sistema recusa a troca das camadas do furo e avisa. Com a coluna na planilha, a célula vazia apaga o valor gravado. Mantenha juntas as colunas de material e as de estado.", ""],
  ["6. Furo conferido que for atualizado volta a rascunho.", ""],
  ["7. Limites por arquivo: 10 MB, 2000 furos e 50000 linhas de camadas e ensaios.", ""],
  ["", ""],
  ["Linhas de exemplo", "h"],
  ["Cada aba traz um furo de exemplo por tipo, com código iniciado por EXEMPLO-. Apague essas linhas (ou troque o código) antes de importar: o sistema as recusa de propósito.", ""],
];

const loca = (p) => p;
const EXEMPLOS = {
  LOCA: [
    loca({ codigo: "EXEMPLO-SP-01", tipo: "SP", executora: "Geotécnica Exemplo Ltda", responsavel_tecnico: "Eng. Fulano de Tal", crea: "CREA-BA 000000", art: "ART 0000000", data_inicio: "03/02/2026", data_fim: "04/02/2026", prof_programada_m: "12", prof_final_m: "10,45", criterio_paralisacao: "Limite de N-SPT (NBR 6484)", martelo_kg: "65", queda_cm: "75", sistema: "manual", rodovia: "BR-116/BA", km: "56+300", lado: "LD", afastamento_m: "8", cota_boca_m: "812,3", cota_origem: "levantamento RN", observacao: "Exemplo: apague esta linha." }),
    loca({ codigo: "EXEMPLO-TR-01", tipo: "TR", prof_final_m: "3", diametro_trado_pol: "4", rodovia: "BR-116/BA", km: "57,1", lado: "LE", afastamento_m: "5" }),
    loca({ codigo: "EXEMPLO-PI-01", tipo: "PI", prof_final_m: "1,5", utm_e: "485284,0024", utm_n: "8291327,5", utm_fuso: "23", datum: "SIRGAS 2000", rodovia: "BR-116/BA", km: "58+000" }),
    loca({ codigo: "EXEMPLO-PP-01", tipo: "PP", prof_final_m: "0,8", rodovia: "BR-116/BA", km: "59+200", lado: "LD", pav_pista: "Pista principal", pav_tipo_pista: "Pista simples", pav_faixa: "Faixa 1", pav_sentido: "Crescente", janela_comprimento_cm: "60", janela_largura_cm: "50", janela_defeitos: "J; P" }),
    loca({ codigo: "EXEMPLO-RT-01", tipo: "RT", prof_final_m: "15", lat: "-12,9714", lng: "-38,5014", rodovia: "BR-324/BA", km: "10+500" }),
    loca({ codigo: "EXEMPLO-MI-01", tipo: "MI", prof_final_m: "12", rodovia: "BR-116/BA", km: "60+000", lado: "LD", afastamento_m: "10" }),
    loca({ codigo: "EXEMPLO-DCP-01", tipo: "DCP", prof_final_m: "0,8", rodovia: "BR-116/BA", km: "291,193", km_estimado: "Sim", estaca: "824+00", estaqueamento: "Projeto DNIT Lote 04 — eixo", km_snv: "291,193", lado: "LD", origem_dado: "acervo DNIT", origem_ref: "DNIT BR-116/BA Lote 04", data_documento: "01/12/2017", documento_numero: "Vol. 3B Estudos Geotécnicos" }),
  ],
  GEOL: [
    { furo: "EXEMPLO-SP-01", prof_de_m: "0", prof_ate_m: "1,5", descricao: "Aterro de argila arenosa marrom", unidade: "aterro", cor: "Marrom", consistencia_compacidade: "média", origem: "aterro" },
    { furo: "EXEMPLO-SP-01", prof_de_m: "1,5", prof_ate_m: "10,45", descricao: "Silte arenoso variegado", unidade: "residual_maduro", cor: "Variegada", consistencia_compacidade: "medianamente compacta", origem: "residual" },
    { furo: "EXEMPLO-TR-01", prof_de_m: "0", prof_ate_m: "3", descricao: "Argila siltosa vermelha", unidade: "coluvio", cor: "Vermelha", consistencia_compacidade: "rija", origem: "transportado", umidade_pct: "18,2" },
    { furo: "EXEMPLO-PI-01", prof_de_m: "0", prof_ate_m: "0,12", descricao: "Concreto asfáltico", origem: "pavimento", funcao_pavimento: "revestimento", material_pavimento: "CA", unidade: "revestimento" },
    { furo: "EXEMPLO-PI-01", prof_de_m: "0,12", prof_ate_m: "1,5", descricao: "Brita graduada simples", origem: "pavimento", funcao_pavimento: "base", material_pavimento: "BGS", unidade: "base" },
    { furo: "EXEMPLO-PP-01", prof_de_m: "0", prof_ate_m: "0,1", descricao: "Tratamento superficial", origem: "pavimento", funcao_pavimento: "revestimento", material_pavimento: "TSD", material_pavimento_cod: "Tratamento superficial", estados_pavimento: "Trincada em toda a espessura" },
    { furo: "EXEMPLO-PP-01", prof_de_m: "0,1", prof_ate_m: "0,8", descricao: "Solo-brita", origem: "pavimento", funcao_pavimento: "base", material_pavimento: "solo-brita", material_pavimento_cod: "Outro", tipo_camada_outro: "Granular", estados_pavimento: "Úmida ou saturada; Contaminada por finos", estados_visuais: "Contaminada por finos" },
    { furo: "EXEMPLO-RT-01", prof_de_m: "0", prof_ate_m: "6", descricao: "Solo residual de gnaisse", unidade: "saprolito", origem: "saprolito" },
    { furo: "EXEMPLO-RT-01", prof_de_m: "6", prof_ate_m: "15", descricao: "Gnaisse pouco alterado", unidade: "rocha_alterada", origem: "rocha alterada" },
    { furo: "EXEMPLO-MI-01", prof_de_m: "0", prof_ate_m: "5", descricao: "Areia argilosa", unidade: "aluviao", origem: "transportado" },
    { furo: "EXEMPLO-MI-01", prof_de_m: "5", prof_ate_m: "12", descricao: "Rocha alterada", unidade: "rocha_alterada", origem: "rocha alterada" },
    { furo: "EXEMPLO-DCP-01", prof_de_m: "0", prof_ate_m: "0,8", descricao: "Subleito argilo-arenoso", origem: "pavimento", funcao_pavimento: "subleito", amostra_codigo: "EXEMPLO-DCP-01-SL" },
  ],
  ISPT: [
    { furo: "EXEMPLO-SP-01", prof_m: "1", golpes_1: "2", golpes_2: "3", golpes_3: "4", metodo_avanco: "TC" },
    { furo: "EXEMPLO-SP-01", prof_m: "2", golpes_1: "3", golpes_2: "4", golpes_3: "6", metodo_avanco: "TC" },
    { furo: "EXEMPLO-SP-01", prof_m: "10", golpes_1: "20", golpes_2: "30", golpes_3: "40", pen_1_cm: "15", pen_2_cm: "15", pen_3_cm: "9", metodo_avanco: "lavagem" },
    { furo: "EXEMPLO-MI-01", prof_m: "1", golpes_1: "5", golpes_2: "6", golpes_3: "8" },
  ],
  WSTG: [
    { furo: "EXEMPLO-SP-01", tipo: "inicial", data: "04/02/2026", hora: "08:30", prof_na_m: "2,1", prof_furo_m: "10,45" },
    { furo: "EXEMPLO-SP-01", tipo: "24h", data: "05/02/2026", hora: "08:30", prof_na_m: "1,9", prof_furo_m: "10,45" },
    { furo: "EXEMPLO-TR-01", tipo: "inicial", nao_encontrado: "Sim" },
    { furo: "EXEMPLO-RT-01", tipo: "inicial", prof_na_m: "4,2" },
    { furo: "EXEMPLO-MI-01", tipo: "inicial", nao_encontrado: "Sim" },
  ],
  CORE: [
    { furo: "EXEMPLO-RT-01", prof_de_m: "6", prof_ate_m: "9", diametro: "NX", recuperacao_pct: "85", rqd_pct: "40", grau_alteracao: "A2", grau_fraturamento: "F3" },
    { furo: "EXEMPLO-RT-01", prof_de_m: "9", prof_ate_m: "15", diametro: "NX", recuperacao_pct: "95", rqd_pct: "75", grau_alteracao: "A1", grau_fraturamento: "F2" },
    { furo: "EXEMPLO-MI-01", prof_de_m: "5", prof_ate_m: "12", diametro: "HX", recuperacao_pct: "90", rqd_pct: "60" },
  ],
  DPRB: [
    { furo: "EXEMPLO-DCP-01", prof_mm: "0", golpes: "1" },
    { furo: "EXEMPLO-DCP-01", prof_mm: "45", golpes: "5" },
    { furo: "EXEMPLO-DCP-01", prof_mm: "110", golpes: "5" },
  ],
  LAB: [
    { furo: "EXEMPLO-DCP-01", amostra_codigo: "EXEMPLO-DCP-01-SL", p_n10: "92", p_n40: "71", p_n200: "38,5", ll_pct: "31", ip_pct: "12", hrb: "A-6", energia: "normal", dens_max_g_cm3: "1,862", umid_otima_pct: "14,2", isc_pct: "9", expansao_pct: "0,6", dens_in_situ_g_cm3: "1,790", umid_in_situ_pct: "15,1", gc_pct: "96,1" },
  ],
};

const wb = new ExcelJS.Workbook();
wb.creator = NOME_PRODUTO;

for (const aba of ABAS_PLANILHA) {
  const colunas = COLUNAS[aba];
  const ws = wb.addWorksheet(aba, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(colunas.map(cabecalhoDaColuna));
  // Exemplos logo abaixo do cabeçalho: addRow depois das validações (que tocam até a
  // linha 1000) jogaria os exemplos para a linha 1001.
  for (const ex of EXEMPLOS[aba]) ws.addRow(colunas.map((c) => ex[c.chave] ?? null));
  const cab = ws.getRow(1);
  cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cab.alignment = { vertical: "middle", wrapText: true };
  cab.height = 34;
  colunas.forEach((c, i) => {
    const celula = cab.getCell(i + 1);
    celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.obrigatoria ? "FF045820" : "FF3F5C5C" } };
    ws.getColumn(i + 1).width = Math.min(34, Math.max(14, cabecalhoDaColuna(c).length * 0.8));
    if (c.lista) {
      for (let r = 2; r <= LINHAS_COM_LISTA; r++) {
        ws.getCell(r, i + 1).dataValidation = {
          type: "list",
          allowBlank: true,
          showErrorMessage: false,
          formulae: [`"${c.lista.join(",")}"`],
        };
      }
    }
  });
}

const ins = wb.addWorksheet("Instruções");
INSTRUCOES.forEach(([texto, estilo]) => {
  const r = ins.addRow([texto]);
  if (estilo === "t") r.font = { bold: true, size: 14 };
  if (estilo === "h") r.font = { bold: true };
});
ins.getColumn(1).width = 150;
ins.getColumn(1).alignment = { wrapText: true, vertical: "top" };

await mkdir(path.dirname(SAIDA), { recursive: true });
await wb.xlsx.writeFile(SAIDA);
console.log(`Modelo gravado em ${SAIDA}`);
