/**
 * Protocolo do aplicativo de campo (`movel/`): operações de janela de pavimento, de testemunho e de ficha de ensaio.
 *
 * Módulo PURO (sem I/O, sem `server-only`, sem `next/*`), importável pelo site e pelo aplicativo. A guarda
 * `lib/campo/__tests__/pureza_movel.test.ts` falha se este arquivo, ou algo que ele importa, alcançar código de
 * servidor ou de tela. A resposta do servidor usa o envelope de `lib/offline/envelope.ts`.
 *
 * Campos e listas = migrations 0224 (janela, camada) e 0225 (testemunho). Os ids nascem no aparelho, e o id do registro
 * é a chave da repetição: reenviar devolve o que já foi gravado (migration 0257). A ordem de subida é `*_dados`
 * (registro e camadas), fotos (`FOTO_CAMPO_SCHEMA`, rota própria) e, só no testemunho, `testemunho_concluir`: o banco
 * só marca "extraído" com a foto da pista já anexada. A janela entra em rascunho; quem confere é o escritório.
 *
 * A ficha de ensaio (`ficha_dados`) sobe inteira, uma vez, e entra em rascunho: o servidor confere os campos pelo catálogo
 * de fichas e refaz o cálculo. Depois de enviada, corrige-se no site.
 */

import { z } from "@/lib/zod";
import {
  DEFEITOS_CODIGOS,
  ESTADOS_CAMADA_CODIGOS,
  FUNCOES_PAVIMENTO,
  MATERIAIS_PAVIMENTO,
  MATERIAL_OUTRO,
  SENTIDOS_PAV,
  TIPOS_CAMADA,
  erroDefeitos,
  erroEstadosCamada,
} from "@/lib/domain/sondagem/janela_pavimento";
import { LADOS, PAV_FAIXAS, PAV_PISTAS, PAV_TIPOS_PISTA } from "@/lib/sondagem/schema";

export const CAMPO_OP_KINDS = ["janela_dados", "testemunho_dados", "testemunho_concluir", "ficha_dados"] as const;
export type CampoOpKind = (typeof CAMPO_OP_KINDS)[number];

/** Fichas que o aplicativo preenche: frasco de areia, densímetro não nuclear, execução do asfalto na pista e textura. */
export const FICHAS_CAMPO = ["FE04", "FE33", "FE21", "FE38"] as const;
export type FichaCampo = (typeof FICHAS_CAMPO)[number];

/** Tetos de tamanho do corpo: barreira de volume, mais frouxa que a regra de negócio. */
export const CAMPO_LIMITES = {
  /** Uma letra por peça do testemunho (A a Z, migration 0225). */
  camadas: 26,
  defeitos: 22,
  textoCurto: 200,
  textoLongo: 2_000,
  /** Linhas de uma tabela da ficha: a maior tem 60 (caminhões, pontos de textura). */
  linhas: 60,
  /** Campos em um grupo da ficha. */
  campos: 40,
} as const;

const guid = () => z.string().guid();
const instante = () => z.string().datetime();
const lista = <T extends readonly string[]>(valores: T) => z.enum(valores as unknown as [string, ...string[]]);

