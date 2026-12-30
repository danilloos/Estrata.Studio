// Sequência da carga da superfície, a mesma para o comando de terminal e para a tela: registrar -> conferir o original no armazenamento ->
// confirmar ao banco -> lotes de blocos (com retomada) -> concluir. Depende só das interfaces injetadas (banco, armazenamento, relógio e
// saída): sem disco, sem sinais de processo, sem Node. Quem chama lê o arquivo, valida os pontos, monta os blocos e entrega tudo pronto
// em `EntradaCarga`; o que é de Node (arquivo temporário, zlib, createHash, sinais) fica na casca de `scripts/superficie-comando.ts`.
// As mensagens e os códigos de saída (0 feito, 1 erro, 2 uso, 4 passou de 2 GiB, 5 objeto diferente) são os do comando.
import { formatDecimal } from "../format";
import { BLOCO_FORMATO } from "./constantes";
import type { BlocoMontado } from "./validacao";

export interface ItemBloco {
  bn: number;
  be: number;
  parte: number;
  sha256: string;
  /** Bytes do bloco em base64. */
  dados: string;
}
export interface ParametrosRegistrar {
  superficieId: string;
  nome: string;
  sha256Original: string;
  tamanhoOriginal: number;
  sha256Comprimido: string;
  tamanhoComprimido: number;
  chaveS3: string;
  pontosEsperados: number;
  fuso: number;
  hemisferio: "S" | "N";
  datumVertical: string;
  /** Data do levantamento (AAAA-MM-DD): a leitura escolhe, entre medidas no mesmo lugar, a do levantamento mais recente. */
  dtLevantamento: string;
  resumo: Record<string, unknown>;
}
export interface RetornoRegistrar {
  arquivoId: string;
  situacao: "novo" | "retomada" | "ja_completo";
  fase: string;
  lotesBlocosOk: number;
}
export interface RetornoLote {
  reenvio: boolean;
  lotesBlocosOk: number;
}
export interface RetornoConcluir {
  fase: string;
  blocosGravados: number;
  pontosGravados: number;
  bytesBlocos: number;
}
/** O banco, já agindo em nome do administrador. Cada chamada é uma transação. */
export interface BancoSuperficie {
  /** Dados da superfície que a carga precisa antes de registrar; `null` se não existe ou o administrador não a enxerga. */
  contexto(superficieId: string): Promise<{ tenantId: string; srid: number; datumVertical: string; tipo: string } | null>;
  registrar(p: ParametrosRegistrar): Promise<RetornoRegistrar>;
  /**
   * Avisa o banco (migration 0221) de que o original comprimido foi conferido no armazenamento: tamanho e resumo sha256 (hex) do objeto medido no HEAD.
   * O banco compara com o registro do arquivo e só então carimba; sem o carimbo `concluir` é recusado. É um aviso do comando, não uma prova.
   */
  confirmarObjeto(arquivoId: string, tamanho: number, sha256Comprimido: string): Promise<void>;
  gravarLote(arquivoId: string, lote: number, itens: ItemBloco[]): Promise<RetornoLote>;
  concluir(arquivoId: string, resumo: Record<string, unknown>): Promise<RetornoConcluir>;
  /** Resumo (sha256 em hex) e tamanho do gzip que o banco guardou ao registrar o arquivo; lidos na transação do administrador. */
  arquivoGuardado(arquivoId: string): Promise<{ sha256Comprimido: string | null; tamanhoComprimido: number | null; dtLevantamento?: string | null; ladrilhosGravados: number } | null>;
  /** Tamanho total (com TOAST e índices) das tabelas de bloco e ladrilho, medido com a conexão do dono. */
  medirTamanho(): Promise<{ totalBytes: number; ladrilhos: number; bytesLadrilhos: number }>;
  fechar(): Promise<void>;
}
/** O que o HEAD devolve de um objeto: tamanho e resumo sha256 em base64 (`null` se o armazenamento não devolveu o resumo). */
export interface ObjetoArmazenado {
  tamanho: number;
  sha256Base64: string | null;
}
export interface Armazenamento {
  /** HEAD com o resumo pedido; `null` se o objeto não existe. */
  cabecalho(chave: string): Promise<ObjetoArmazenado | null>;
  /** Envia o arquivo (caminho no disco) como objeto privado, na chave dada, com o resumo sha256 (base64) do corpo e sem sobrescrever objeto existente. */
  enviar(chave: string, caminho: string, sha256Base64: string): Promise<void>;
  /** O mesmo envio, com o corpo em memória (a tela não tem disco). Obrigatório só para quem entrega o original em bytes. */
  enviarBytes?(chave: string, bytes: Uint8Array, sha256Base64: string): Promise<void>;
}

