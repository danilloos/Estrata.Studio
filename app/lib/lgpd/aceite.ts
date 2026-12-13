import "server-only";

import { redirect } from "next/navigation";
import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";
import { createServerClient } from "@/lib/supabase-server";
import { operadorConfigurado } from "@/lib/instalacao/servidor";
import { TERMOS_VERSAO } from "./termos";

/**
 * Grava o aceite da política vigente DO CLIENTE do usuário, com a declaração de 18+ (T-259, T-269; tabela
 * `aceite_termos`, 0146/0148). O operador guarda o registro: cliente, versão da política do cliente
 * (0 = modelo padrão) e versão dos textos do operador. Conexão do dono: ninguém logado escreve nessa tabela.
 * Idempotente (usuário + cliente + versão da política). Quem chama já validou as caixas com `AceiteSchema`.
 * Devolve false se o usuário não tem linha em `app_user` ou se a instalação não identifica o operador dos
 * dados (sem operador não há texto legal a aceitar: nunca se grava aceite de texto que não existe).
 */
export async function gravarAceiteTermos(userId: string): Promise<boolean> {
  if (!operadorConfigurado()) {
    logger.error("[lgpd] gravarAceiteTermos recusado: operador não configurado (variáveis INSTALACAO_*)");
    return false;
  }
  try {
    const rows = await adminSql()`
      insert into public.aceite_termos (tenant_id, user_id, versao, politica_versao, maior_18)
      select u.tenant_id, u.id, ${TERMOS_VERSAO},
             coalesce((select max(p.versao) from public.tenant_politica_privacidade p where p.tenant_id = u.tenant_id), 0),
             true
        from public.app_user u where u.id = ${userId}
      on conflict (user_id, tenant_id, politica_versao) do update set versao = excluded.versao
      returning id`;
    return rows.length > 0;
  } catch (err) {
    logger.error({ err }, "[lgpd] gravarAceiteTermos");
    return false;
  }
}

/**
 * O usuário aceitou a política vigente do cliente dele? Uma chamada ao banco (`usuario_aceitou_politica_vigente`,
 * 0148). Falha de leitura (ex.: migration ainda não aplicada) NÃO tranca o app: devolve true e registra o aviso.
 */
export async function usuarioAceitouVigente(_userId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("usuario_aceitou_politica_vigente");
  if (error) {
    logger.warn({ err: error }, "[lgpd] usuarioAceitouVigente: leitura falhou; sem trava");
    return true;
  }
  return data === true;
}

/**
 * Trava das áreas logadas (operação, obras, admin): sem aceite da política vigente do cliente, a tela
 * `/aceite` vem antes. O Master da plataforma não aceita política de cliente (ele é o operador).
 */
export async function exigirAceiteVigente(userId: string, isPlatformAdmin: boolean | undefined): Promise<void> {
  if (isPlatformAdmin) return;
  if (!(await usuarioAceitouVigente(userId))) redirect("/aceite");
}
