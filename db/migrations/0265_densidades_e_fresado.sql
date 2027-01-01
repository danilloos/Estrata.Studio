-- 0265: densidades por etapa do material, fresado (RAP) em toneladas e cancelamento com motivo.
--
-- O que muda:
--   1. Densidade de referência (literatura, com fonte) por material e estado. Os valores entram pela 0266.
--   2. Densidade de campo por obra: o valor medido substitui o da literatura naquela obra.
--   3. Fresagem e transferência dizem como a quantidade foi medida: peso da balança, volume solto ou volume cortado.
--   4. Saldo de fresado da usina e do pátio em toneladas. O saldo diz quando ainda usa densidade da literatura.
--   5. Fresagem, transferência, pilha, jazida e densidade de campo são canceladas com motivo, sem apagar.
--
-- A massa não fica gravada na linha: a visão `vw_rap_massa` calcula. Quando a obra mede a densidade, o que foi lançado antes
-- acompanha. Registro antigo só tinha volume: vale como volume solto.
--
-- Desfazer: apagar as visões, funções, gatilhos e tabelas novas, voltar `vw_estoque_rap_saldo`, `vw_estoque_pilha_saldo` e
-- `vw_pilha_ultimo_levantamento` ao texto da 0001 e as colunas `volume_m3`/`quantidade_m3` a NOT NULL (só se não houver lançamento em peso).

-- ---------------------------------------------------------------------------
-- 1. Densidade de referência (literatura)
-- ---------------------------------------------------------------------------
create table public.densidade_referencia (
  material_id uuid not null references public.material_petreo_padrao(id) on delete cascade,
  estado text not null,
  valor_t_m3 numeric(6,3) not null,
  minimo_t_m3 numeric(6,3),
  maximo_t_m3 numeric(6,3),
  fonte text,
  fonte_url text,
  observacao text,
  primary key (material_id, estado),
  constraint densidade_referencia_estado_check check (estado in ('natural', 'solto', 'compactado', 'graos')),
  constraint densidade_referencia_valor_check check (valor_t_m3 > 0 and valor_t_m3 <= 5),
  constraint densidade_referencia_faixa_check check (
    (minimo_t_m3 is null and maximo_t_m3 is null) or (minimo_t_m3 <= valor_t_m3 and valor_t_m3 <= maximo_t_m3))
);
comment on table public.densidade_referencia is
  'Densidade média da literatura por material e estado, em t/m³. Sem dado de cliente; só migration grava. `fonte` nula: valor herdado do catálogo, ainda sem fonte conferida. 0265.';
comment on column public.densidade_referencia.estado is
  'natural: no lugar de origem (no fresado, a camada antes da fresagem); solto: escavado ou transportado; compactado: na camada pronta; graos: densidade dos grãos.';
alter table public.densidade_referencia enable row level security;
revoke all on table public.densidade_referencia from public, anon, authenticated;
grant select on table public.densidade_referencia to authenticated;
grant all on table public.densidade_referencia to service_role;
create policy densidade_referencia_select on public.densidade_referencia for select to authenticated using (true);
create policy laboratorio_sem_leitura on public.densidade_referencia as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.densidade_referencia as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.densidade_referencia as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.densidade_referencia as restrictive for delete to authenticated using (false);

-- ---------------------------------------------------------------------------
-- 2. Densidade de campo da obra
-- ---------------------------------------------------------------------------
create table public.densidade_obra (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  material_id uuid not null references public.material_petreo_padrao(id),
  estado text not null,
  valor_t_m3 numeric(6,3) not null,
  data date not null,
  metodo text not null,
  observacao text,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  cancelado_em timestamptz,
  cancelado_por uuid references public.app_user(id) on delete set null,
  cancelamento_motivo text,
  constraint densidade_obra_estado_check check (estado in ('natural', 'solto', 'compactado', 'graos')),
  constraint densidade_obra_valor_check check (valor_t_m3 > 0 and valor_t_m3 <= 5),
  constraint densidade_obra_metodo_check check (btrim(metodo) <> '' and char_length(metodo) <= 200),
  constraint densidade_obra_observacao_check check (char_length(observacao) <= 500)
);
create index ix_densidade_obra_busca on public.densidade_obra (obra_id, material_id, estado, data desc);
create index ix_densidade_obra_tenant on public.densidade_obra (tenant_id);
create index ix_densidade_obra_material on public.densidade_obra (material_id);
comment on table public.densidade_obra is
  'Densidade medida em campo, por obra, material e estado. Não se edita: valor errado é cancelado com motivo e lançado de novo. 0265.';
