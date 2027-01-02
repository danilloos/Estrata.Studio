import { PARAMETROS, PISTAS, SENTIDOS, type Parametro } from "./schema";

/**
 * Colunas da planilha-modelo de monitoração do pavimento. Fonte única do modelo `.xlsx`, do manual em PDF e dos testes.
 * Só importa `./schema`, para os scripts de geração rodarem sem o resto do app.
 * O leitor (`planilhas.ts`) acha cada coluna pelo código entre parênteses ou pelo nome do campo sozinho: o rótulo pode mudar, o código não.
 */

export interface ColunaMonitoracao {
  campo: string;
  rotulo: string;
  obrigatoria: boolean;
  formato: "texto" | "numero" | "data" | "lista";
  unidade?: string;
  lista?: readonly string[];
  exemplo: string;
  explicacao: string;
  /** Coluna de detalhe (trilhas, deflexão, temperaturas): o leitor a guarda em `detalhe`, não em coluna própria. */
  detalhe?: true;
}

export const ABA_LEITURAS = "Leituras";
export const ABA_EXEMPLO = "Exemplo";
export const ABA_INSTRUCOES = "Instruções";

/** Versão e data do manual em PDF. Muda a versão quando mudar coluna, regra ou frase de erro. */
export const VERSAO_MANUAL = "1.0";
export const DATA_MANUAL = "01/01/2027";

export const COLUNAS_MONITORACAO: readonly ColunaMonitoracao[] = [
  { campo: "rodovia", rotulo: "Rodovia", obrigatoria: true, formato: "texto", exemplo: "BR-999", explicacao: "Código da rodovia, sem a UF. Todas as linhas do arquivo seguem o mesmo padrão." },
  { campo: "uf", rotulo: "UF", obrigatoria: true, formato: "texto", exemplo: "BA", explicacao: "Sigla do estado, com duas letras." },
  { campo: "pista", rotulo: "Pista", obrigatoria: false, formato: "lista", lista: PISTAS, exemplo: "principal", explicacao: "Principal ou marginal. Se ficar vazia, vale principal." },
  { campo: "sentido", rotulo: "Sentido", obrigatoria: true, formato: "lista", lista: SENTIDOS, exemplo: "crescente", explicacao: "Crescente ou decrescente, conforme a quilometragem cresce ou diminui." },
  { campo: "faixa", rotulo: "Faixa", obrigatoria: true, formato: "texto", exemplo: "1", explicacao: "Identificação da faixa medida, como 1, 2 ou 3." },
  { campo: "km_ini", rotulo: "Km inicial", obrigatoria: true, formato: "numero", unidade: "km", exemplo: "24,8", explicacao: "Onde o segmento começa. Escreva 24,8 ou 24+800." },
  { campo: "km_fim", rotulo: "Km final", obrigatoria: true, formato: "numero", unidade: "km", exemplo: "25", explicacao: "Onde o segmento termina. Na deflexão, repita o km inicial." },
  { campo: "lat", rotulo: "Latitude", obrigatoria: false, formato: "numero", unidade: "graus", exemplo: "-12,345678", explicacao: "Latitude do segmento, em graus decimais. Preencha junto com a longitude." },
  { campo: "lon", rotulo: "Longitude", obrigatoria: false, formato: "numero", unidade: "graus", exemplo: "-41,5", explicacao: "Longitude do segmento, em graus decimais. Preencha junto com a latitude." },
  { campo: "parametro", rotulo: "Parâmetro", obrigatoria: true, formato: "lista", lista: PARAMETROS, exemplo: "IRI", explicacao: "O que foi medido. Escolha um da lista." },
  { campo: "valor", rotulo: "Valor", obrigatoria: false, formato: "numero", exemplo: "2,35", explicacao: "O resultado da medição, na unidade do parâmetro. Sem medição, deixe vazio." },
  { campo: "medido_em", rotulo: "Data da medição", obrigatoria: true, formato: "data", exemplo: "10/03/2026", explicacao: "Dia em que o segmento foi medido. Use uma data do Excel, ou escreva dia/mês/ano com dois algarismos para o dia e o mês e quatro para o ano, como 10/03/2026. Também vale 2026-03-10." },
  { campo: "observacao", rotulo: "Observação", obrigatoria: false, formato: "texto", exemplo: "Pista molhada", explicacao: "Texto livre. Explique aqui o segmento sem medição." },
  { campo: "esquerda", rotulo: "Trilha esquerda", obrigatoria: false, formato: "numero", unidade: "mesma do valor", exemplo: "2,3", explicacao: "Valor da trilha esquerda, no IRI e no ATR. Opcional.", detalhe: true },
  { campo: "direita", rotulo: "Trilha direita", obrigatoria: false, formato: "numero", unidade: "mesma do valor", exemplo: "2,4", explicacao: "Valor da trilha direita, no IRI e no ATR. Opcional.", detalhe: true },
  { campo: "carga_kn", rotulo: "Carga", obrigatoria: false, formato: "numero", unidade: "kN", exemplo: "50", explicacao: "Carga aplicada no ensaio de deflexão. Opcional.", detalhe: true },
  { campo: "d20", rotulo: "Deflexão a 20 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "20", explicacao: "Deflexão lida no sensor a 20 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "d30", rotulo: "Deflexão a 30 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "15", explicacao: "Deflexão lida no sensor a 30 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "d45", rotulo: "Deflexão a 45 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "12", explicacao: "Deflexão lida no sensor a 45 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "d60", rotulo: "Deflexão a 60 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "10", explicacao: "Deflexão lida no sensor a 60 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "d90", rotulo: "Deflexão a 90 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "8", explicacao: "Deflexão lida no sensor a 90 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "d120", rotulo: "Deflexão a 120 cm", obrigatoria: false, formato: "numero", unidade: "0,01 mm", exemplo: "6", explicacao: "Deflexão lida no sensor a 120 cm do centro da carga. Opcional.", detalhe: true },
  { campo: "temp_ar", rotulo: "Temperatura do ar", obrigatoria: false, formato: "numero", unidade: "°C", exemplo: "28", explicacao: "Temperatura do ar na hora do ensaio de deflexão. Opcional.", detalhe: true },
  { campo: "temp_pav", rotulo: "Temperatura do pavimento", obrigatoria: false, formato: "numero", unidade: "°C", exemplo: "41", explicacao: "Temperatura do pavimento na hora do ensaio de deflexão. Opcional.", detalhe: true },
];