const camadaSchema = z
  .object({
    /** Nasce no aparelho: reenviar a mesma camada não duplica. */
    id: guid(),
    ordem: z.number().int().min(1).max(CAMPO_LIMITES.camadas),
    funcao: lista(FUNCOES_PAVIMENTO),
    materialCod: lista(MATERIAIS_PAVIMENTO.map((m) => m.codigo)),
    /** Texto do material; só com `materialCod = "outro"`. */
    materialTexto: z.string().trim().max(60).optional(),
    /** Tipo da camada; só com `materialCod = "outro"`. */
    tipoCamadaOutro: lista(TIPOS_CAMADA).optional(),
    /** O banco guarda a profundidade com 1 cm de resolução. */
    espessuraCm: z.number().int().min(1).max(1000),
    descricao: z.string().trim().min(1, "Descreva a camada").max(500),
    estados: z.array(lista(ESTADOS_CAMADA_CODIGOS)).max(ESTADOS_CAMADA_CODIGOS.length).default([]),
    estadoOutroTexto: z.string().trim().max(200).optional(),
    /** Estados marcados a olho ("visual, a confirmar"); subconjunto de `estados`. */
    estadosVisuais: z.array(z.string()).max(3).default([]),
  })
  .superRefine((c, ctx) => {
    const outro = c.materialCod === MATERIAL_OUTRO;
    if (outro && !c.tipoCamadaOutro) {
      ctx.addIssue({ code: "custom", path: ["tipoCamadaOutro"], message: "Informe o tipo da camada (asfáltica, granular, cimentada ou solo)." });
    }
    if (!outro && c.tipoCamadaOutro) {
      ctx.addIssue({ code: "custom", path: ["tipoCamadaOutro"], message: "O tipo só vale para material \"Outro\"." });
    }
    if (outro && !c.materialTexto) {
      ctx.addIssue({ code: "custom", path: ["materialTexto"], message: "Descreva o material \"Outro\"." });
    }
    if (c.estados.length === 0) {
      if (c.estadoOutroTexto || c.estadosVisuais.length > 0) {
        ctx.addIssue({ code: "custom", path: ["estados"], message: "Marque o estado da camada." });
      }
      return;
    }
    const erro = erroEstadosCamada({
      estados: c.estados,
      funcao: c.funcao,
      materialCod: c.materialCod,
      tipoOutro: c.tipoCamadaOutro,
      estadoOutroTexto: c.estadoOutroTexto,
      estadosVisuais: c.estadosVisuais,
    });
    if (erro) ctx.addIssue({ code: "custom", path: ["estados"], message: erro });
  });

export type CampoCamada = z.infer<typeof camadaSchema>;

/** Localização na via (janela e testemunho). Sentido sempre informado, nunca deduzido do lado. */
const localObjeto = {
  projetoId: guid(),
  rodovia: z.string().trim().min(1, "Informe a rodovia").max(40),
  km: z.number().min(0).max(5000),
  /** LD ou LE; obrigatório no acostamento. */
  lado: lista(LADOS).optional(),
  pavPista: lista(PAV_PISTAS),
  pavTipoPista: lista(PAV_TIPOS_PISTA),
  pavFaixa: lista(PAV_FAIXAS),
  pavSentido: lista(SENTIDOS_PAV),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  observacao: z.string().trim().max(CAMPO_LIMITES.textoLongo).optional(),
};

type ComLocal = { pavFaixa: string; lado?: string | undefined; latitude?: number | undefined; longitude?: number | undefined };
function conferirLocal(v: ComLocal, ctx: z.RefinementCtx) {
  if (v.pavFaixa === "acostamento" && v.lado !== "LD" && v.lado !== "LE") {
    ctx.addIssue({ code: "custom", path: ["lado"], message: "Informe o lado do acostamento (LD ou LE)." });
  }
  if ((v.latitude === undefined) !== (v.longitude === undefined)) {
    ctx.addIssue({ code: "custom", path: ["latitude"], message: "Informe latitude e longitude." });
  }
}

/** O que abre os dois registros. */
const registro = {
  /** Nasce no aparelho: é a chave que impede o registro repetido. */
  sondagemId: guid(),
  /** Quando a pessoa fez o registro, pela hora do aparelho. */
  registradoEm: instante(),
  /** Código dado pelo aparelho. Na janela é o código do registro; no testemunho, o definitivo nasce no servidor. */
  codigoProvisorio: z.string().trim().min(1).max(40),
  ...localObjeto,
};

const camadas = () => z.array(camadaSchema).min(1, "Informe ao menos uma camada").max(CAMPO_LIMITES.camadas);

const janelaDados = z
  .object({
    kind: z.literal("janela_dados"),
    ...registro,
    comprimentoCm: z.number().int().min(1).max(1000),
    larguraCm: z.number().int().min(1).max(1000),
    /** Códigos DNIT 005/2003-TER ou só `sem_defeito`. */
    defeitos: z.array(lista(DEFEITOS_CODIGOS)).min(1, "Informe os defeitos ou \"sem defeito\"").max(CAMPO_LIMITES.defeitos),
    camadas: camadas(),
  })
  .superRefine((v, ctx) => {
    conferirLocal(v, ctx);
    const erro = erroDefeitos(v.defeitos);
    if (erro) ctx.addIssue({ code: "custom", path: ["defeitos"], message: erro });
  });

