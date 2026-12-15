-- 0192_limpeza_diaria_protecao_acesso: limpeza DIÁRIA dos registros vencidos da proteção de acesso, em todas as
-- instalações, sem ninguém precisar tentar entrar e sem serviço novo.
--
-- Por quê: a limpeza que já existia só roda quando alguém escreve nas tabelas (`registrar_tentativa` apaga o vencido em
-- cerca de 1 % das chamadas; as funções `espera_login_*` apagam até 20 linhas por tabela por chamada). Com pouco
-- movimento, registro vencido ficava dias na tabela. `limpar_protecao_acesso()` apaga TUDO o que venceu, nas cinco tabelas,
-- em lotes, e devolve só as contagens.
--
-- O que é "vencido":
--   limite_tentativa       janela_ate já passou (a linha não tem mais efeito: a próxima tentativa recomeça a contagem);
--   espera_login           última falha há mais de 24 h;
--   espera_login_conta     janela de 24 h acabou E o modo cauteloso acabou;
--   espera_login_lugar     último sucesso há mais de 30 dias;
--   espera_login_balde     falha de lugar desconhecido há mais de 1 hora.
--
-- Quem dispara: o aplicativo, ao subir e depois a cada hora, enquanto estiver de pé (lib/neon/limpeza-protecao.ts,
-- chamado por instrumentation.ts). A função se protege sozinha: só roda se a última limpeza foi há 23 horas ou mais (linha
-- `limpeza_controle`); com duas instâncias ao mesmo tempo a segunda espera o bloqueio da linha e vê que já foi feito.
-- Se a limpeza falhar no meio, a transação inteira volta, inclusive o carimbo, e a próxima chamada tenta de novo.
-- Quem executa: só o dono do banco (nenhum papel da API).
-- Teste: C840 a C844 de db/tests/rls_isolation_test.sql.

create table public.limpeza_controle (
  nome      text primary key,
  ultima_em timestamptz not null,
  contagens jsonb not null default '{}'::jsonb
);
alter table public.limpeza_controle enable row level security;
revoke all on table public.limpeza_controle from public, anon, authenticated;
comment on table public.limpeza_controle is
  'Última limpeza diária da proteção de acesso e quantas linhas saíram de cada tabela (0192). Só contagens, nenhum identificador.';

create function public.limpar_protecao_acesso() returns jsonb
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  c_lote constant integer := 5000;
  c_intervalo constant interval := interval '23 hours';
  v_pegou boolean;
  v_n integer;
  v_limite integer := 0;
  v_pares integer := 0;
  v_contas integer := 0;
  v_lugares integer := 0;
  v_balde integer := 0;
  v_contagens jsonb;
begin
  -- Trava: só uma instância por vez e no máximo uma limpeza a cada 23 horas, no total.
  insert into public.limpeza_controle (nome, ultima_em) values ('protecao_acesso', 'epoch') on conflict (nome) do nothing;
  update public.limpeza_controle set ultima_em = now()
   where nome = 'protecao_acesso' and ultima_em <= now() - c_intervalo
  returning true into v_pegou;
  if v_pegou is null then
    return null;
  end if;

  loop
    delete from public.limite_tentativa where ctid in (
      select ctid from public.limite_tentativa where janela_ate < now() limit c_lote);
    get diagnostics v_n = row_count;
    v_limite := v_limite + v_n;
    exit when v_n < c_lote;
  end loop;

  loop
    delete from public.espera_login where ctid in (
      select ctid from public.espera_login where ultima_falha < now() - interval '24 hours' limit c_lote);
    get diagnostics v_n = row_count;
    v_pares := v_pares + v_n;
    exit when v_n < c_lote;
  end loop;

  loop
    delete from public.espera_login_conta where ctid in (
      select ctid from public.espera_login_conta
       where desde < now() - interval '24 hours' and (cauteloso_ate is null or cauteloso_ate < now()) limit c_lote);
    get diagnostics v_n = row_count;
    v_contas := v_contas + v_n;
    exit when v_n < c_lote;
  end loop;

  loop
    delete from public.espera_login_lugar where ctid in (
      select ctid from public.espera_login_lugar where ultimo_sucesso < now() - interval '30 days' limit c_lote);
    get diagnostics v_n = row_count;
    v_lugares := v_lugares + v_n;
    exit when v_n < c_lote;
  end loop;

  loop
    delete from public.espera_login_balde where ctid in (
      select ctid from public.espera_login_balde where em < now() - interval '1 hour' limit c_lote);
    get diagnostics v_n = row_count;
    v_balde := v_balde + v_n;
    exit when v_n < c_lote;
  end loop;

  v_contagens := jsonb_build_object(
    'limite_tentativa', v_limite,
    'espera_login', v_pares,
    'espera_login_conta', v_contas,
    'espera_login_lugar', v_lugares,
    'espera_login_balde', v_balde);
  update public.limpeza_controle set contagens = v_contagens where nome = 'protecao_acesso';
  return v_contagens;
end
$$;

revoke all on function public.limpar_protecao_acesso() from public, anon, authenticated;

-- Tabela interna do aplicativo, sem tenant_id: entra na lista de exceções da trava de leitor (a lista da 0188 mais ela).
create or replace function public.leitor_sem_escrita_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa', 'espera_login', 'espera_login_conta', 'espera_login_lugar', 'espera_login_balde',
    'limpeza_controle'
  ]::text[]
$$;
