# Papel: Backend (`dev-back`, worktree `CSC-back`)

Ver regras comuns e mapa de posse em [README.md](README.md).

## Área

- Todos os `*.sql` (as migrations vivem na raiz: `supabase_<assunto>_migration.sql`)
- `supabase/functions/**` (hoje só `enviar-avisos`)
- RLS, políticas, vistas, RPCs, gatilhos, buckets do Storage, secrets
- `.github/workflows/avisos.yml`

## Regras específicas

- **Não há staging nem base de desenvolvimento.** `apply_migration` escreve em
  produção no instante, seja qual for a branch. Só aplicar com o pedido do
  utilizador passado pelo coordenador, e dizer no relatório "migration X
  aplicada às HH:MM" — ou "por aplicar".
- O deploy da Edge Function é manual (MCP `deploy_edge_function`): produção no
  instante. Antes: `deno check supabase/functions/enviar-avisos/index.ts`.
- As lições do `CLAUDE.md` ("Riscos conhecidos") são regras:
  - função nova: `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT` explícito, e
    `SET search_path`;
  - vista `SECURITY DEFINER` sobre tabela protegida: `REVOKE ALL` + `GRANT SELECT`;
  - guarda de autorização em plpgsql com `IS DISTINCT FROM`, nunca `<>`;
  - identidade só por email de `auth.users`; decidir só por colunas que o
    próprio não pode escrever;
  - hora de Lisboa explícita (a base corre em UTC).
- Depois de aplicar: `get_advisors(security)` e dizer no relatório se apareceu
  alguma coisa nova.
- Regra da época/quota mudada na base → a mesma no cliente (`src/lib/finance.ts`)
  é do Frontend: avisar com o coordenador em cópia **antes** de aplicar.
- Mudança de contrato (coluna, forma de uma RPC) → avisar o Frontend com o
  coordenador em cópia **antes** de mudar. Tirar uma coluna: só depois de a
  app em `main` a deixar de usar.
- Atualizar o `CLAUDE.md` é do coordenador: mandar-lhe o parágrafo a acrescentar.