/** Nome, unidade e como registrar cada parâmetro. `registro` diz o que vale uma linha da planilha. */
export const UNIDADES_PARAMETRO: Record<Parametro, { nome: string; unidade: string; registro: string }> = {
  IRI: { nome: "Irregularidade longitudinal (IRI)", unidade: "m/km", registro: "Um valor por segmento de 200 m." },
  ATR: { nome: "Afundamento de trilha de roda (ATR)", unidade: "mm", registro: "Um valor por segmento de 200 m." },
  D0: { nome: "Deflexão máxima no centro da carga (D0)", unidade: "0,01 mm", registro: "Um ponto por linha, com km final igual ao km inicial." },
  TRINCAS: { nome: "Trincas", unidade: "% da área do segmento (classes 2 e 3)", registro: "Um valor por segmento, em percentual da área." },
  BURACOS: { nome: "Buracos", unidade: "quantidade no segmento", registro: "Um valor por segmento: quantos buracos foram contados." },
  IFI: { nome: "Índice de atrito (IFI)", unidade: "sem unidade", registro: "Um valor por segmento." },
  ICP: { nome: "Índice de condição do pavimento (ICP)", unidade: "0 a 100", registro: "Um valor por segmento, de 0 a 100." },
  DESNIVEL: { nome: "Desnível", unidade: "cm", registro: "Um valor por segmento, em centímetros." },
};

/** Texto do cabeçalho da planilha: `Km inicial (km_ini)`. O leitor usa o código entre parênteses. */
export function cabecalhoDaColuna(c: ColunaMonitoracao): string {
  return `${c.rotulo} (${c.campo})`;
}

