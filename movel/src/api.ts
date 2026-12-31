/** Chamadas ao site. Toda falha volta como valor, com a frase que a tela mostra. */
import { z } from "zod";
import type { CampoOp, FotoCampo } from "@/lib/campo/protocolo";
import { EntrarSchema, ErroMovelSchema, PacoteSchema, type CodigoErroMovel, type Pacote } from "@/lib/campo/acesso";

/** `rede`: não houve resposta (sem sinal ou demora). Os outros vêm do site. */
export type Falha = { ok: false; codigo: CodigoErroMovel | "rede"; erro: string; esperaS?: number };

/** O que sobe para o servidor: os dados do registro ou uma foto já estampada, no arquivo `uri` do aparelho. */
export type Envio = CampoOp | (FotoCampo & { kind: "foto"; uri: string });

export interface Api {
  entrar(email: string, senha: string): Promise<{ ok: true; token: string } | Falha>;
  pacote(token: string): Promise<{ ok: true; pacote: Pacote } | Falha>;
  enviar(op: Envio, token: string): Promise<Aceito | Falha>;
  sair(token: string): Promise<void>;
}

/** O registro está no servidor. `codigo` é o definitivo, quando a operação cria o registro. */
const AceitoSchema = z.object({ ok: z.literal(true), codigo: z.string().optional(), avisos: z.array(z.string()).default([]) });
export type Aceito = z.infer<typeof AceitoSchema>;

const ESPERA_MS = 30_000;
/** Foto de 1 MB em sinal fraco passa de meio minuto. */
const ESPERA_FOTO_MS = 120_000;
const SEM_REDE: Falha = { ok: false, codigo: "rede", erro: "Sem resposta do sistema. Confira o sinal e tente de novo." };
const RESPOSTA_ESTRANHA: Falha = {
  ok: false,
  codigo: "server_error",
  erro: "O sistema respondeu de um jeito que este aplicativo não entende. Tente de novo; se continuar, atualize o aplicativo.",
};

function corpoDaFoto(foto: Extract<Envio, { kind: "foto" }>): FormData {
  const fd = new FormData();
  for (const campo of ["id", "sondagemId", "tipo"] as const) fd.append(campo, foto[campo]);
  // O React Native lê o arquivo do endereço na hora do envio; o tipo do navegador não conhece essa forma.
  fd.append("foto", { uri: foto.uri, name: `${foto.id}.jpg`, type: "image/jpeg" } as unknown as Blob);
  return fd;
}

export function criarApi(endereco: string, buscar: typeof fetch = fetch): Api {
  async function chamar(rota: string, init: RequestInit, token?: string): Promise<unknown> {
    const corte = new AbortController();
    const arquivo = init.body instanceof FormData;
    const relogio = setTimeout(() => corte.abort(), arquivo ? ESPERA_FOTO_MS : ESPERA_MS);
    let texto: string;
    try {
      const r = await buscar(`${endereco}/api/movel/${rota}`, {
        ...init,
        credentials: "omit",
        signal: corte.signal,
        // Com arquivo, quem escreve o tipo é o próprio envio, com o separador das partes.
        headers: { ...(arquivo ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      texto = await r.text();
    } catch {
      return SEM_REDE;
    } finally {
      clearTimeout(relogio);
    }
    try {
      return JSON.parse(texto);
    } catch {
      return RESPOSTA_ESTRANHA;
    }
  }

  function falhaDe(corpo: unknown): Falha {
    if (corpo === SEM_REDE || corpo === RESPOSTA_ESTRANHA) return corpo as Falha;
    const e = ErroMovelSchema.safeParse(corpo);
    if (!e.success) return RESPOSTA_ESTRANHA;
    return { ok: false, codigo: e.data.code as CodigoErroMovel, erro: e.data.error, ...(e.data.esperaS ? { esperaS: e.data.esperaS } : {}) };
  }

  return {
    async entrar(email, senha) {
      const corpo = await chamar("entrar", { method: "POST", body: JSON.stringify({ email, senha }) });
      const r = EntrarSchema.safeParse(corpo);
      return r.success ? { ok: true, token: r.data.token } : falhaDe(corpo);
    },
    async pacote(token) {
      const corpo = await chamar("pacote", { method: "GET" }, token);
      const r = PacoteSchema.safeParse(corpo);
      return r.success ? { ok: true, pacote: r.data } : falhaDe(corpo);
    },
    async enviar(op, token) {
      const corpo =
        op.kind === "foto"
          ? await chamar("foto", { method: "POST", body: corpoDaFoto(op) }, token)
          : await chamar("sync", { method: "POST", body: JSON.stringify(op) }, token);
      const r = AceitoSchema.safeParse(corpo);
      return r.success ? r.data : falhaDe(corpo);
    },
    async sair(token) {
      await chamar("sair", { method: "POST" }, token);
    },
  };
}
