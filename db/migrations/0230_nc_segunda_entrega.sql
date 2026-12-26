-- 0230_nc_segunda_entrega: cancelar NC exige uma segunda pessoa; NC automática ganha responsável e prazo próprios; voltar etapa
-- exige motivo; a marca dos valores medidos da ficha passa a cobrir o cabeçalho.
--
-- Regras (decisões do dono):
--   1. TODO cancelamento de NC passa por um pedido que OUTRA pessoa confere: outro gestor da obra ou o administrador do cliente,
--      nunca quem pediu. Sem outra pessoa, a NC fica aberta. Categoria fechada (erro de digitação, duplicada, ensaio inválido,
--      limite errado), motivo escrito e evidência (texto que diz onde está a prova; sem envio de arquivo nesta entrega).
--      "Duplicada" diz qual NC ela duplica (outra NC da mesma obra, não cancelada).
--   2. A NC automática (nascida de ficha reprovada) ganha responsável: o gestor que reprovou a ficha; se quem reprovou não é gestor
--      da obra, o gestor mais antigo da concessão da obra; sem gestor, o administrador mais antigo do cliente; sem nenhum, fica vazio.
--   3. Prazo da NC automática: dias corridos, por cliente (padrão 7, de 1 a 90), contados da data de São Paulo. O prazo segue correndo
--      enquanto há pedido de cancelamento em conferência (nada nele mexe na data). NC manual e NC de usina/descarga mantêm os 15 dias.
--   4. NC encerrada ou cancelada nunca muda de etapa (já valia; o gatilho segue assim).
--   5. Voltar a NC de etapa exige motivo escrito, gravado em histórico próprio (quem, quando, de onde, para onde, por quê).
--   6. Correção: depois de uma NC CANCELADA, mudar só um número do cabeçalho da ficha (coluna `atributos`: fck de projeto, densidade
--      máxima de referência, temperatura...) e reprovar de novo não abria outra NC, porque `ficha_medidas_hash` só olhava `resultado_bruto`.
--
-- O que muda:
--   1. `tenant.prazo_nc_automatica_dias` (1 a 90, padrão 7). Só o administrador do cliente altera (política `tenant_update` da 0001).
--   2. Tabela `nc_cancelamento_pedido`: um registro por pedido; só se acrescenta e a decisão grava uma vez (gatilho recusa reescrever
--      pedido decidido e recusa apagar). Nenhum papel do aplicativo escreve nela: só as funções `nc_cancelamento_pedir`,
--      `nc_cancelamento_decidir` e `nc_cancelamento_retirar` (SECURITY DEFINER, caminho de busca fixo, fechadas para `public` e `anon`).
--      No máximo um pedido em conferência por NC (índice único parcial). Chave composta mantém cliente e obra iguais aos da NC.
--   3. Tabela `tarefa_nc_retorno`: histórico de quem voltou a NC de etapa. Só o gatilho de etapa grava.
--   4. `tarefa_nc.motivo_retorno` (coluna de rascunho: o aplicativo grava o motivo e depois move; o gatilho copia para o histórico e
--      limpa). `tarefa_nc.ficha_medidas_hash_v2`: marca nova (resultado_bruto + valores numéricos de `atributos`).
--   5. `tarefa_nc_antes_update`: só aceita `cancelada` com pedido aceito cuja decisão é de pessoa diferente de quem pediu (vale para
--      qualquer usuário, administrador inclusive, e para a conexão do dono); recusa encerrar com pedido em conferência; recusa voltar
--      etapa sem motivo. `tarefa_nc_depois_update_pedidos` fecha como "retirado pelo sistema" o pedido que sobrar em NC que terminou
--      ou foi excluída. `tarefa_nc_antes_insert` e `tarefa_nc_depois_insert`: prazo e responsável da NC nascida de ficha.
--   6. `ficha_medidas_hash_v2` e `nc_ficha_mudou_desde_cancelamento`: a marca antiga (`ficha_medidas_hash`) continua como era e continua
--      gravada ao cancelar; as marcas gravadas antes desta migration (só a antiga) são comparadas com a fórmula antiga, então nenhuma
--      NC cancelada antiga passa a parecer "mudada" por acidente.
--   7. `nc_outros_decisores(NC)`: quantas pessoas, além de quem pediu, poderiam conferir (a tela avisa quando é zero).
--
-- Limites conhecidos:
--   * Cancelamento feito antes desta migration não tem pedido (histórico fica como estava). A partir dela, nenhum caminho cancela sem pedido.
--   * Quem reprovou a ficha é `tarefa.criado_por` da NC (quem executou a reprovação no aplicativo). "Gestor" aqui é membro da concessão
--     da obra com papel gestor, admin ou owner (a regra de `user_is_gestor_for_obra`); administrador do cliente sem esse vínculo só entra
--     no último degrau.
--   * Motivo de voltar etapa: se alguém grava `motivo_retorno` e não move, o texto fica até o próximo movimento da NC.
--   * A NC que tem pedido não se apaga de verdade (a chave composta recusa); a exclusão do aplicativo é lógica.
--   * Pedidos e retornos só se apagam junto com o cliente ou a obra (cascata).
-- Janela entre banco e aplicativo (migration aplicada antes do deploy): o aplicativo antigo não cancela (o gatilho recusa com a frase do
-- banco) e não volta etapa (pede motivo); todo o resto funciona. Aplicativo novo antes do banco: não cancela, não volta etapa e não mostra
-- pedidos; o quadro e o resto seguem.
-- Desfazer: apagar os gatilhos `trg_nc_pedido_*`, `trg_nc_retorno_*`, `trg_tarefa_nc_depois_update_pedidos`, as funções novas
-- (`nc_*`, `ficha_medidas_hash_v2`), as duas tabelas, as colunas `motivo_retorno` e `ficha_medidas_hash_v2` de `tarefa_nc`, a coluna
-- `tenant.prazo_nc_automatica_dias`, e restaurar `tarefa_nc_antes_insert`, `tarefa_nc_depois_insert`, `tarefa_nc_antes_update`
-- e `tarefa_nc_dados_antes_update` como na 0229.
-- Teste: C1388 em diante de db/tests/rls_isolation_test.sql e db/tests/nc_segunda_entrega_test.sh.

