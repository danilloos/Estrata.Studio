-- 0189_foto_aplicacao_autor: o APONTADOR e o FISCAL DA USINA anexam fotos de campo SÓ nas aplicações que eles mesmos
-- registraram (decisão do dono). Quem escreve na obra (administrador do cliente, owner, admin, gestor, operador)
-- segue anexando em qualquer aplicação da obra.
--
-- Caminho real da foto (levantado no código): a action grava no armazenamento de arquivos (bucket `campo-fotos`) e
-- insere uma linha em `anexo` (tabela de anexos, `entidade_tipo = 'aplicacao'`, `entidade_id` = aplicação).
--   * Armazenamento: as políticas do bucket só pedem o cliente (primeira pasta do caminho = cliente) e já deixam
--     qualquer membro enviar e ler. Nada a mudar ali.
--   * Ler (e ver a foto por URL assinada): `anexo_select` deixa todo membro da obra ler as linhas; já é assim. Nada a mudar.
--   * Inserir em `anexo`: a política restritiva `leitor_sem_escrita_ins` pede `pode_escrever_obra_ids()` e barrava os
--     dois papéis. Esta migration troca SÓ essa política, e SÓ o INSERT, somando UMA ramificação estreita:
--       entidade_tipo = 'aplicacao', autor da linha = quem está logado, e a aplicação existe, é do mesmo cliente e da
--       mesma obra da linha, foi criada (criado_por) por quem está logado e quem está logado pode registrar aplicação
--       na obra (`pode_registrar_aplicacao_obra_ids`, 0187; leitor fica de fora).
--   * Apagar e alterar foto: políticas restritivas de UPDATE e DELETE intactas (só quem escreve na obra, e o DELETE
--     ainda exige autor, gestor ou administrador). Apontador e fiscal NÃO apagam nem alteram foto, nem a própria.
--   * Ler relatório, ficha, ensaio e fator: nada muda.
--
-- Funções (padrão `pode_apontar`: security definer, search_path fixo, só `authenticated` executa):
--   anexo_aplicacao_propria(aplicação, obra): o registro é de quem chama, nesta obra, e quem chama registra aplicação nela.
--   pode_anexar_foto_aplicacao(aplicação): quem escreve na obra do registro OU o autor do registro (a função usada pelo
--     painel de fotos e pela action, `podeAnexarFotoAplicacao` em app/lib/auth.ts).
--
-- Sem internet: a foto NÃO entra na fila (decisão antiga: o arquivo só sobe online, em /aplicacoes/<id>); a regra nova
-- vale quando a pessoa sobe a foto, já com internet, pela mesma action e pela mesma política.
-- Limites de tamanho (8 MB), de tipo (conteúdo real, JPEG/PNG...) e de bucket são da action e valem igual para todos.
-- Nada é apagado nem alterado.

create or replace function public.anexo_aplicacao_propria(p_aplicacao uuid, p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
    select 1
      from public.aplicacao_cbuq a
     where a.id = p_aplicacao
       and a.obra_id = p_obra
       and a.tenant_id = (select public.current_tenant_id())
       and a.excluido_em is null
       and a.criado_por = (select auth.uid())
       and a.obra_id in (select public.pode_registrar_aplicacao_obra_ids())
  )
$$;

create or replace function public.pode_anexar_foto_aplicacao(p_aplicacao uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
    select 1
      from public.aplicacao_cbuq a
     where a.id = p_aplicacao
       and a.tenant_id = (select public.current_tenant_id())
       and a.excluido_em is null
       and (
         a.obra_id in (select public.pode_escrever_obra_ids())
         or public.anexo_aplicacao_propria(a.id, a.obra_id)
       )
  )
$$;

revoke all on function public.anexo_aplicacao_propria(uuid, uuid) from public, anon;
revoke all on function public.pode_anexar_foto_aplicacao(uuid) from public, anon;
grant execute on function public.anexo_aplicacao_propria(uuid, uuid) to authenticated;
grant execute on function public.pode_anexar_foto_aplicacao(uuid) to authenticated;

alter policy leitor_sem_escrita_ins on public.anexo
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
    or (
      entidade_tipo = 'aplicacao'
      and criado_por = (select auth.uid())
      and public.anexo_aplicacao_propria(entidade_id, obra_id)
    )
  );