alter table public.densidade_obra enable row level security;
revoke all on table public.densidade_obra from public, anon, authenticated;
grant select, insert on table public.densidade_obra to authenticated;
grant all on table public.densidade_obra to service_role;
create policy densidade_obra_select on public.densidade_obra for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy densidade_obra_insert on public.densidade_obra for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids())
    and criado_por = (select auth.uid())
    and ((select public.is_tenant_admin()) or obra_id in (select public.gestor_obra_ids())));
create policy laboratorio_sem_leitura on public.densidade_obra as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.densidade_obra as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.densidade_obra as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.densidade_obra as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));
create trigger trg_audit_densidade_obra after insert or delete or update on public.densidade_obra
  for each row execute function public.fn_auditoria();

-- Medição de campo em vigor na data; sem medição até a data, a primeira que existir; sem nenhuma, a literatura.
create function public.densidade_em_vigor(p_obra uuid, p_material text, p_estado text, p_data date)
    returns table (valor_t_m3 numeric, origem text)
    language sql stable
    set search_path to ''
    as $$
  select x.valor, x.origem from (
    (select o.valor_t_m3 as valor, 'campo' as origem, 1 as ordem
       from public.densidade_obra o join public.material_petreo_padrao m on m.id = o.material_id
      where o.obra_id = p_obra and m.codigo = p_material and o.estado = p_estado and o.cancelado_em is null
      order by o.data <= p_data desc, case when o.data <= p_data then o.data end desc, o.data, o.criado_em desc
      limit 1)
    union all
    select r.valor_t_m3, 'literatura', 2
      from public.densidade_referencia r join public.material_petreo_padrao m on m.id = r.material_id
     where m.codigo = p_material and r.estado = p_estado
  ) x order by x.ordem limit 1