/** O gzip do original que vai ao armazenamento: arquivo no disco (comando) ou bytes em memória (tela). */
export type OriginalComprimido = { caminho: string } | { bytes: Uint8Array };

/** Tudo o que a sequência precisa, já lido, validado e montado por quem chama. */
export interface EntradaCarga {
  /** uuid da superfície, em minúsculas. */
  superficie: string;
  nome: string;
  datumVertical: string;
  origem: { fuso: number; hemisferio: "S" | "N" };
  dtLevantamento: string;
  concluirSemRelevo: boolean;
  /** SRID que a superfície tem de ter no banco para o fuso do arquivo; diferente = recusa (saída 2). */
  sridEsperado: number;
  sha256Original: string;
  bytesOriginal: number;
  sha256Comprimido: string;
  bytesComprimido: number;
  original: OriginalComprimido;
  /** Pontos válidos que os blocos guardam. */
  pontosEsperados: number;
  /** Número de <Surface> e de faces válidas lidas (vão no resumo do registro). */
  superficies: number;
  facesValidas: number;
  blocos: BlocoMontado[];
  /** Lotes `[de, ate)` sobre `blocos` (`partirEmLotes`). */
  lotes: { de: number; ate: number }[];
}

export interface DependenciasCarga {
  /** Abre a conexão do administrador; a sequência a fecha ao terminar. */
  abrirBanco(): Promise<BancoSuperficie>;
  armazenamento: Armazenamento;
  /** Espera entre tentativas (o relógio). */
  esperar(ms: number): Promise<void>;
  saida(mensagem: string): void;
  erro(mensagem: string): void;
}

// Texto que vem do usuário ou do arquivo (nome, opção, valor, mensagem de erro) vai ao terminal sem caractere de controle (C0, DEL, C1, ESC).
export const limpo = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
export const inteiro = (x: number) => formatDecimal(x, 0);
export const msg = (e: unknown) => limpo(e instanceof Error ? e.message : String(e));
const MB = 1024 * 1024;

// ---------------------------------------------------------------------------
// Conversões puras (sem Buffer)
// ---------------------------------------------------------------------------

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Bytes em base64 (com preenchimento `=`), igual a `Buffer.from(bytes).toString("base64")`. */
export function base64DeBytes(b: Uint8Array): string {
  const partes: string[] = [];
  let atual = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    atual += ALFABETO[(n >> 18) & 63] + ALFABETO[(n >> 12) & 63] + (i + 1 < b.length ? ALFABETO[(n >> 6) & 63] : "=") + (i + 2 < b.length ? ALFABETO[n & 63] : "=");
    if (atual.length >= 65536) {
      partes.push(atual);
      atual = "";
    }
  }
  partes.push(atual);
  return partes.join("");
}