-- 1. Prazo da NC automática por cliente.
alter table public.tenant
  add column prazo_nc_automatica_dias integer not null default 7;
alter table public.tenant
  add constraint tenant_prazo_nc_automatica_dias_range check (prazo_nc_automatica_dias between 1 and 90);
comment on column public.tenant.prazo_nc_automatica_dias is
  'Dias corridos, a partir da data de São Paulo, para tratar a NC aberta automaticamente por ficha reprovada. Padrão 7, de 1 a 90. Sem norma por trás: é regra do cliente. 0230.';
grant update (prazo_nc_automatica_dias) on table public.tenant to authenticated;

-- 2. Colunas novas de `tarefa_nc`.
alter table public.tarefa_nc
  add column motivo_retorno text,
  add column ficha_medidas_hash_v2 text;
alter table public.tarefa_nc
  add constraint tarefa_nc_motivo_retorno_tamanho check (char_length(motivo_retorno) <= 2000);
comment on column public.tarefa_nc.motivo_retorno is
  'Motivo de voltar a NC de etapa: o aplicativo grava e move; o gatilho de etapa copia para tarefa_nc_retorno e limpa.';
comment on column public.tarefa_nc.ficha_medidas_hash_v2 is
  'Marca nova dos valores medidos da ficha ao cancelar (resultado_bruto + números de atributos). Nula nas canceladas de antes da 0230: essas comparam com ficha_medidas_hash (fórmula antiga).';
grant select (motivo_retorno, ficha_medidas_hash_v2) on table public.tarefa_nc to authenticated;
grant update (motivo_retorno) on table public.tarefa_nc to authenticated;

-- 3. Pedidos de cancelamento (só acréscimo; a decisão grava uma vez).
create table public.nc_cancelamento_pedido (
    id uuid primary key default gen_random_uuid(),
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid not null references public.obra(id) on delete cascade,
    tarefa_id uuid not null,
    categoria text not null,
    motivo text not null,
    evidencia text not null,
    nc_duplicada_id uuid,
    solicitado_por uuid references public.app_user(id) on delete set null,
    solicitado_em timestamp with time zone not null default now(),
    decisao text not null default 'pendente',
    decidido_por uuid references public.app_user(id) on delete set null,
    decidido_em timestamp with time zone,
    nota_decisao text,
    constraint nc_pedido_tarefa_fk foreign key (tarefa_id, tenant_id, obra_id) references public.tarefa (id, tenant_id, obra_id),
    constraint nc_pedido_duplicada_fk foreign key (nc_duplicada_id, tenant_id, obra_id) references public.tarefa (id, tenant_id, obra_id),
    constraint nc_pedido_categoria_check check (categoria = any (array['erro_digitacao', 'duplicada', 'ensaio_invalido', 'limite_errado'])),
    constraint nc_pedido_decisao_check check (decisao = any (array['pendente', 'aceito', 'recusado', 'retirado'])),
    constraint nc_pedido_duplicada_check check ((categoria = 'duplicada') = (nc_duplicada_id is not null)),
    constraint nc_pedido_duplicada_propria_check check (nc_duplicada_id is distinct from tarefa_id),
    constraint nc_pedido_motivo_check check (length(btrim(motivo)) > 0 and char_length(motivo) <= 2000),
    constraint nc_pedido_evidencia_check check (length(btrim(evidencia)) > 0 and char_length(evidencia) <= 2000),
    constraint nc_pedido_nota_check check (char_length(nota_decisao) <= 2000),
    constraint nc_pedido_decisao_coerente_check check (
      (decisao = 'pendente' and decidido_em is null and decidido_por is null)
      -- decidido_por pode virar nulo depois, quando o usuário é apagado (chave estrangeira, on delete set null); na hora de decidir o
      -- gatilho `nc_pedido_antes_update` exige decidido_por preenchido e diferente de quem pediu.
      or (decisao in ('aceito', 'recusado') and decidido_em is not null and decidido_por <> solicitado_por)
      or (decisao = 'retirado' and decidido_em is not null)
    )
);
create unique index ux_nc_pedido_pendente on public.nc_cancelamento_pedido (tarefa_id) where decisao = 'pendente';
create index ix_nc_pedido_tarefa on public.nc_cancelamento_pedido (tarefa_id, solicitado_em);
create index ix_nc_pedido_obra on public.nc_cancelamento_pedido (obra_id) where decisao = 'pendente';
comment on table public.nc_cancelamento_pedido is
  'Pedido de cancelamento de NC: só se acrescenta. Quem pede e quem decide são pessoas diferentes (decisao aceito/recusado exige decidido_por <> solicitado_por). Escrita só pelas funções nc_cancelamento_*. 0230.';

