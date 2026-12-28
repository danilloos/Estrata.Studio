-- 0241_nc_repetir_ensaio: "Repetir ensaio" na não conformidade (decisões do dono de 2026-12: a NC ganha o botão, a ficha nova e a
-- antiga ficam ligadas, e a NC com ensaio repetido só encerra depois do resultado do novo ensaio).
--
-- A ligação mora na ficha nova (uma gravação só, sem ficha solta):
--   - repete_nc_id: a NC que pediu a repetição. Quem abre é quem move a NC (pode_mover_nc).
--   - repete_ficha_id: a ficha de origem da NC, posta pelo banco. O laboratório não lê NC, mas lê a ficha que está repetindo.
-- Uma repetição por NC de cada vez: só a ficha descartada ou excluída libera outra. Depois de gravada, a ligação não muda.
-- Volta: recriar tarefa_nc_antes_update como na 0230, apagar o gatilho, a função, os índices e as duas colunas.
-- Teste: C1509 a C1512 de db/tests/rls_isolation_test.sql.

alter table public.ficha_en_saio
  add column repete_nc_id uuid references public.tarefa(id) on delete set null,
  add column repete_ficha_id uuid references public.ficha_en_saio(id) on delete set null;

comment on column public.ficha_en_saio.repete_nc_id is 'NC que pediu este ensaio de novo (0241). Só na inclusão; não muda depois.';
comment on column public.ficha_en_saio.repete_ficha_id is 'Ficha que esta repete: a origem da NC, posta pelo banco (0241).';

create unique index ficha_en_saio_repete_nc_uk on public.ficha_en_saio (repete_nc_id)
  where repete_nc_id is not null and status <> 'descartado' and excluido_em is null;
create index ficha_en_saio_repete_ficha_idx on public.ficha_en_saio (repete_ficha_id) where repete_ficha_id is not null;

create function public.ficha_repeticao_antes() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  t public.tarefa%rowtype;
  v_origem uuid;
begin
  if tg_op = 'UPDATE' then
    -- Só passa o esvaziamento feito pela própria chave estrangeira, quando a NC ou a ficha de origem deixou de existir.
    if (new.repete_nc_id is distinct from old.repete_nc_id
        and (new.repete_nc_id is not null or exists (select 1 from public.tarefa x where x.id = old.repete_nc_id)))
       or (new.repete_ficha_id is distinct from old.repete_ficha_id
        and (new.repete_ficha_id is not null or exists (select 1 from public.ficha_en_saio x where x.id = old.repete_ficha_id))) then
      raise exception 'A ligação do ensaio repetido não muda depois de gravada.' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.repete_nc_id is null then
    new.repete_ficha_id := null;
    return new;
  end if;

  -- A trava da linha põe em fila quem encerra a NC e quem abre a repetição ao mesmo tempo.
  select * into t from public.tarefa
   where id = new.repete_nc_id and origem_tipo = 'nc' and excluido_em is null
     and tenant_id = new.tenant_id and obra_id = new.obra_id
   for share;
  if not found then
    raise exception 'NC não encontrada nesta obra.' using errcode = '23514';
  end if;
  if auth.uid() is not null and not public.pode_mover_nc(t.id) then
    raise exception 'Só o responsável pela NC, o gestor da obra ou o administrador repetem o ensaio.' using errcode = '42501';
  end if;
  if t.etapa_nc in ('encerrada', 'cancelada') then
    raise exception 'NC % não aceita ensaio repetido.', t.etapa_nc using errcode = '23514';
  end if;
  select f.id into v_origem from public.ficha_en_saio f
   where f.id::text = t.origem_id and f.tenant_id = new.tenant_id and f.obra_id = new.obra_id
     and f.fe_code = new.fe_code and f.excluido_em is null;
  if v_origem is null then
    raise exception 'O ensaio repetido precisa ser do mesmo tipo da ficha que abriu a NC.' using errcode = '23514';
  end if;
  new.repete_ficha_id := v_origem;
  return new;
end
$$;
revoke all on function public.ficha_repeticao_antes() from public, anon, authenticated;

create trigger trg_ficha_repeticao before insert or update of repete_nc_id, repete_ficha_id on public.ficha_en_saio
  for each row execute function public.ficha_repeticao_antes();

-- Mesma função da 0230, com a trava do ensaio repetido ao encerrar.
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
      -- 0241: com ensaio repetido, a NC só encerra depois do resultado dele (ficha validada ou reprovada; descartada não conta).
      if exists (select 1 from public.ficha_en_saio f
                  where f.repete_nc_id = new.id and f.excluido_em is null
                    and f.status not in ('validado','reprovado','descartado')) then
        raise exception 'O ensaio repetido ainda não tem resultado: valide ou reprove a ficha nova antes de encerrar a NC.'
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