const bytesDeHex = (hex: string): Uint8Array => {
  const r = new Uint8Array(hex.length / 2);
  for (let i = 0; i < r.length; i++) r[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return r;
};

/** Resumo em hexadecimal -> base64 (o formato do cabeçalho `x-amz-checksum-sha256`). */
export const base64DeHex = (hex: string): string => base64DeBytes(bytesDeHex(hex));

/** Base64 -> hexadecimal minúsculo. */
export function hexDeBase64(b64: string): string {
  let s = "";
  for (const c of atob(b64)) s += c.charCodeAt(0).toString(16).padStart(2, "0");
  return s;
}

// ---------------------------------------------------------------------------
// Tentativas, erros e conferência do objeto
// ---------------------------------------------------------------------------

export const TETO_BYTES = 2147483648; // 2 GiB (desenho B.4); o alerta antes do envio e o código 4 depois são do script, o banco não impõe teto
const ESPERAS_MS = [1000, 4000, 16000]; // até 3 repetições, espera crescente
export const ESTADO_BLOCOS = "ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).";
export const ESTADO_COMPLETO = "ESTADO: completo.";
export const ESTADO_SEM_RELEVO = "ESTADO: completo (sem relevo).";
// Erro HTTP do armazenamento que manda repetir: 429 e 5xx (o adaptador S3 sobe com `code` "HTTP_<status>").
const HTTP_REPETIR = /^HTTP_(429|5\d\d)$/;
// Erro de rede (postgres.js e Node) e os dois SQLSTATE que mandam repetir: 40001 (serialização) e 57014 (cancelado por tempo).
const REPETIR = new Set([
  "40001", "57014", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT",
  "CONNECTION_CLOSED", "CONNECTION_DESTROYED", "CONNECTION_ENDED", "CONNECT_TIMEOUT",
]);

type ComCodigo = { code?: unknown; cause?: { code?: unknown } };
export const codigoDe = (e: unknown): string | undefined => {
  const c = e as ComCodigo;
  const v = c?.code ?? c?.cause?.code;
  return typeof v === "string" ? v : undefined;
};

/** Repete a MESMA chamada (mesmos bytes) em erro de rede, 40001, 57014 ou HTTP 429/5xx do armazenamento; qualquer outro erro sobe na hora. `tambem`: SQLSTATE a repetir só nesta chamada. */
export async function comTentativas<T>(f: () => Promise<T>, esperar: (ms: number) => Promise<void>, tambem: string[] = []): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      const c = codigoDe(e);
      if (i >= ESPERAS_MS.length || !c || !(REPETIR.has(c) || HTTP_REPETIR.test(c) || tambem.includes(c))) throw e;
      await esperar(ESPERAS_MS[i]);
    }
  }
}

/** Texto para o terminal: SQLSTATE e mensagem do banco, mais a explicação de duas recusas que têm saída conhecida. */
export function falhaDoBanco(e: unknown, etapa: "registrar" | "lote" | "confirmar" | "concluir"): string {
  const c = codigoDe(e);
  let t = `Falha no banco${c ? ` (SQLSTATE ${c})` : ""}: ${msg(e)}`;
  if (c === "23514" && etapa === "registrar") t += "\nSe a recusa for de teto de pontos, só o administrador da plataforma muda o teto do cliente (superficie_limite_definir). Nada foi enviado.";
  if (c === "42501" && etapa === "lote") t += "\nSó o usuário que abriu o arquivo envia os lotes dele: na retomada use o mesmo --admin do primeiro envio.";
  if (c === "42501" && etapa === "confirmar") t += "\nSó o usuário que abriu o arquivo confirma o original dele: na retomada use o mesmo --admin do primeiro envio. Nenhum lote foi gravado nesta rodada.";
  if (c === "23514" && etapa === "confirmar") t += "\nO objeto no armazenamento não bate com o que o banco guarda do arquivo. Não sobrescreva; fale com o responsável pelo banco. Nenhum lote foi gravado nesta rodada.";
  return t;
}

/** Compara o que o HEAD devolveu com o esperado (tamanho e resumo); devolve o problema em texto, ou null se confere. */
function problemaDoObjeto(o: ObjetoArmazenado | null, esperado: { tamanho: number; sha256Base64: string }): string | null {
  if (!o) return "o objeto não existe no armazenamento";
  if (o.tamanho !== esperado.tamanho) return `o objeto tem tamanho ${o.tamanho} e o esperado é ${esperado.tamanho}`;
  if (o.sha256Base64 === null) return "o armazenamento não devolveu o resumo do objeto (x-amz-checksum-sha256): não dá para conferir o conteúdo";
  if (o.sha256Base64 !== esperado.sha256Base64) return "o resumo sha256 do objeto é diferente do esperado (conteúdo diferente)";
  return null;
}

// ---------------------------------------------------------------------------
// Sequência
// ---------------------------------------------------------------------------

