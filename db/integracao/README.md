# Scripts SQL de apoio (fora das migrations)

Esta pasta guarda SQL que **não é migration**: roda à mão, como dono do banco, e não entra em `db/tools/migrate.sh`. Hoje há um assunto: uma prévia de junção de usinas.

# Usinas repetidas por obra: prévia de junção

`usinas_duplicadas.sql` só faz SELECT. Não altera nada e não é migration. A usina é do cliente
(coluna `usina_id` em `lote_usinagem` e `aplicacao_cbuq`); as usinas antigas, uma por obra, continuam como estão. Este arquivo lista, por cliente, os
grupos de usinas com o mesmo nome normalizado (minúsculas, sem acento, espaços colapsados) ou o mesmo CNPJ,
com a obra de origem e a contagem de lotes (`lote_usinagem.usina_id`) e de aplicações (`aplicacao_cbuq.usina_id`)
de cada uma. Fim: um resumo de grupos por cliente.

```bash
# Leitura. Use o papel dono para ver todos os clientes. Dev e produção: confira o endpoint antes.
psql "$DATABASE_URL_ADMIN" -X -f db/integracao/usinas_duplicadas.sql
```

A junção em si (apontar lotes, aplicações e demais referências para uma usina só e ligar essa usina a todas as
obras) **só roda depois que o dono confirmar a lista**, grupo a grupo. Ainda não existe script de junção.
