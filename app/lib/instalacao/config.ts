import { z } from "@/lib/zod";

/**
 * Configuração da INSTALAÇÃO (Onda 3 da abertura do código): quem opera esta cópia do produto perante a LGPD.
 * Fonte única: nenhuma razão social, CNPJ, cidade, contato, fornecedor ou local de dados vive no código. Tudo vem
 * de variáveis de ambiente `INSTALACAO_*` (nomes e exemplo em `app/.env.example`; detalhe em `docs/configuracao.md`, seção 5).
 *
 * Função pura sobre um objeto de ambiente (testável sem tocar `process.env`) e que nunca lança: devolve
 * `configurado` ou `nao_configurado` com o que falta. O leitor do servidor está em `./servidor.ts`.
 */

export interface Suboperador {
  nome: string;
  servico: string;
  pais: string;
}

export interface Operador {
  /** Razão social, como na identificação formal dos textos. */
  nome: string;
  /** Forma curta usada no corpo dos textos ("a Empresa"). Sem variável própria, é a razão social. */
  nomeCurto: string;
  cnpj: string;
  /** Cidade/UF, como se escreve na identificação do operador. */
  cidade: string;
  /** Canal do operador para assuntos de privacidade. */
  contato: string;
}

export interface InstalacaoConfigurada {
  configurado: true;
  operador: Operador;
  /** Tabela do Anexo II dos Termos. */
  suboperadores: Suboperador[];
  /** Tabela da seção 5 do modelo de política. Sem variável própria, é a dos Termos. */
  suboperadoresPolitica: Suboperador[];
  /** Onde ficam os dados, em uma ou duas frases. */
  localDados: string;
  /** Frase opcional dos Termos sobre onde a plataforma roda hoje e o plano de mudança. */
  notaTransferencia: string | null;
}

export interface InstalacaoNaoConfigurada {
  configurado: false;
  /** Variáveis obrigatórias ausentes ou em branco. */
  faltando: string[];
  /** Variáveis presentes, mas com valor que não passa na validação. */
  invalidos: string[];
}

export type ResultadoInstalacao = InstalacaoConfigurada | InstalacaoNaoConfigurada;

/** As seis variáveis obrigatórias, na ordem em que o administrador as preenche. */
export const VARIAVEIS_OPERADOR = [
  "INSTALACAO_OPERADOR_NOME",
  "INSTALACAO_OPERADOR_CNPJ",
  "INSTALACAO_OPERADOR_CIDADE",
  "INSTALACAO_OPERADOR_CONTATO",
  "INSTALACAO_SUBOPERADORES",
  "INSTALACAO_LOCAL_DADOS",
] as const;

/** Tira o que quebraria negrito, tabela, título ou linha no Markdown dos textos legais. */
export function textoSeguro(valor: string): string {
  return valor.replace(/[*|#{}\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

const CONECTIVOS = new Set(["e", "de", "da", "do", "das", "dos"]);

/**
 * "XYZ ENGENHARIA E OBRAS LTDA" -> "XYZ Engenharia e Obras Ltda" (frase corrida dos textos).
 * Conectivos em minúsculas; sigla sem vogal (XYZ) fica em caixa-alta; palavra com ponto (S.A.) não é mexida.
 */
export function nomeEmCapitular(razaoSocial: string): string {
  return razaoSocial
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => {
      if (p.includes(".")) return p;
      const baixa = p.toLowerCase();
      if (CONECTIVOS.has(baixa)) return baixa;
      if (p.length <= 4 && !/[aeiouáéíóúâêôãõà]/i.test(p)) return p.toUpperCase();
      return baixa.charAt(0).toUpperCase() + baixa.slice(1);
    })
    .join(" ");
}

const SuboperadoresSchema = z
  .array(
    z.object({
      nome: z.string().trim().min(1),
      servico: z.string().trim().min(1),
      pais: z.string().trim().min(1),
    }),
  )
  .min(1);

type Env = Record<string, string | undefined>;

function lerLista(bruto: string): Suboperador[] | null {
  try {
    const r = SuboperadoresSchema.safeParse(JSON.parse(bruto));
    if (!r.success) return null;
    return r.data.map((s) => ({ nome: textoSeguro(s.nome), servico: textoSeguro(s.servico), pais: textoSeguro(s.pais) }));
  } catch {
    return null;
  }
}

export function lerInstalacao(env: Env): ResultadoInstalacao {
  const faltando: string[] = [];
  const invalidos: string[] = [];
  const valor = (nome: string): string | undefined => env[nome]?.trim() || undefined;
  const obrigatorio = (nome: string): string | undefined => {
    const v = valor(nome);
    if (v === undefined) faltando.push(nome);
    return v;
  };

  const nome = obrigatorio("INSTALACAO_OPERADOR_NOME");
  const cnpj = obrigatorio("INSTALACAO_OPERADOR_CNPJ");
  const cidade = obrigatorio("INSTALACAO_OPERADOR_CIDADE");
  const contato = obrigatorio("INSTALACAO_OPERADOR_CONTATO");
  const brutoSub = obrigatorio("INSTALACAO_SUBOPERADORES");
  const localDados = obrigatorio("INSTALACAO_LOCAL_DADOS");

  if (cnpj !== undefined && cnpj.replace(/\D/g, "").length !== 14) invalidos.push("INSTALACAO_OPERADOR_CNPJ");
  if (contato !== undefined && !z.string().email().safeParse(contato).success) invalidos.push("INSTALACAO_OPERADOR_CONTATO");

  const suboperadores = brutoSub === undefined ? null : lerLista(brutoSub);
  if (brutoSub !== undefined && suboperadores === null) invalidos.push("INSTALACAO_SUBOPERADORES");

  const brutoPol = valor("INSTALACAO_SUBOPERADORES_POLITICA");
  const politica = brutoPol === undefined ? null : lerLista(brutoPol);
  if (brutoPol !== undefined && politica === null) invalidos.push("INSTALACAO_SUBOPERADORES_POLITICA");

  if (
    faltando.length > 0 ||
    invalidos.length > 0 ||
    nome === undefined ||
    cnpj === undefined ||
    cidade === undefined ||
    contato === undefined ||
    localDados === undefined ||
    suboperadores === null
  ) {
    return { configurado: false, faltando, invalidos };
  }

  const nomeSeguro = textoSeguro(nome);
  const curto = valor("INSTALACAO_OPERADOR_NOME_CURTO");
  const nota = valor("INSTALACAO_NOTA_TRANSFERENCIA");
  return {
    configurado: true,
    operador: {
      nome: nomeSeguro,
      nomeCurto: curto ? textoSeguro(curto) : nomeSeguro,
      cnpj: textoSeguro(cnpj),
      cidade: textoSeguro(cidade),
      contato: textoSeguro(contato),
    },
    suboperadores,
    suboperadoresPolitica: politica ?? suboperadores,
    localDados: textoSeguro(localDados),
    notaTransferencia: nota ? textoSeguro(nota) : null,
  };
}