$$;
revoke all on function public.densidade_em_vigor(uuid, text, text, date) from public, anon;
grant execute on function public.densidade_em_vigor(uuid, text, text, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Como a quantidade foi medida
-- ---------------------------------------------------------------------------
alter table public.fresagem_registro
  add column medida text not null default 'volume_solto',
  add column massa_t numeric(14,3),
  alter column volume_m3 drop not null,
  add constraint fresagem_registro_medida_check check (medida in ('peso', 'volume_solto', 'volume_cortado')),
  add constraint fresagem_registro_quantidade_check check (
    (medida = 'peso' and massa_t is not null and massa_t > 0 and volume_m3 is null)
    or (medida <> 'peso' and volume_m3 is not null and massa_t is null));
comment on column public.fresagem_registro.medida is
  'Como o operador mediu: peso da balança (massa_t), volume solto no caminhão ou volume cortado na pista (volume_m3). 0265.';

alter table public.transferencia_rap
  add column medida text not null default 'volume_solto',
  add column massa_t numeric(14,3),
  alter column volume_m3 drop not null,
  add constraint transferencia_rap_medida_check check (medida in ('peso', 'volume_solto')),
  add constraint transferencia_rap_quantidade_check check (
    (medida = 'peso' and massa_t is not null and massa_t > 0 and volume_m3 is null)
    or (medida <> 'peso' and volume_m3 is not null and massa_t is null));

alter table public.rap_ajuste_estoque
  add column quantidade_t numeric(14,3),
  alter column quantidade_m3 drop not null,
  add constraint rap_ajuste_estoque_quantidade_check check (
    (quantidade_t is not null and quantidade_t <> 0 and quantidade_m3 is null) or (quantidade_t is null and quantidade_m3 is not null));
comment on column public.rap_ajuste_estoque.quantidade_m3 is 'Só ajuste anterior à 0265, lançado em volume. Os novos usam quantidade_t.';

alter table public.levantamento_rap
  add constraint levantamento_rap_densidade_check check (densidade > 0 and densidade <= 5) not valid;

-- ---------------------------------------------------------------------------
-- 4. Cancelamento com motivo
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['fresagem_registro', 'transferencia_rap', 'estoque_pilha', 'jazida'] loop
    execute format('alter table public.%I add column cancelado_em timestamptz, add column cancelado_por uuid references public.app_user(id) on delete set null, add column cancelamento_motivo text', t);
  end loop;
  foreach t in array array['fresagem_registro', 'transferencia_rap', 'estoque_pilha', 'jazida', 'densidade_obra'] loop
    execute format('alter table public.%I add constraint %I check (
      (cancelado_em is null and cancelado_por is null and cancelamento_motivo is null)
      or (cancelado_em is not null and cancelamento_motivo is not null and btrim(cancelamento_motivo) <> '''' and char_length(cancelamento_motivo) <= 500))', t, t || '_cancelamento_check');
  end loop;
end $$;

-- O nome da pilha cancelada volta a ficar livre.
drop index public.uq_pilha_obra_nome;
create unique index uq_pilha_obra_nome on public.estoque_pilha using btree (obra_id, nome) where (cancelado_em is null);

-- Registro cancelado não muda nem é apagado; e só `cancelar_registro` cancela (ela roda como dona do banco).
-- As colunas fora da comparação são as que o próprio banco esvazia quando a pessoa ou o proprietário é apagado.
create function public.fn_registro_cancelado() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  livres constant text[] := array['criado_por', 'cancelado_por', 'atualizado_em', 'proprietario_id', 'usina_id'];
  usuario constant boolean := not (select public.fn_chamador_privilegiado(tg_relid::regclass));
begin
  if tg_op = 'DELETE' then
    if old.cancelado_em is not null and usuario then
      raise exception 'Registro cancelado não pode ser apagado.' using errcode = '23514';
    end if;
    return old;
  end if;
  if usuario and new.cancelado_em is not null and (tg_op = 'INSERT' or old.cancelado_em is null) then
    raise exception 'O cancelamento é feito pela função própria, com motivo.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.cancelado_em is not null
     and ((to_jsonb(new) - livres) is distinct from (to_jsonb(old) - livres)
       or (usuario and to_jsonb(new) - 'atualizado_em' is distinct from to_jsonb(old) - 'atualizado_em')) then
    raise exception 'Registro cancelado não pode ser alterado.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_registro_cancelado() from public, anon, authenticated;

-- Pilha cancelada não recebe fresagem, transferência, levantamento nem lote. Argumento: a coluna que aponta para a pilha.
create function public.fn_pilha_cancelada_recusa() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_pilha uuid := nullif(to_jsonb(new) ->> tg_argv[0], '')::uuid;
  v_cancelada timestamptz;
begin
  if v_pilha is null or (tg_op = 'UPDATE' and v_pilha is not distinct from nullif(to_jsonb(old) ->> tg_argv[0], '')::uuid) then
    return new;
  end if;
  select p.cancelado_em into v_cancelada from public.estoque_pilha p where p.id = v_pilha for key share;
  if v_cancelada is not null then
    raise exception 'Esta pilha foi cancelada.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_pilha_cancelada_recusa() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['fresagem_registro', 'transferencia_rap', 'estoque_pilha', 'jazida', 'densidade_obra'] loop
    execute format('create trigger trg_registro_cancelado before insert or update or delete on public.%I for each row execute function public.fn_registro_cancelado()', t);
  end loop;
end $$;
create trigger trg_pilha_cancelada before insert or update of patio_id on public.fresagem_registro
  for each row execute function public.fn_pilha_cancelada_recusa('patio_id');
create trigger trg_pilha_cancelada before insert or update of pilha_origem_id on public.transferencia_rap
  for each row execute function public.fn_pilha_cancelada_recusa('pilha_origem_id');
create trigger trg_pilha_cancelada before insert or update of pilha_id on public.levantamento_rap
  for each row execute function public.fn_pilha_cancelada_recusa('pilha_id');
create trigger trg_pilha_cancelada before insert or update of pilha_id on public.lote_usinagem
  for each row execute function public.fn_pilha_cancelada_recusa('pilha_id');

-- Quem cancela: administrador do cliente, gestor da obra ou quem lançou (com papel que escreve). Jazida: só o administrador.
create function public.cancelar_registro(p_tabela text, p_id uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r jsonb;
  v_obra uuid;
  v_uid uuid := auth.uid();
begin
  if p_tabela is null or p_tabela not in ('fresagem_registro', 'transferencia_rap', 'estoque_pilha', 'jazida', 'densidade_obra') then
    raise exception 'Este tipo de registro não pode ser cancelado aqui.' using errcode = '42501';
  end if;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1 and t.tenant_id = (select public.current_tenant_id()) for update', p_tabela)
    into r using p_id;
  v_obra := (r ->> 'obra_id')::uuid;
  if r is null or r ->> 'excluido_em' is not null or (p_tabela <> 'jazida' and v_obra not in (select public.user_obra_ids())) then
    raise exception 'Registro não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce((select public.is_tenant_admin())
       or (p_tabela <> 'jazida' and (v_obra in (select public.gestor_obra_ids())
         or ((r ->> 'criado_por')::uuid = v_uid and v_obra in (select public.pode_escrever_obra_ids())))), false) then
    raise exception 'Seu papel nesta obra não cancela este registro.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo (até 500 caracteres).' using errcode = '23514';
  end if;
  if r ->> 'cancelado_em' is not null then
    raise exception 'Este registro já foi cancelado.' using errcode = '23505';
  end if;
  if p_tabela = 'estoque_pilha' and (
       exists (select 1 from public.fresagem_registro f where f.patio_id = p_id and f.cancelado_em is null and f.excluido_em is null)
    or exists (select 1 from public.transferencia_rap x where x.pilha_origem_id = p_id and x.cancelado_em is null and x.excluido_em is null)
    or exists (select 1 from public.lote_usinagem l where l.pilha_id = p_id)) then
    raise exception 'Esta pilha tem fresagem, transferência ou lote ligado a ela. Cancele ou corrija esses registros antes.' using errcode = '23514';
  end if;
  execute format('update public.%I set cancelado_em = now(), cancelado_por = $2, cancelamento_motivo = $3%s where id = $1', p_tabela,
    case when p_tabela in ('estoque_pilha', 'jazida') then ', ativo = false' else '' end) using p_id, v_uid, btrim(p_motivo);
end $$;
revoke all on function public.cancelar_registro(text, uuid, text) from public, anon;
grant execute on function public.cancelar_registro(text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Massa de cada lançamento e saldos em toneladas
-- ---------------------------------------------------------------------------
create view public.vw_rap_massa with (security_invoker = true) as
select x.tipo, x.id, x.tenant_id, x.obra_id, x.pilha_id, x.usina_id, x.data, x.medida, x.volume_m3,
       case when x.medida = 'peso' then x.massa_t else round(x.volume_m3 * d.valor_t_m3, 3) end as massa_t,
       d.valor_t_m3 as densidade_t_m3,
       case when x.medida = 'peso' then 'balanca' else d.origem end as origem
  from (select 'fresagem'::text as tipo, f.id, f.tenant_id, f.obra_id, f.patio_id as pilha_id, f.usina_id, f.data, f.medida, f.volume_m3, f.massa_t
          from public.fresagem_registro f
         where f.cancelado_em is null and f.excluido_em is null
        union all
        select 'transferencia', t.id, t.tenant_id, t.obra_id, t.pilha_origem_id, t.usina_destino_id, t.data, t.medida, t.volume_m3, t.massa_t
          from public.transferencia_rap t
         where t.cancelado_em is null and t.excluido_em is null) x
  left join lateral public.densidade_em_vigor(x.obra_id, 'RECICLADO-RAP',
    case x.medida when 'volume_cortado' then 'natural' else 'solto' end, x.data) d on x.medida <> 'peso';
revoke all on public.vw_rap_massa from public, anon, authenticated;
grant select on public.vw_rap_massa to authenticated;
grant all on public.vw_rap_massa to service_role;
comment on view public.vw_rap_massa is
  'Fresagem e transferência de fresado em vigor, com a massa em toneladas, a densidade usada e de onde ela veio (balanca, campo, literatura). 0265.';

drop view public.vw_estoque_pilha_saldo;
create view public.vw_estoque_pilha_saldo with (security_invoker = true) as
select m.tenant_id, m.obra_id, m.pilha_id, p.nome as pilha_nome,
       sum(case m.tipo when 'fresagem' then m.massa_t else -m.massa_t end) as saldo_t,
       bool_or(m.origem = 'literatura') as estimado
  from public.vw_rap_massa m
  join public.estoque_pilha p on p.id = m.pilha_id
 where p.usina_id is null
 group by m.tenant_id, m.obra_id, m.pilha_id, p.nome;

-- Saída pelo lote: lote antigo tem obra e quantidade própria; lote novo serve várias obras e soma as saídas de carga.
drop view public.vw_estoque_rap_saldo;
create view public.vw_estoque_rap_saldo with (security_invoker = true) as
select m.tenant_id, m.obra_id, m.usina_id, u.nome as usina_nome, sum(m.delta) as saldo_t, bool_or(m.origem = 'literatura') as estimado
  from (select v.tenant_id, v.obra_id, coalesce(v.usina_id, p.usina_id) as usina_id, v.massa_t as delta, v.origem
          from public.vw_rap_massa v
          left join public.estoque_pilha p on p.id = v.pilha_id and v.tipo = 'fresagem'
        union all
        select l.tenant_id, l.obra_id, l.usina_id, -l.quantidade_usinada_t * d.teor_rap_alvo / 100, 'lote'
          from public.lote_usinagem l join public.projeto_dosagem d on d.id = l.dosagem_id
         where l.obra_id is not null
        union all
        select l.tenant_id, s.obra_id, l.usina_id, -s.quantidade_t * d.teor_rap_alvo / 100, 'lote'
          from public.lote_usinagem l
          join public.vw_saida_volume_obra s on s.lote_id = l.id
          join public.projeto_dosagem d on d.id = l.dosagem_id
         where l.obra_id is null
        union all
        select a.tenant_id, a.obra_id, a.usina_id, coalesce(a.quantidade_t, a.quantidade_m3 * d.valor_t_m3),
               case when a.quantidade_t is null then d.origem else 'ajuste' end
          from public.rap_ajuste_estoque a
          left join lateral public.densidade_em_vigor(a.obra_id, 'RECICLADO-RAP', 'solto',
            (a.criado_em at time zone 'America/Sao_Paulo')::date) d on a.quantidade_t is null) m
  join public.usina u on u.id = m.usina_id
 group by m.tenant_id, m.obra_id, m.usina_id, u.nome;

-- A massa da pilha: densidade medida no levantamento; sem ela, a do fresado solto em vigor na obra.
create or replace view public.vw_pilha_ultimo_levantamento with (security_invoker = true) as
select distinct on (l.pilha_id) l.pilha_id, l.tenant_id, l.obra_id, l.volume_m3, l.densidade, l.contaminacao, l.data,
       round(l.volume_m3 * coalesce(l.densidade, d.valor_t_m3), 3) as massa_t,
       coalesce(l.densidade, d.valor_t_m3) as densidade_usada,
       case when l.densidade is not null then 'levantamento' else d.origem end as densidade_origem
  from public.levantamento_rap l
  left join lateral public.densidade_em_vigor(l.obra_id, 'RECICLADO-RAP', 'solto', l.data) d on l.densidade is null
 order by l.pilha_id, l.data desc, l.criado_em desc;

revoke all on public.vw_estoque_pilha_saldo, public.vw_estoque_rap_saldo from public, anon, authenticated;
grant select on public.vw_estoque_pilha_saldo, public.vw_estoque_rap_saldo to authenticated;
grant all on public.vw_estoque_pilha_saldo, public.vw_estoque_rap_saldo to service_role;
comment on view public.vw_estoque_rap_saldo is
  'Saldo de fresado por obra e usina, em toneladas. `estimado`: algum lançamento ainda usa densidade da literatura. 0265.';
