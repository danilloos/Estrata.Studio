# Testes de banco

`rls_isolation_test.sql` é a suíte de acesso: casos numerados (`C...`) que cobrem leitura e escrita entre clientes, papéis e funções SQL. Falha da suíte bloqueia a entrega.

## Como rodar

Num Postgres com PostGIS e o banco já migrado (`db/tools/migrate.sh`):

```bash
psql "$URL" -v ON_ERROR_STOP=1 -f db/tests/rls_isolation_test.sql
```

Pelos scripts de `app/package.json` (feitos para Docker Desktop: em Linux, `db:local:migrate` usa `host.docker.internal`, que não existe; use o roteiro em Linux de [`CONTRIBUTING.md`](../../CONTRIBUTING.md)):

```bash
cd app
npm run db:local:up        # container PostGIS (porta 54329)
npm run db:local:reset     # banco vazio
npm run db:local:migrate   # shim + migrations
npm run test:rls:local     # suíte
```

Código de saída 0 = passou. Resultado esperado: `Todos os 1244 casos PASSaram.`

Para a migration `0217` (funções do raster fechadas para `anon`) há também `db/tests/raster_0217_test.sh`, que roda em banco descartável como papel comum (só avisa, `anon` segue executando) e como superusuário (fecha tudo); o modo de uso está no cabeçalho do arquivo. A verificação do GitHub (`.github/workflows/verificacao.yml`) o roda ao lado de `datum_0214_test.sh`; rode-o também na sua máquina ao mexer na `0217` ou ao trocar a versão do PostGIS.

## Como funciona

- `auth.uid()` e `auth.jwt()` leem as variáveis `request.jwt.claim*`. O script troca essas variáveis para simular cada identidade.
- Cada caso registra o resultado em `_test_results` (tabela temporária). No fim, se houver falha, um `RAISE EXCEPTION` derruba o script.
- Tudo roda dentro de `BEGIN ... ROLLBACK`: não deixa resíduo no banco.

Caso novo entra no mesmo PR que muda tabela, política, função ou papel (veja `docs/banco.md`).