-- 4. Histórico de NC que voltou de etapa (só o gatilho de etapa grava).
create table public.tarefa_nc_retorno (
    id uuid primary key default gen_random_uuid(),
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid not null references public.obra(id) on delete cascade,
    tarefa_id uuid not null,
    de_etapa text not null,
    para_etapa text not null,
    motivo text not null,
    feito_por uuid references public.app_user(id) on delete set null,
    feito_em timestamp with time zone not null default now(),
    constraint nc_retorno_tarefa_fk foreign key (tarefa_id, tenant_id, obra_id) references public.tarefa (id, tenant_id, obra_id),
    constraint nc_retorno_etapas_check check (
      de_etapa = any (array['disposicao', 'analise_causa', 'acao_corretiva', 'verificacao_eficacia'])
      and para_etapa = any (array['aberta', 'disposicao', 'analise_causa', 'acao_corretiva'])),
    constraint nc_retorno_motivo_check check (length(btrim(motivo)) > 0 and char_length(motivo) <= 2000)
);
create index ix_nc_retorno_tarefa on public.tarefa_nc_retorno (tarefa_id, feito_em);
comment on table public.tarefa_nc_retorno is
  'Cada vez que uma NC volta de etapa: quem, quando, de onde, para onde e o motivo. Só se acrescenta. 0230.';

-- Imutabilidade: pedido decidido não se reescreve; os campos do pedido nunca mudam; nada se apaga (a cascata do cliente ou da obra passa).
create function public.nc_pedido_antes_update() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  -- Única mudança aceita em pedido já gravado, decidido ou não: a chave estrangeira zera a pessoa apagada (solicitado_por ou decidido_por)
  -- e nada mais muda. Só vale vindo do gatilho da chave estrangeira (profundidade ≥ 2); à mão, zerar a pessoa segue recusado.
  if pg_trigger_depth() >= 2
     and ((new.solicitado_por is null and old.solicitado_por is not null) or (new.decidido_por is null and old.decidido_por is not null))
     and (new.solicitado_por is null or new.solicitado_por is not distinct from old.solicitado_por)
     and (new.decidido_por is null or new.decidido_por is not distinct from old.decidido_por)
     and (new.id, new.tenant_id, new.obra_id, new.tarefa_id, new.categoria, new.motivo, new.evidencia, new.nc_duplicada_id, new.solicitado_em,
          new.decisao, new.decidido_em, new.nota_decisao)
         is not distinct from
         (old.id, old.tenant_id, old.obra_id, old.tarefa_id, old.categoria, old.motivo, old.evidencia, old.nc_duplicada_id, old.solicitado_em,
          old.decisao, old.decidido_em, old.nota_decisao) then
    return new;
  end if;
  if old.decisao <> 'pendente' then
    raise exception 'Pedido de cancelamento já decidido não se altera.' using errcode = '23514';
  end if;
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id or new.obra_id is distinct from old.obra_id
     or new.tarefa_id is distinct from old.tarefa_id or new.categoria is distinct from old.categoria
     or new.motivo is distinct from old.motivo or new.evidencia is distinct from old.evidencia
     or new.nc_duplicada_id is distinct from old.nc_duplicada_id or new.solicitado_por is distinct from old.solicitado_por
     or new.solicitado_em is distinct from old.solicitado_em then
    raise exception 'Os dados do pedido de cancelamento não se alteram.' using errcode = '23514';
  end if;
  -- Decidir (aceitar ou recusar) exige quem decide gravado e diferente de quem pediu: vale para qualquer caminho, inclusive a conexão do dono.
  if new.decisao in ('aceito', 'recusado') and (new.decidido_por is null or new.decidido_por is not distinct from old.solicitado_por) then
    raise exception 'Quem pediu o cancelamento não o confirma: outra pessoa precisa conferir.' using errcode = '23514';
  end if;
  return new;
end $$;
create function public.nc_so_acrescenta() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() >= 2 then
    return old;
  end if;
  -- Usuário apagado: a chave estrangeira zera `feito_por` (e só ele); à mão segue recusado.
  if tg_op = 'UPDATE' then
    if pg_trigger_depth() >= 2 and new.feito_por is null and old.feito_por is not null
       and (new.id, new.tenant_id, new.obra_id, new.tarefa_id, new.de_etapa, new.para_etapa, new.motivo, new.feito_em)
           is not distinct from
           (old.id, old.tenant_id, old.obra_id, old.tarefa_id, old.de_etapa, old.para_etapa, old.motivo, old.feito_em) then
      return new;
    end if;
  end if;
  raise exception 'Histórico de NC só se acrescenta: não se altera nem se apaga.' using errcode = '23514';
end $$;
revoke all on function public.nc_pedido_antes_update() from public, anon, authenticated;
revoke all on function public.nc_so_acrescenta() from public, anon, authenticated;
create trigger trg_nc_pedido_antes_update before update on public.nc_cancelamento_pedido
  for each row execute function public.nc_pedido_antes_update();
create trigger trg_nc_pedido_antes_delete before delete on public.nc_cancelamento_pedido
  for each row execute function public.nc_so_acrescenta();
create trigger trg_nc_retorno_antes_update before update or delete on public.tarefa_nc_retorno
  for each row execute function public.nc_so_acrescenta();