const testemunhoDados = z
  .object({
    kind: z.literal("testemunho_dados"),
    ...registro,
    /** Código da etiqueta reservada no escritório (migration 0231), já colada na peça. */
    codigoReservado: z.string().trim().min(1).max(40).optional(),
    /** Dados de produção da camada, opcionais (migration 0225). */
    dataCamada: z.iso.date("Data inválida").optional(),
    cargaNotaFiscal: z.string().trim().max(CAMPO_LIMITES.textoCurto).optional(),
    tracoDosagem: z.string().trim().max(CAMPO_LIMITES.textoCurto).optional(),
    camadas: camadas(),
  })
  .superRefine(conferirLocal);

const testemunhoConcluir = z
  .object({
    kind: z.literal("testemunho_concluir"),
    sondagemId: guid(),
    /** Quando o testemunho foi extraído (o banco exige a foto na pista já anexada). */
    extraidoEm: instante(),
    tapadoEm: instante().optional(),
    /** Material do tapamento; vem junto com `tapadoEm`, nunca sozinho. */
    tapamentoMaterial: z.string().trim().min(1).max(CAMPO_LIMITES.textoCurto).optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.tapadoEm === undefined) !== (v.tapamentoMaterial === undefined)) {
      ctx.addIssue({ code: "custom", path: ["tapamentoMaterial"], message: "Informe o tapamento por inteiro: data e material." });
    } else if (v.tapadoEm !== undefined && Date.parse(v.tapadoEm) < Date.parse(v.extraidoEm)) {
      ctx.addIssue({ code: "custom", path: ["tapadoEm"], message: "O tapamento não pode ser antes da extração." });
    }
  });

/** Só tamanho e forma. Nome de campo, faixa de valor e obrigatoriedade são do catálogo de fichas (`lib/domain/ficha_catalogo`). */
const grupo = <T extends z.ZodType>(valor: T) =>
  z.record(z.string().max(60), valor).refine((v) => Object.keys(v).length <= CAMPO_LIMITES.campos, "Campos demais");
const valorSimples = z.union([z.string().max(CAMPO_LIMITES.textoCurto), z.number()]);

const fichaDados = z.object({
  kind: z.literal("ficha_dados"),
  /** Nasce no aparelho e vira o id da ficha: é a chave que impede a ficha repetida. */
  fichaId: guid(),
  registradoEm: instante(),
  /** Código do aparelho; fica no número de registro. O definitivo nasce no servidor. */
  codigoProvisorio: z.string().trim().min(1).max(40),
  obraId: guid(),
  feCode: z.enum(FICHAS_CAMPO),
  projetoDosagemId: guid().optional(),
  equipamentoId: guid().optional(),
  atributos: grupo(valorSimples),
  /** Valor, linhas de registro (furos, caminhões, pontos) ou tabela fixa de leituras. */
  resultadoBruto: grupo(
    z.union([
      valorSimples,
      z.array(grupo(valorSimples)).max(CAMPO_LIMITES.linhas),
      z.object({ values: grupo(grupo(z.number())) }).strict(),
    ]),
  ),
});

export const CAMPO_OP_SCHEMA = z.discriminatedUnion("kind", [janelaDados, testemunhoDados, testemunhoConcluir, fichaDados]);
export type CampoOp = z.infer<typeof CAMPO_OP_SCHEMA>;

/** Campos de `POST /api/movel/foto` (multipart), ao lado do arquivo `foto`. O id nasce no aparelho: reenviar não duplica. */
export const FOTO_CAMPO_SCHEMA = z.object({
  id: guid(),
  sondagemId: guid(),
  tipo: z.enum(["foto", "foto_pista_testemunho", "foto_tapamento"]),
});
export type FotoCampo = z.infer<typeof FOTO_CAMPO_SCHEMA>;