/** Frase montada com o código da coluna de detalhe: `d20 inválido`, `temp_ar inválido`. */
export const FRASE_CAMPO_INVALIDO = "<campo> inválido";

/** Textos do manual que descrevem regras do sistema; o teste confere o que cada um promete. */
export const TEXTO_UM_PROBLEMA_POR_LINHA =
  "O sistema mostra um problema por vez em cada linha. Corrigir um erro pode revelar outro na mesma linha. Envie de novo até a lista ficar vazia.";
export const TEXTO_COORDENADA =
  "Com a coordenada a até 100 m do eixo da rodovia, ela define o km da leitura. Sem coordenada, ou com o ponto mais longe que 100 m, vale o km escrito e a linha fica marcada. Preencha latitude e longitude juntas.";

/** Erro que o sistema mostra ao importar. `frase` é idêntica à do leitor (teste confere). */
export interface ErroComum {
  frase: string;
  significado: string;
  correcao: string;
}

export const ERROS_COMUNS: readonly ErroComum[] = [
  { frase: "km inicial ausente ou inválido", significado: "O km inicial está vazio ou não é um número.", correcao: "Escreva o km como 24,8 ou 24+800. Não escreva texto." },
  { frase: "km final ausente ou inválido", significado: "O km final está vazio ou não é um número.", correcao: "Preencha o km final. Na deflexão, repita o km inicial." },
  { frase: "extensão maior que 1.1 km", significado: "O segmento passa do limite de 1,1 km.", correcao: "Divida o segmento. Use 200 m para IRI e ATR." },
  { frase: "coordenada inválida", significado: "Latitude ou longitude não é um número.", correcao: "Escreva graus decimais, como -12,345678." },
  { frase: "coordenada incompleta (falta latitude ou longitude)", significado: "Só uma das duas coordenadas foi preenchida.", correcao: "Preencha as duas ou deixe as duas vazias." },
  { frase: "coordenada fora do Brasil ou com latitude e longitude trocadas", significado: "O ponto cai fora do Brasil.", correcao: "Confira se a latitude está na coluna da latitude." },
  { frase: "valor inválido", significado: "O valor não é um número. #N/A e traço contam como inválidos.", correcao: "Escreva só o número. Sem medição, deixe a célula vazia." },
  { frase: "valor negativo", significado: "O valor é menor que zero.", correcao: "Corrija o sinal. Nenhum parâmetro aceita valor negativo." },
  { frase: "data da medição ausente ou inválida", significado: "A data está vazia ou não existe no calendário.", correcao: "Use dia/mês/ano, como 10/03/2026: dois algarismos para o dia e o mês, quatro para o ano. 1/3/2026 e 10/03/26 não valem." },
  { frase: "rodovia ausente", significado: "A coluna da rodovia está vazia.", correcao: "Escreva a rodovia, como BR-999." },
  { frase: "UF inválida", significado: "A UF não tem duas letras.", correcao: "Escreva a sigla, como BA. Não escreva o nome do estado." },
  { frase: "sentido inválido (use crescente ou decrescente)", significado: "O sentido não é um dos dois aceitos.", correcao: "Escolha crescente ou decrescente na lista." },
  { frase: "pista inválida (use principal ou marginal)", significado: "A pista não é uma das duas aceitas.", correcao: "Escolha principal ou marginal na lista, ou deixe vazio." },
  { frase: "faixa ausente", significado: "A coluna da faixa está vazia.", correcao: "Escreva a faixa, como 1." },
  { frase: FRASE_CAMPO_INVALIDO, significado: "Uma coluna de detalhe (trilha, deflexão, carga ou temperatura) não tem um número. O sistema troca <campo> pelo código da coluna, como d20 inválido.", correcao: "Escreva só o número na coluna citada, ou deixe a célula vazia." },
  { frase: "parâmetro inválido", significado: "O parâmetro não está entre os oito aceitos.", correcao: "Escolha o parâmetro na lista, sem mudar a grafia." },
];