-- Leitura: quem vê o quadro de NC na obra (mesma regra de `tarefa_nc`). Escrita: nenhuma (sem GRANT e sem política de escrita).
alter table public.nc_cancelamento_pedido enable row level security;
alter table public.tarefa_nc_retorno enable row level security;
create policy nc_pedido_select on public.nc_cancelamento_pedido for select
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy so_quem_ve_relatorios on public.nc_cancelamento_pedido as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));
create policy laboratorio_sem_leitura on public.nc_cancelamento_pedido as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy nc_retorno_select on public.tarefa_nc_retorno for select
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy so_quem_ve_relatorios on public.tarefa_nc_retorno as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));
create policy laboratorio_sem_leitura on public.tarefa_nc_retorno as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
-- Travas de papel que só lê (0112): sem GRANT de escrita nunca são exercidas; ficam para que um GRANT futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.nc_cancelamento_pedido as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.nc_cancelamento_pedido as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.nc_cancelamento_pedido as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_ins on public.tarefa_nc_retorno as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.tarefa_nc_retorno as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.tarefa_nc_retorno as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));
revoke all on table public.nc_cancelamento_pedido from public, anon, authenticated;
revoke all on table public.tarefa_nc_retorno from public, anon, authenticated;
grant select on table public.nc_cancelamento_pedido to authenticated;
grant select on table public.tarefa_nc_retorno to authenticated;
grant all on table public.nc_cancelamento_pedido to service_role;
grant all on table public.tarefa_nc_retorno to service_role;