/** Devolve o código de saída do comando (0, 1, 2, 4 ou 5). Fecha o banco que abriu, qualquer que seja o resultado. */
export async function executarCarga(e: EntradaCarga, deps: DependenciasCarga): Promise<number> {
  const { superficie, nome, datumVertical, origem, dtLevantamento, sha256Original, sha256Comprimido, blocos, lotes } = e;
  const esperar = deps.esperar;
  const armazenamento = deps.armazenamento;
  const nPontos = e.pontosEsperados;
  const bytesGz = e.bytesComprimido;
  const bytesBlocos = blocos.reduce((s, b) => s + b.dados.length, 0);
  let banco: BancoSuperficie | null = null;
  try {
    try {
      banco = await deps.abrirBanco();
    } catch (err) {
      deps.erro(`Não foi possível abrir o banco: ${msg(err)}`);
      return 1;
    }
    const ctx = await banco.contexto(superficie).catch((err) => {
      deps.erro(falhaDoBanco(err, "registrar"));
      return undefined;
    });
    if (ctx === undefined) return 1;
    if (ctx === null) {
      deps.erro("Superfície não encontrada, ou o --admin informado não a enxerga (não é administrador do cliente dela).");
      return 1;
    }
    // Só o terreno primitivo pode ser concluído sem o relevo: nos outros tipos o relevo não poderia ser gerado depois sem mudar o banco.
    if (e.concluirSemRelevo && ctx.tipo !== "primitivo") {
      deps.erro(`--concluir-sem-relevo só vale para superfície de terreno primitivo, e esta é de tipo ${limpo(ctx.tipo)}: nada foi gravado. Carregue sem a opção.`);
      return 2;
    }
    if (ctx.srid !== e.sridEsperado) {
      deps.erro(`O arquivo está no fuso ${origem.fuso} ${origem.hemisferio} e a superfície no SRID ${ctx.srid}. Esta versão não faz a conversão entre fusos UTM: nada foi gravado.`);
      return 2;
    }
    const chave = `superficies/${ctx.tenantId}/${superficie}/${sha256Original}.xml.gz`;

    // 3. Registro.
    let reg: RetornoRegistrar;
    try {
      reg = await comTentativas(
        () =>
          banco!.registrar({
            superficieId: superficie,
            nome,
            sha256Original,
            tamanhoOriginal: e.bytesOriginal,
            sha256Comprimido,
            tamanhoComprimido: bytesGz,
            chaveS3: chave,
            pontosEsperados: nPontos,
            fuso: origem.fuso,
            hemisferio: origem.hemisferio,
            datumVertical,
            dtLevantamento,
            resumo: { versao_codificador: BLOCO_FORMATO.versao, superficies: e.superficies, faces_validas: e.facesValidas },
          }),
        esperar,
        ["23505"], // corrida entre dois comandos: o banco aceitou o outro; pedir de novo devolve a retomada
      );
    } catch (err) {
      deps.erro(falhaDoBanco(err, "registrar"));
      return 1;
    }
    // O objeto esperado no armazenamento: o gzip de agora e, na retomada, o que o banco guardou ao registrar. Se o gzip gerado agora
    // difere do guardado (outra versão do zlib), vale o do banco: o objeto já enviado é usado e NUNCA regravado.
    let esperado = { tamanho: bytesGz, sha256Base64: base64DeHex(sha256Comprimido) };
    let gzipDifere = false;
    let ladrilhosGravados = 0;
    if (reg.situacao !== "novo") {
      try {
        const g = await comTentativas(() => banco!.arquivoGuardado(reg.arquivoId), esperar);
        ladrilhosGravados = g?.ladrilhosGravados ?? 0;
        // A data do levantamento gravada na primeira vez não muda nunca e decide qual medida vale na leitura: data diferente é erro de digitação.
        if (g?.dtLevantamento && g.dtLevantamento !== dtLevantamento) {
          deps.erro(`O banco guarda este arquivo com a data de levantamento ${g.dtLevantamento} e o comando recebeu ${dtLevantamento} (--dt-levantamento). A data gravada não muda; nada foi alterado. Rode de novo com --dt-levantamento ${g.dtLevantamento}.`);
          return 2;
        }
        if (g?.sha256Comprimido && g.tamanhoComprimido && (g.sha256Comprimido.toLowerCase() !== sha256Comprimido || g.tamanhoComprimido !== bytesGz)) {
          gzipDifere = true;
          esperado = { tamanho: g.tamanhoComprimido, sha256Base64: base64DeHex(g.sha256Comprimido) };
          deps.saida("O gzip gerado agora difere do que o banco guardou na primeira vez: o objeto já guardado será conferido e usado, sem regravar.");
        }
      } catch (err) {
        deps.erro(falhaDoBanco(err, "registrar"));
        return 1;
      }
    }
    if (e.concluirSemRelevo && reg.fase === "ladrilhos" && ladrilhosGravados > 0) {
      deps.erro(`O arquivo ${nome} já tem ${inteiro(ladrilhosGravados)} ladrilhos gravados: --concluir-sem-relevo não se aplica. Nada foi apagado nem concluído.`);
      return 1;
    }
    // Sem mexer no armazenamento além de HEAD (e PUT só quando o objeto não existe): objeto existente divergente é recusado, nunca sobrescrito.
    const objetoExistente = async () => {
      try {
        const o = await comTentativas(() => armazenamento.cabecalho(chave), esperar);
        return { o, erro: null as string | null };
      } catch (err) {
        return { o: null, erro: `Falha no armazenamento: ${msg(err)}` };
      }
    };

    if (reg.situacao === "ja_completo") {
      const { o, erro } = await objetoExistente();
      const problema = erro ?? problemaDoObjeto(o, esperado);
      if (problema) {
        deps.erro(`O banco já tem o arquivo ${nome} completo, mas o original no armazenamento não confere (${chave}): ${problema}.`);
        return 1;
      }
      deps.saida(`Arquivo ${nome} já carregado (hash ${sha256Original}): nada enviado; o original no armazenamento confere (tamanho e resumo).`);
      deps.saida(ESTADO_COMPLETO);
      return 0;
    }
    deps.saida(`Arquivo ${nome}: ${reg.situacao === "novo" ? "registrado" : "retomada"}, ${inteiro(nPontos)} pontos, ${inteiro(blocos.length)} blocos em ${inteiro(lotes.length)} lotes.`);
    // Alerta (não para a carga): o total já no banco mais os bytes de bloco deste arquivo passariam de 2 GiB.
    try {
      const antes = await comTentativas(() => banco!.medirTamanho(), esperar);
      if (antes.totalBytes + bytesBlocos > TETO_BYTES) {
        deps.saida(`Alerta: o banco já tem ${formatDecimal(antes.totalBytes / MB, 2)} MB e este arquivo soma ${formatDecimal(bytesBlocos / MB, 2)} MB de blocos: o total passa do teto de 2 GiB. A carga segue; o comando para no fim se o teto passar.`);
      }
    } catch (err) {
      deps.saida(`Alerta do teto de 2 GiB não calculado: ${msg(err)}`);
    }

    // 4. Armazenamento: objeto existente é conferido (tamanho e resumo) e usado; ausente é enviado com o resumo e conferido de novo.
    {
      const { o, erro } = await objetoExistente();
      if (erro) {
        deps.erro(erro);
        return 1;
      }
      if (o) {
        const problema = problemaDoObjeto(o, esperado);
        if (problema) {
          deps.erro(`O objeto ${chave} já existe no armazenamento e não confere: ${problema}. Não foi sobrescrito e nenhum bloco foi gravado.`);
          return 1;
        }
      } else {
        if (gzipDifere) {
          deps.erro(`O objeto ${chave} sumiu do armazenamento e o gzip gerado agora difere do que o banco guardou: não envio um objeto que o banco não reconheceria. Nada foi gravado.`);
          return 1;
        }
        try {
          const original = e.original;
          if ("caminho" in original) await comTentativas(() => armazenamento.enviar(chave, original.caminho, esperado.sha256Base64), esperar);
          else {
            if (!armazenamento.enviarBytes) throw new Error("o armazenamento não implementa enviarBytes (envio com o corpo em memória)");
            await comTentativas(() => armazenamento.enviarBytes!(chave, original.bytes, esperado.sha256Base64), esperar);
          }
        } catch (err) {
          deps.erro(`Falha no armazenamento: ${msg(err)}`);
          return 1;
        }
        const { o: depois, erro: erroDepois } = await objetoExistente();
        if (erroDepois) {
          deps.erro(erroDepois);
          return 1;
        }
        const problema = problemaDoObjeto(depois, esperado);
        if (problema) {
          deps.erro(`O objeto ${chave} ficou diferente do enviado: ${problema}. Parei antes de gravar blocos.`);
          return 5;
        }
      }
    }

    // 4b. Aviso ao banco (0221): o original acabou de ser conferido (tamanho e resumo iguais ao `esperado`, que é o que o registro do arquivo guarda). Sem o carimbo o banco recusa `concluir`.
    // Vale também na retomada e com --concluir-sem-relevo; repetir é permitido. Falha aqui para antes de qualquer lote: 23514 (o banco discorda do objeto) sai com 5, o resto com 1.
    try {
      await comTentativas(() => banco!.confirmarObjeto(reg.arquivoId, esperado.tamanho, hexDeBase64(esperado.sha256Base64)), esperar);
    } catch (err) {
      deps.erro(falhaDoBanco(err, "confirmar"));
      return codigoDe(err) === "23514" ? 5 : 1;
    }

    // 5 e 6. Lotes a partir do contador do banco (retomada), cada um numa transação, e fim da fase de blocos.
    if (reg.fase === "blocos") {
      if (reg.lotesBlocosOk > lotes.length) {
        deps.erro(`O banco já tem ${reg.lotesBlocosOk} lotes deste arquivo e o comando gera ${lotes.length}: o codificador mudou? Abra uma superfície nova.`);
        return 1;
      }
      if (reg.lotesBlocosOk > 0) deps.saida(`Retomando no lote ${reg.lotesBlocosOk} de ${lotes.length}.`);
      try {
        for (let n = reg.lotesBlocosOk; n < lotes.length; n++) {
          const itens = blocos.slice(lotes[n].de, lotes[n].ate).map((b) => ({ bn: b.bn, be: b.be, parte: b.parte, sha256: b.sha256, dados: base64DeBytes(b.dados) }));
          await comTentativas(() => banco!.gravarLote(reg.arquivoId, n, itens), esperar);
          if ((n + 1) % 100 === 0) deps.saida(`  ${inteiro(n + 1)} de ${inteiro(lotes.length)} lotes`);
        }
      } catch (err) {
        deps.erro(falhaDoBanco(err, "lote"));
        deps.erro("Rode o mesmo comando de novo para continuar do último lote gravado.");
        return 1;
      }
      try {
        await comTentativas(() => banco!.concluir(reg.arquivoId, {}), esperar);
      } catch (err) {
        deps.erro(falhaDoBanco(err, "concluir"));
        return 1;
      }
    } else {
      deps.saida(`Nada a enviar: blocos já concluídos (fase ${reg.fase}).`);
    }
    // Opção do dono: fecha o arquivo com zero ladrilhos (já passou pela conferência do armazenamento acima).
    if (e.concluirSemRelevo) {
      try {
        await comTentativas(() => banco!.concluir(reg.arquivoId, { ladrilhos_esperados: 0, sem_relevo: true }), esperar);
      } catch (err) {
        deps.erro(falhaDoBanco(err, "concluir"));
        return 1;
      }
    }

    // 9. Medida e código 4. Tudo já está gravado: se a medida falhar, avisa e segue com o código que a carga merece (0).
    let medida: Awaited<ReturnType<BancoSuperficie["medirTamanho"]>> | null = null;
    try {
      medida = await comTentativas(() => banco!.medirTamanho(), esperar);
    } catch (err) {
      deps.saida(`Aviso: os blocos estão gravados, mas a medida do tamanho no banco falhou (${msg(err)}); o teto de 2 GiB não foi conferido.`);
    }
    if (medida) {
      deps.saida(
        `arquivo ${nome}: ${inteiro(nPontos)} pontos, ${inteiro(blocos.length)} blocos, ${formatDecimal(bytesBlocos / MB, 2)} MB de blocos, ${inteiro(medida.ladrilhos)} ladrilhos, ` +
          `${formatDecimal(medida.bytesLadrilhos / MB, 2)} MB de ladrilhos; total no banco ${formatDecimal(medida.totalBytes / MB, 2)} MB, ${formatDecimal((100 * medida.totalBytes) / TETO_BYTES, 1)}% do teto de 2 GiB`,
      );
    }
    if (e.concluirSemRelevo) {
      deps.saida("Arquivo concluído sem relevo: o leitor já enxerga a cota e a seção, mas não há relevo de 1 m. O relevo vai precisar de um passo próprio mais tarde.");
      deps.saida(ESTADO_SEM_RELEVO);
    } else {
      deps.saida("Blocos gravados. O arquivo fica na fase ladrilhos: o relevo de 1 m vem em fatia posterior, e até lá leitor nenhum enxerga este arquivo (só o administrador).");
      deps.saida(ESTADO_BLOCOS);
    } // última linha da saída (a mensagem do código 4 vai para o canal de erro)
    if (medida && medida.totalBytes > TETO_BYTES) {
      deps.erro("Teto de 2 GiB passou. Confirme com o dono antes do próximo arquivo.");
      return 4;
    }
    return 0;
  } finally {
    await banco?.fechar().catch(() => {});
  }
}