-- 5. Marca dos valores medidos, versão 2: resultado_bruto (a fórmula antiga, intacta) + valores numéricos de `atributos`.
create function public.ficha_medidas_hash_v2(p_ficha text) returns text
    language sql stable security invoker
    set search_path to 'public'
    as $$
  select case when public.ficha_medidas_hash(p_ficha) is null then null
         else md5(public.ficha_medidas_hash(p_ficha) || ':' || coalesce((
           select jsonb_object_agg(e.key,
                    to_jsonb(trim_scale(replace(btrim(e.value #>> '{}'), ',', '.')::numeric)))
             from jsonb_each(case when jsonb_typeof(f.atributos) = 'object' then f.atributos else '{}'::jsonb end) e
            where jsonb_typeof(e.value) in ('number', 'string')
              and btrim(e.value #>> '{}') ~ '^-?[0-9]+([.,][0-9]+)?$'), '{}'::jsonb)::text) end
    from public.ficha_en_saio f
   where f.id::text = p_ficha
$$;
revoke all on function public.ficha_medidas_hash_v2(text) from public, anon;
grant execute on function public.ficha_medidas_hash_v2(text) to authenticated;

-- A ficha da NC cancelada mudou desde o cancelamento? Marca nova quando existe; marca antiga (fórmula antiga) quando só ela existe;
-- sem marca ou sem ver a ficha: mudou (deixar um problema sem tratamento é pior que uma NC a mais).
create function public.nc_ficha_mudou_desde_cancelamento(p_nc uuid) returns boolean
    language plpgsql stable security invoker
    set search_path to 'public'
    as $$
declare
  r record;
  v_atual text;
begin
  select n.ficha_medidas_hash as h1, n.ficha_medidas_hash_v2 as h2, t.origem_id
    into r
    from public.tarefa_nc n join public.tarefa t on t.id = n.tarefa_id
   where n.tarefa_id = p_nc;
  if not found or r.origem_id is null then
    return true;
  end if;
  if r.h2 is not null then
    v_atual := public.ficha_medidas_hash_v2(r.origem_id);
    return v_atual is null or v_atual <> r.h2;
  end if;
  if r.h1 is not null then
    v_atual := public.ficha_medidas_hash(r.origem_id);
    return v_atual is null or v_atual <> r.h1;
  end if;
  return true;
end $$;
revoke all on function public.nc_ficha_mudou_desde_cancelamento(uuid) from public, anon;
grant execute on function public.nc_ficha_mudou_desde_cancelamento(uuid) to authenticated;

-- 6. NC nascida de ficha: a origem aponta uma ficha do mesmo cliente e obra (a NC de usina e de descarga tem origem própria).
create function public.nc_origem_e_ficha(p_tenant uuid, p_obra uuid, p_origem text) returns boolean
    language plpgsql stable security definer
    set search_path to ''
    as $$
begin
  if p_origem is null or p_origem !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;
  return exists (select 1 from public.ficha_en_saio f
                  where f.id = p_origem::uuid and f.tenant_id = p_tenant and f.obra_id = p_obra);
end $$;

-- Quem consegue entrar no sistema: o mesmo critério de `exigir_outro_administrador_que_entra` (0195, por `administrador_pode_entrar`, 0194):
-- conta de login existe, não está bloqueada e já tem acesso (senha ou sessão); convite pendente e conta bloqueada não contam.
-- Diferença de propósito: com o esquema de login ausente ou ilegível, a 0195 recusa (55000); aqui a pessoa conta (comportamento de antes),
-- para a falta do serviço de login nunca impedir o nascimento de uma NC nem esconder quem confere o cancelamento.
create function public.nc_pessoa_pode_entrar(p_id uuid) returns boolean
    language plpgsql stable security definer
    set search_path to 'public'
    as $$
begin
  if to_regclass('neon_auth."user"') is null or to_regclass('neon_auth.account') is null or to_regclass('neon_auth.session') is null then
    return true;
  end if;
  begin
    return public.administrador_pode_entrar(p_id);
  exception when undefined_table or undefined_column or insufficient_privilege then
    return true;
  end;
end $$;
revoke all on function public.nc_pessoa_pode_entrar(uuid) from public, anon, authenticated;

-- Responsável da NC automática: quem reprovou, se é gestor da obra; senão o gestor mais antigo da concessão da obra
-- (vínculo mais antigo, empate por id do usuário); senão o administrador mais antigo do cliente; senão ninguém.
-- Só entram pessoas ativas que conseguem entrar (`nc_pessoa_pode_entrar`).
create function public.nc_responsavel_automatico(p_tenant uuid, p_obra uuid, p_quem_reprovou uuid) returns uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select coalesce(
    (select pm.user_id
       from public.obra o
       join public.projeto_membership pm on pm.projeto_id = o.projeto_id
       join public.app_user u on u.id = pm.user_id and u.tenant_id = p_tenant and u.cancelada_em is null
      where o.id = p_obra and pm.user_id = p_quem_reprovou and pm.role in ('gestor', 'admin', 'owner')
        and public.nc_pessoa_pode_entrar(pm.user_id)),
    (select pm.user_id
       from public.obra o
       join public.projeto_membership pm on pm.projeto_id = o.projeto_id
       join public.app_user u on u.id = pm.user_id and u.tenant_id = p_tenant and u.cancelada_em is null
      where o.id = p_obra and pm.role in ('gestor', 'admin', 'owner')
        and public.nc_pessoa_pode_entrar(pm.user_id)
      order by pm.criado_em, pm.user_id
      limit 1),
    (select u.id from public.app_user u
      where u.tenant_id = p_tenant and u.is_tenant_admin and u.cancelada_em is null
        and public.nc_pessoa_pode_entrar(u.id)
      order by u.criado_em, u.id
      limit 1))
$$;
revoke all on function public.nc_origem_e_ficha(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.nc_responsavel_automatico(uuid, uuid, uuid) from public, anon, authenticated;

-- 7. Prazo: NC de ficha usa o prazo do cliente; as demais seguem nos 15 dias de sempre.
create or replace function public.tarefa_nc_antes_insert() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_dias integer := 15;
begin
  new.etapa_nc := 'aberta';
  new.status := 'aberta';
  if new.data_fim_planejada is null then
    if public.nc_origem_e_ficha(new.tenant_id, new.obra_id, new.origem_id) then
      select t.prazo_nc_automatica_dias into v_dias from public.tenant t where t.id = new.tenant_id;
      v_dias := coalesce(v_dias, 7);
    end if;
    new.data_fim_planejada := (now() at time zone 'America/Sao_Paulo')::date + v_dias;
  end if;
  return new;
end
$$;

-- 8. A NC nova liga-se à anterior (igual à 0229) e, se nasceu de ficha, ganha o responsável.
create or replace function public.tarefa_nc_depois_insert() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_anterior uuid;
  v_resp uuid;
begin
  if new.origem_id is not null then
    select t.id into v_anterior
      from public.tarefa t
     where t.tenant_id = new.tenant_id and t.obra_id = new.obra_id
       and t.origem_tipo = 'nc' and t.origem_id = new.origem_id
       and t.id <> new.id and t.excluido_em is null
       and t.etapa_nc in ('encerrada', 'cancelada')
     order by t.criado_em desc, t.id desc
     limit 1;
  end if;
  insert into public.tarefa_nc (tarefa_id, tenant_id, obra_id, origem_nc, nc_anterior_id)
  values (new.id, new.tenant_id, new.obra_id,
          case when new.origem_id is not null then 'ficha_reprovada' else 'outra' end,
          v_anterior)
  on conflict (tarefa_id) do nothing;
  if public.nc_origem_e_ficha(new.tenant_id, new.obra_id, new.origem_id) then
    v_resp := public.nc_responsavel_automatico(new.tenant_id, new.obra_id, new.criado_por);
    if v_resp is not null then
      insert into public.tarefa_atribuicao (tarefa_id, user_id, tenant_id, papel, atribuido_por)
      values (new.id, v_resp, new.tenant_id, 'responsavel', new.criado_por)
      on conflict (tarefa_id, user_id) do nothing;
    end if;
  end if;
  return new;
end
$$;

-- 9. Quem escreve os campos de tratamento: agora também o motivo de voltar etapa (igual à 0001 no resto).
create or replace function public.tarefa_nc_dados_antes_update() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid   uuid := auth.uid();
  v_etapa text;
begin
  if new.tarefa_id is distinct from old.tarefa_id
     or new.tenant_id is distinct from old.tenant_id
     or new.obra_id is distinct from old.obra_id
     or new.migrada is distinct from old.migrada then
    raise exception 'Campo da NC não pode ser alterado.' using errcode = '42501';
  end if;
  -- verificado_* só pelo trigger de encerramento (aninhado, profundidade ≥ 2).
  if (new.verificado_por is distinct from old.verificado_por
      or new.verificado_em is distinct from old.verificado_em)
     and pg_trigger_depth() < 2 then
    raise exception 'A verificação é gravada ao encerrar a NC.' using errcode = '42501';
  end if;

  if v_uid is not null then
    -- Quem não move (ex.: o criador) só mexe em origem e referência.
    if (new.disposicao is distinct from old.disposicao
        or new.disposicao_justificativa is distinct from old.disposicao_justificativa
        or new.causa_raiz is distinct from old.causa_raiz
        or new.acao_corretiva is distinct from old.acao_corretiva
        or new.evidencia_eficacia is distinct from old.evidencia_eficacia
        or new.motivo_cancelamento is distinct from old.motivo_cancelamento
        or new.motivo_retorno is distinct from old.motivo_retorno)
       and not public.pode_mover_nc(new.tarefa_id) then
      raise exception 'Só o responsável pela NC, o gestor da obra ou o admin registram o tratamento.'
        using errcode = '42501';
    end if;
  end if;

  select t.etapa_nc into v_etapa from public.tarefa t where t.id = new.tarefa_id;
  if v_etapa in ('encerrada','cancelada') and pg_trigger_depth() < 2 then
    raise exception 'NC % não pode mais ser alterada.', v_etapa using errcode = '23514';
  end if;

  if new.disposicao is distinct from old.disposicao then
    new.disposicao_por := v_uid;
    new.disposicao_em := now();
  end if;
  new.atualizado_em := now();
  return new;
end
$$;

-- 10. Etapa: cancelar só com pedido aceito por outra pessoa; encerrar não com pedido em conferência; voltar só com motivo.
create or replace function public.tarefa_nc_antes_update() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid   uuid := auth.uid();
  v_seq   constant text[] := array['aberta','disposicao','analise_causa','acao_corretiva','verificacao_eficacia','encerrada'];
  v_de    int;
  v_para  int;
  v_ok    boolean;
  v_hash  text;
  v_hash2 text;
  nc      public.tarefa_nc%rowtype;
begin
  if new.etapa_nc is not distinct from old.etapa_nc then
    -- Fora do fluxo de etapa o status não se mexe à mão (ficaria fora da etapa).
    if new.status is distinct from old.status then
      raise exception 'O status da NC segue a etapa: mude a etapa, não o status.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if old.etapa_nc in ('encerrada','cancelada') then
    raise exception 'NC % não pode mais ser movida.', old.etapa_nc using errcode = '23514';
  end if;
  v_de   := array_position(v_seq, old.etapa_nc);
  v_para := array_position(v_seq, new.etapa_nc);
  v_ok := case
    when new.etapa_nc = 'cancelada' then true
    when v_para is null then false
    else v_para = v_de + 1 or v_para < v_de end;
  if not v_ok then
    raise exception 'Movimento de etapa não permitido (% → %).', old.etapa_nc, new.etapa_nc
      using errcode = '23514';
  end if;

  if v_uid is not null and not public.pode_mover_nc(new.id) then
    raise exception 'Só o responsável pela NC, o gestor da obra ou o admin movem a NC.'
      using errcode = '42501';
  end if;

  select * into nc from public.tarefa_nc where tarefa_id = new.id for update;
  if not found then
    raise exception 'NC sem registro de tratamento.' using errcode = '23514';
  end if;

  if new.etapa_nc = 'cancelada' then
    if v_uid is not null and not public.pode_gerir_nc(new.obra_id) then
      raise exception 'Só o gestor da obra ou o admin cancelam a NC.' using errcode = '42501';
    end if;
    -- Nenhum caminho cancela sem pedido: vale para o administrador e para a conexão do dono.
    if not exists (select 1 from public.nc_cancelamento_pedido p
                    where p.tarefa_id = new.id and p.decisao = 'aceito'
                      and p.decidido_por is not null and p.decidido_por is distinct from p.solicitado_por) then
      raise exception 'A NC só é cancelada por pedido de cancelamento que outra pessoa confirmou.'
        using errcode = '23514';
    end if;
    if length(btrim(coalesce(nc.motivo_cancelamento, ''))) = 0 then
      raise exception 'Informe o motivo do cancelamento.' using errcode = '23514';
    end if;
    -- Marcas dos valores medidos da ficha de origem (nulas se a origem não é uma ficha do mesmo cliente e obra):
    -- a antiga segue gravada (aplicativo antigo compara com ela) e a nova cobre também o cabeçalho.
    select public.ficha_medidas_hash(f.id::text), public.ficha_medidas_hash_v2(f.id::text) into v_hash, v_hash2
      from public.ficha_en_saio f
     where f.id::text = new.origem_id and f.tenant_id = new.tenant_id and f.obra_id = new.obra_id;
    update public.tarefa_nc
       set cancelado_por = v_uid, cancelado_em = now(), ficha_medidas_hash = v_hash, ficha_medidas_hash_v2 = v_hash2
     where tarefa_id = new.id;
  elsif v_para < v_de then
    if length(btrim(coalesce(nc.motivo_retorno, ''))) = 0 then
      raise exception 'Informe o motivo para voltar a NC de etapa.' using errcode = '23514';
    end if;
    insert into public.tarefa_nc_retorno (tenant_id, obra_id, tarefa_id, de_etapa, para_etapa, motivo, feito_por)
    values (new.tenant_id, new.obra_id, new.id, old.etapa_nc, new.etapa_nc, btrim(nc.motivo_retorno), v_uid);
    update public.tarefa_nc set motivo_retorno = null where tarefa_id = new.id;
  elsif v_para > v_de then
    if old.etapa_nc = 'disposicao' and nc.disposicao is null then
      raise exception 'Registre a disposição antes de avançar.' using errcode = '23514';
    end if;
    if old.etapa_nc = 'analise_causa' and length(btrim(coalesce(nc.causa_raiz, ''))) = 0 then
      raise exception 'Registre a causa raiz antes de avançar.' using errcode = '23514';
    end if;
    if old.etapa_nc = 'acao_corretiva' and length(btrim(coalesce(nc.acao_corretiva, ''))) = 0 then
      raise exception 'Registre a ação corretiva antes de avançar.' using errcode = '23514';
    end if;
    if new.etapa_nc = 'encerrada' then
      if v_uid is not null and not public.pode_gerir_nc(new.obra_id) then
        raise exception 'Só o gestor da obra ou o admin encerram a NC.' using errcode = '42501';
      end if;
      if exists (select 1 from public.nc_cancelamento_pedido p where p.tarefa_id = new.id and p.decisao = 'pendente') then
        raise exception 'Há um pedido de cancelamento em conferência: decida ou retire o pedido antes de encerrar a NC.'
          using errcode = '23514';
      end if;
      if not nc.migrada and length(btrim(coalesce(nc.evidencia_eficacia, ''))) = 0 then
        raise exception 'Registre a evidência de eficácia para encerrar.' using errcode = '23514';
      end if;
      update public.tarefa_nc set verificado_por = v_uid, verificado_em = now()
       where tarefa_id = new.id;
      new.data_conclusao := coalesce(new.data_conclusao, (now() at time zone 'America/Sao_Paulo')::date);
      new.concluida_por := v_uid;
    end if;
  end if;

  new.status := case new.etapa_nc
    when 'aberta'    then 'aberta'
    when 'encerrada' then 'concluida'
    when 'cancelada' then 'cancelada'
    else 'em_andamento' end;
  return new;
end
$$;

-- Pedido que sobrar numa NC que terminou ou foi excluída fecha sozinho (retirado pelo sistema); nunca fica em conferência.
create function public.tarefa_nc_depois_update_pedidos() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  update public.nc_cancelamento_pedido
     set decisao = 'retirado', decidido_em = now(), decidido_por = null,
         nota_decisao = 'Fechado pelo sistema: a NC terminou ou foi excluída com o pedido em conferência.'
   where tarefa_id = new.id and decisao = 'pendente';
  return new;
end $$;
revoke all on function public.tarefa_nc_depois_update_pedidos() from public, anon, authenticated;
create trigger trg_tarefa_nc_depois_update_pedidos after update on public.tarefa
  for each row
  when (old.origem_tipo = 'nc'
        and ((new.etapa_nc in ('encerrada', 'cancelada') and old.etapa_nc is distinct from new.etapa_nc)
             or (new.excluido_em is not null and old.excluido_em is null)))
  execute function public.tarefa_nc_depois_update_pedidos();

-- 11. Funções do pedido de cancelamento. Erros: 42501 sem sessão ou sem permissão; 23514 regra de negócio; 23505 já há pedido em conferência.
create function public.nc_categoria_rotulo(p_categoria text) returns text
    language sql immutable
    set search_path to ''
    as $$
  select case p_categoria
    when 'erro_digitacao' then 'Erro de digitação'
    when 'duplicada' then 'Duplicada'
    when 'ensaio_invalido' then 'Ensaio inválido'
    when 'limite_errado' then 'Limite errado'
  end
$$;

create function public.nc_cancelamento_pedir(
  p_tarefa uuid, p_categoria text, p_motivo text, p_evidencia text, p_duplicada uuid default null
) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  t record;
  d record;
  v_id uuid;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select x.id, x.tenant_id, x.obra_id, x.etapa_nc into t
    from public.tarefa x
   where x.id = p_tarefa and x.origem_tipo = 'nc' and x.excluido_em is null and x.tenant_id = v_tenant
   for update;
  if not found or not public.pode_gerir_nc(t.obra_id) then
    raise exception 'Só o gestor da obra ou o administrador pedem o cancelamento da NC.' using errcode = '42501';
  end if;
  if t.etapa_nc in ('encerrada', 'cancelada') then
    raise exception 'NC % não pode mais ser cancelada.', t.etapa_nc using errcode = '23514';
  end if;
  if p_categoria is null or public.nc_categoria_rotulo(p_categoria) is null then
    raise exception 'Escolha a categoria do cancelamento.' using errcode = '23514';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'Informe o motivo do cancelamento.' using errcode = '23514';
  end if;
  if length(btrim(coalesce(p_evidencia, ''))) = 0 then
    raise exception 'Informe a evidência: onde está a prova do que o motivo diz.' using errcode = '23514';
  end if;
  if p_categoria = 'duplicada' then
    if p_duplicada is null then
      raise exception 'Diga qual NC esta duplica.' using errcode = '23514';
    end if;
    select x.etapa_nc into d from public.tarefa x
     where x.id = p_duplicada and x.origem_tipo = 'nc' and x.excluido_em is null
       and x.tenant_id = t.tenant_id and x.obra_id = t.obra_id and x.id <> t.id;
    if not found or d.etapa_nc = 'cancelada' then
      raise exception 'A NC duplicada deve ser outra NC da mesma obra e não pode estar cancelada.' using errcode = '23514';
    end if;
  elsif p_duplicada is not null then
    raise exception 'Só a categoria "Duplicada" indica outra NC.' using errcode = '23514';
  end if;
  insert into public.nc_cancelamento_pedido (tenant_id, obra_id, tarefa_id, categoria, motivo, evidencia, nc_duplicada_id, solicitado_por)
  values (t.tenant_id, t.obra_id, t.id, p_categoria, btrim(p_motivo), btrim(p_evidencia), p_duplicada, v_uid)
  returning id into v_id;
  return v_id;
end $$;

create function public.nc_cancelamento_decidir(p_pedido uuid, p_aceitar boolean, p_nota text default null) returns text
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  ped public.nc_cancelamento_pedido%rowtype;
  v_motivo text;
  v_numero text;
  v_dup_etapa text;
  v_dup_excluida timestamp with time zone;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select p.tarefa_id, p.nc_duplicada_id into ped.tarefa_id, ped.nc_duplicada_id from public.nc_cancelamento_pedido p where p.id = p_pedido and p.tenant_id = v_tenant;
  if not found then
    raise exception 'Sem permissão para decidir este pedido.' using errcode = '42501';
  end if;
  -- Trava a NC primeiro e o pedido depois (mesma ordem em retirar e em mover etapa): duas decisões ao mesmo tempo deixam um só resultado.
  -- Em "duplicada" trava também a NC apontada, e as duas sempre na mesma ordem (por id): A duplica B e B duplica A, confirmados ao mesmo
  -- tempo, se enfileiram em vez de travar um ao outro, e a segunda decisão já vê a primeira cancelada.
  perform 1 from public.tarefa x where x.id in (ped.tarefa_id, ped.nc_duplicada_id) order by x.id for update;
  select * into ped from public.nc_cancelamento_pedido p where p.id = p_pedido for update;
  if not public.pode_gerir_nc(ped.obra_id) then
    raise exception 'Só o gestor da obra ou o administrador decidem o pedido de cancelamento.' using errcode = '42501';
  end if;
  if ped.decisao <> 'pendente' then
    raise exception 'Este pedido já foi decidido ou retirado.' using errcode = '23514';
  end if;
  if ped.solicitado_por = v_uid then
    raise exception 'Quem pediu o cancelamento não o confirma: outra pessoa precisa conferir.' using errcode = '42501';
  end if;
  if not coalesce(p_aceitar, false) then
    if length(btrim(coalesce(p_nota, ''))) = 0 then
      raise exception 'Diga por que o pedido foi recusado.' using errcode = '23514';
    end if;
    update public.nc_cancelamento_pedido
       set decisao = 'recusado', decidido_por = v_uid, decidido_em = now(), nota_decisao = btrim(p_nota)
     where id = ped.id;
    return 'recusado';
  end if;
  if ped.nc_duplicada_id is not null then
    -- A NC apontada foi relida com trava: se já foi cancelada (ou excluída), a duplicidade não se sustenta mais.
    select x.etapa_nc, x.excluido_em into v_dup_etapa, v_dup_excluida from public.tarefa x where x.id = ped.nc_duplicada_id;
    if not found or v_dup_excluida is not null or v_dup_etapa = 'cancelada' then
      raise exception 'A NC apontada como original já foi cancelada ou excluída: recuse este pedido e peça de novo com outra categoria.'
        using errcode = '23514';
    end if;
  end if;
  select coalesce(t.numero, 'NC') into v_numero from public.tarefa t where t.id = ped.tarefa_id;
  v_motivo := public.nc_categoria_rotulo(ped.categoria) || ': ' || ped.motivo;
  if ped.nc_duplicada_id is not null then
    v_motivo := v_motivo || ' (duplica a ' || coalesce((select t.numero from public.tarefa t where t.id = ped.nc_duplicada_id), 'outra NC') || ')';
  end if;
  update public.nc_cancelamento_pedido
     set decisao = 'aceito', decidido_por = v_uid, decidido_em = now(), nota_decisao = nullif(btrim(coalesce(p_nota, '')), '')
   where id = ped.id;
  update public.tarefa_nc set motivo_cancelamento = left(v_motivo, 2000) where tarefa_id = ped.tarefa_id;
  update public.tarefa set etapa_nc = 'cancelada' where id = ped.tarefa_id;
  return 'aceito';
end $$;

create function public.nc_cancelamento_retirar(p_pedido uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  ped public.nc_cancelamento_pedido%rowtype;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select p.tarefa_id into ped.tarefa_id from public.nc_cancelamento_pedido p where p.id = p_pedido and p.tenant_id = v_tenant;
  if not found then
    raise exception 'Sem permissão para retirar este pedido.' using errcode = '42501';
  end if;
  perform 1 from public.tarefa x where x.id = ped.tarefa_id for update;
  select * into ped from public.nc_cancelamento_pedido p where p.id = p_pedido for update;
  if ped.solicitado_por is distinct from v_uid then
    raise exception 'Só quem pediu o cancelamento o retira.' using errcode = '42501';
  end if;
  if ped.decisao <> 'pendente' then
    raise exception 'Este pedido já foi decidido ou retirado.' using errcode = '23514';
  end if;
  update public.nc_cancelamento_pedido
     set decisao = 'retirado', decidido_por = v_uid, decidido_em = now(), nota_decisao = 'Retirado por quem pediu.'
   where id = ped.id;
end $$;

-- Quantas pessoas, além de quem pediu (ou de quem pergunta, se não há pedido), poderiam conferir o cancelamento desta NC:
-- administradores do cliente e gestores da concessão da obra, ativos. Zero = a NC fica aberta até haver outra pessoa.
create function public.nc_outros_decisores(p_tarefa uuid) returns integer
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  t record;
  v_quem uuid;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select x.tenant_id, x.obra_id into t from public.tarefa x
   where x.id = p_tarefa and x.origem_tipo = 'nc' and x.excluido_em is null and x.tenant_id = v_tenant;
  if not found or not public.pode_ver_relatorios(t.obra_id) then
    raise exception 'Sem permissão para ver esta NC.' using errcode = '42501';
  end if;
  select p.solicitado_por into v_quem from public.nc_cancelamento_pedido p where p.tarefa_id = p_tarefa and p.decisao = 'pendente';
  v_quem := coalesce(v_quem, v_uid);
  return (select count(*)::integer from public.app_user u
           where u.tenant_id = t.tenant_id and u.cancelada_em is null and u.id <> v_quem
             and public.nc_pessoa_pode_entrar(u.id)
             and (u.is_tenant_admin
                  or exists (select 1 from public.obra o
                               join public.projeto_membership pm on pm.projeto_id = o.projeto_id and pm.user_id = u.id
                              where o.id = t.obra_id and pm.role in ('gestor', 'admin', 'owner'))));
end $$;

revoke all on function public.nc_categoria_rotulo(text) from public, anon;
revoke all on function public.nc_cancelamento_pedir(uuid, text, text, text, uuid) from public, anon;
revoke all on function public.nc_cancelamento_decidir(uuid, boolean, text) from public, anon;
revoke all on function public.nc_cancelamento_retirar(uuid) from public, anon;
revoke all on function public.nc_outros_decisores(uuid) from public, anon;
grant execute on function public.nc_categoria_rotulo(text) to authenticated;
grant execute on function public.nc_cancelamento_pedir(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.nc_cancelamento_decidir(uuid, boolean, text) to authenticated;
grant execute on function public.nc_cancelamento_retirar(uuid) to authenticated;
grant execute on function public.nc_outros_decisores(uuid) to authenticated;
