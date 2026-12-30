# CSC Veteranos — GDS Cascais

PWA de gestão da equipa de futebol de veteranos do GD Sport Cascais.
Interface em **português de Portugal**. **Uma só UI, a de telemóvel**: num ecrã largo
é a mesma app numa coluna de 480px ao meio (`#root` em `src/index.css`). A UI de
computador — sidebar de 256px, gaveta de traços — foi retirada no redesenho de 2026.

Os pontos de corte responsivos do Tailwind estão **desligados** no `@theme`
(`--breakpoint-*: 9999px`): olham para a janela e não para a coluna, e num monitor
largo poriam grelhas de três colunas dentro de 480px. As classes `sm:`/`md:`/`lg:`
que ainda restam nas páginas por redesenhar não geram nada — tiram-se à medida que
cada ecrã é tocado.

## Papéis — ler primeiro

Antes de qualquer trabalho: `git branch --show-current` e ler o papel em
`.claude/roles/` ([README](.claude/roles/README.md)).

- `dev-claude` (`C:\Users\rpmar\CSC-claude`) → **Coordenador**: o único que
  faz push e merges.
- `dev-front` / `dev-back` (`CSC-front`, `CSC-back`) → **Especialista**: commit
  local na própria branch, nunca push nem merge.
- `dev` (`C:\Users\rpmar\CSC`) → o hub do `.git`. **Ninguém edita aqui.**

## Stack

| Camada | Tecnologia |
|---|---|
| Build | Vite 8 (`base: '/csc-vet/'`) + `vite-plugin-pwa` (generateSW, autoUpdate) |
| UI | React 19, React Router 7 (`BrowserRouter`), Tailwind CSS **v4** |
| Design | Redesenho 2026 — handoff em `Redesign UI app futebol veteranos/design_handoff_app_veteranos/README.md` |
| Ícones | `lucide-react` |
| Backend | Supabase (auth + Postgres + RLS) |
| Lint | oxlint (`.oxlintrc.json`) |
| Deploy | GitHub Actions → GitHub Pages, em push para `main` |

Comandos: `npm run dev` · `npm run build` (`tsc -b && vite build`) · `npm run lint` ·
`npm run test:e2e` (Playwright)

Os testes de fumo em `tests/e2e/` correm contra um Vite apontado a um Supabase
inventado, com todos os pedidos intercetados no browser (`tests/e2e/supabase-mock.ts`):
não tocam na base de dados real nem precisam de credenciais. Cobrem o contrato de
acessibilidade dos diálogos — `role="dialog"`, nome acessível, foco ao abrir, Escape a
fechar e empilhamento.

## Arquitetura

```
src/
├── App.tsx              Rotas + composição dos 3 providers
├── context/
│   ├── AuthContext      sessão, perfil, papéis, simulação de papel, estado clínico
│   ├── ClubContext      club_settings (id=1), campo de casa
│   └── ToastContext     toasts + singleton global `toast.success(...)`
├── components/
│   ├── ui/              primitivos do redesenho: cartões, faixa, botões, separadores
│   ├── nav/             barra inferior, cabeçalho, folha do [+]
│   └── …                Layout (a moldura), modais partilhados
├── hooks/
│   ├── useModalA11y     Escape, prisão de foco e pilha de diálogos empilhados
│   └── useRealceDeslizante  o realce que corre por trás do item ativo ("minhoca")
├── pages/               uma página por rota
├── lib/
│   ├── supabaseClient   cliente único
│   ├── finance          regra da época, quotas, encargos
│   ├── clube            nome do clube por omissão (a verdade está em club_settings)
│   └── rotas            endereços absolutos, com o `base` do Vite
└── utils/haptics        vibração (navigator.vibrate)

scripts/escurecer-tema.py   passa um ficheiro do tema claro para o escuro
```

### Papéis e autorização

Três papéis: `player` · `coach` · `admin`.

- O papel **real** vive na coluna `profiles.role` (protegida por RLS).
- Os papéis **atribuídos** são extraídos por `extractRolesFromProfile()`, que faz parse
  de uma etiqueta `<!--roles:admin,coach-->` escondida em `medical_notes` ou `position`.
  Isto é um *workaround* ao esquema, não um desenho intencional — ver Riscos.
- Um utilizador com vários papéis pode **simular** outro papel (persistido em
  `localStorage['csc_simulated_role']`). `profile.role` devolvido pelo contexto é o papel
  *efetivo* (simulado); `actualRole` é o real.
- `ProtectedRoute` faz as barreiras no cliente; a autorização a sério é a RLS do Supabase.

### Tabelas Supabase

`profiles`, `documentos_atleta`, `fields`, `opponents`, `tournaments`, `tournament_players`,
`tournament_suspensions`, `tournament_groups`, `tournament_teams`, `tournament_matches`,
`events`, `callups`, `attendances`, `stats`, `announcements`, `announcement_reads`,
`dues`, `transactions`, `club_settings`.

Criadas na fase 1 do redesenho (`supabase_redesign_migration.sql`) e **ainda sem uso
na app** — existem para os ecrãs das fases seguintes nascerem com os campos certos:
`quota_exemptions` (meses dispensados de quota, escrita só de admin, leitura do
próprio — mesma repartição de `dues`), `notification_preferences` e
`notification_deliveries` (ambas privadas do próprio, como `announcement_reads`; a
segunda **sem política de INSERT** de propósito, porque quem envia é o lado do
servidor). Mais a coluna `profiles.preferred_foot` e a função
`admin_contas_por_ligar()` (criada como `admin_contas_sem_atleta()` e reescrita a
2026-09-07 — ver abaixo), para o ecrã de associação manual de conta a ficha.

Quatro campos que o handoff pede como novos **já existiam**:
`profiles.quota_start_date`/`quota_end_date` e `tournaments.organizer_name`/`image_url`.

`v_players_public` (`supabase_profiles_pii_migration.sql`) é a vista por onde a app lê os
colegas de equipa — sem email, telefone, morada, NIF, cartão de cidadão nem IBAN. A tabela
`profiles` só é legível pelo próprio e por `coach`/`admin`. A associação de uma conta à sua
ficha de atleta é feita pelas funções `find_my_profile_match()` e `associate_my_profile()`.

Vistas de reporting (`supabase_finance_reporting_migration.sql`, ambas `security_invoker`):
`v_financial_movements` (facto único: quotas + encargos + despesas/receitas, com época,
categoria e jogador) e `v_quota_status` (matriz jogador × mês; é o único sítio onde existe
a quota **por pagar** — em `dues` só há linha para as pagas).
A função `public.financial_season(date)` espelha `getSeasonLabel()` de `src/lib/finance.ts` —
qualquer mudança à regra da época tem de ser feita **nos dois sítios**.
Ver `docs/financeiro-campos-reporting.md`.

`events.matchday` e `tournament_matches.event_id`
(`supabase_jornada_do_jogo_migration.sql`, aplicada a 2026-09-09) ligam o jogo
do clube à jornada da prova: a coluna diz em que jornada o jogo conta, a outra
diz de que evento veio a linha da tabela. O `event_id` é único (índice parcial)
e cai com o evento (`ON DELETE CASCADE`) — a linha é o espelho do jogo, e um
resultado órfão numa jornada mentiria na classificação. A obrigatoriedade da
jornada é da app e não da base: as fichas anteriores à migração têm
`matchday` a NULL e continuam a valer como evento.

`callups.responded_at` (`supabase_callups_responded_at_migration.sql`) guarda quando
o atleta confirmou ou recusou — `created_at` é de quando foi *convocado*, e não servia.
É preenchida pelo gatilho `callups_marcar_resposta` e nunca pelo cliente: a política de
UPDATE deixa o jogador escrever a sua própria linha e o `WITH CHECK` só olha ao `status`,
por isso uma hora enviada pelo cliente era uma hora falsificável. As respostas anteriores
à migração ficaram a NULL.

`announcement_reads` (`supabase_announcement_reads_migration.sql`) guarda que comunicados
cada pessoa já leu. Estava em `localStorage`, que é por dispositivo — o badge de por ler
não sincronizava entre o telemóvel e o desktop. Cada um só vê e escreve as suas linhas,
nem a equipa técnica lê as dos outros.

RLS: leitura aberta a qualquer autenticado — **exceto `profiles` e `announcement_reads`**,
ver acima; escrita
restrita a `coach`/`admin` via `public.get_user_role()` (`SECURITY DEFINER`). Esquema em `supabase_schema.sql` e
`supabase_players_migration.sql`.

## Convenções

- **Design tokens** em `src/index.css` (`@theme` do Tailwind v4), não em `tailwind.config.js`
  (esse ficheiro é legado da v3 e está inerte). De superfície:
  `csc-dark #164f16` · `csc-light #009662` · `csc-gold #e3c04d` · `csc-blue #005296` ·
  `csc-red #ef3223`. De texto sobre o fundo escuro, porque as de superfície são
  escuras de mais para uma frase: `csc-verde-texto #4ecf9d` · `csc-azul-texto #7fb3e0` ·
  `csc-vermelho-texto #f08a7f`. Fundo `csc-fundo #262d2b` e, um degrau acima, `csc-superficie #2d3532` para
  o que flutua — persianas, modais, a barra de baixo. `csc-tinta #121415` é o
  texto sobre dourado. Tipo de letra de display: **Archivo**.
- Tipografia densa e pesada: `font-black`, tamanhos `text-[9px]`–`text-sm`.
- **Cartões: usar os primitivos**, não classes à mão — `<CartaoSimples>` para
  tudo, e `<CartaoVidro>` só no cartão do próximo jogo da Home (ver "A app é
  leve"). Idem `<Botao>`, `<Pastilha>`, `<TituloEcra>`,
  `<EtiquetaSeccao>` e `<FilaSeparadores>` (`src/components/ui`).
- **E o resto também tem primitivo** (vaga 4 da auditoria de design,
  2026-09-26): `<BotaoIcone>` para editar/eliminar/tirar só com ícone (44px,
  lápis e caixote a 15px, `rotulo` como nome acessível — havia quatro glifos
  de "editar"); `<Interruptor>` para um sim/não (`role="switch"`, a linha
  inteira é o alvo); `<ACarregar>` e `<EstadoVazio>` para a lista que ainda
  não é lista; e `CLASSE_CAMPO` / `CLASSE_ETIQUETA_CAMPO`
  (`components/ui/formulario.ts`) para os campos de formulário, que estavam
  copiados em treze ficheiros e já tinham divergido. **Um formulário num
  diálogo passa pelo `<Modal>`**; as três confirmações partilhadas
  (`ConfirmModal`, `UnsavedChangesModal`, `ResendCallupsModal`) têm moldura
  própria mas os botões são `<Botao>`.
- **A app é leve: dois níveis de caixa, e cada caixa com um sinal só**
  (decisão de 2026-09-26). O cartão (`.cartao-simples`: fundo branco a 6%,
  **sem borda nem sombra**) e, lá dentro, as linhas separadas por um fio
  (`.linha-leve`), sem fundo nem moldura própria. Nada abaixo disso: o que
  estava numa terceira caixa passa a texto com ícone (a data e o local de um
  evento), a ligação (o "Maps") ou cor de letra (o estado de um torneio, as
  respostas de uma convocatória). Havia até cinco caixas encaixadas nos
  Eventos, cada uma com fundo **e** borda, e os brancos translúcidos
  somavam-se até um cinzento opaco — a app parecia cheia sem ter mais nada.
  **Um sinal por caixa:** fundo, ou borda, nunca os dois; sombra só no que
  flutua (a barra de baixo, o [+], persianas). Os botões (`BASE` em
  `ui/Botoes.tsx`) também perderam a borda, e numa linha os botões de ícone
  são `discreto` — sem caixa, com os 44px de alvo. **O vidro com desfoque só
  fica no cartão do próximo jogo da Home**; estava em doze sítios, e era o
  cartão mais pesado de cada ecrã. Os Eventos, os Torneios, os Adversários,
  os Campos, os Comunicados, o índice do Clube e os Relatórios são o exemplo
  de lista — **uma lista são linhas num cartão, nunca cartões irmãos** —; as
  pastilhas de estado e de tipo são só cor, sem moldura; e a bola verde com o
  número mantém o aro dourado, porque é a marca do atleta e não uma caixa. As
  capturas de antes e depois estão em `docs/prototipo-leve/`.
- **Todos os alvos de toque têm no mínimo 44px de altura**, sem exceções — inclui
  pastilhas, separadores e botões de linha.
- O fim da coluna acaba acima da barra inferior com `margin-bottom`, nunca
  `padding-bottom`: com padding o último cartão fica por baixo da barra.
- **Passar uma página ao tema escuro começa por `python scripts/escurecer-tema.py
  --estados <ficheiros>`**, que traduz o cinzento do tema claro (`text-gray-700` →
  `text-white/80` e por aí, prefixos de variante incluídos) e, com `--estados`,
  também as cores de estado (`bg-emerald-100`, `text-amber-900`,
  `border-blue-200` → os tokens do clube em translúcido). Depois conta os
  `bg-white` opacos que sobram para se olhar um a um — esses exigem
  julgamento: um painel de diálogo passa a `bg-csc-fundo`, o fundo de um
  emblema fica branco. **Correr sem `--estados` não chega:** foi assim que a
  página de Eventos ficou dada por escura com 28 pastilhas verde-menta e
  amarelo-pálido ainda a brilhar sobre o fundo preto. **E a seguir grepar por
  `bg-white text-white`:** o script traduz o `text-gray-900` de dentro de uma
  caixa que fica branca, e o campo passa a ter texto branco sobre branco — o
  Plantel tinha dezoito assim, todos ilegíveis e nenhum visível numa leitura
  do diff. **E grepar também por `-csc-[a-z]+/\d+/\d+`:** o script traduzia
  `bg-amber-50/80` para `bg-csc-gold/10/80`, que não é classe nenhuma — o
  Tailwind não gera nada e o elemento fica sem fundo, sem erro nem aviso.
  Corrigido em 2026-09-07 (o padrão passou a engolir o sufixo de opacidade da
  origem), mas o grep custa um segundo. **E o script traduz comentários**, que
  não sabe distinguir de classes: um comentário que cite `bg-red-50` fica a
  dizer `bg-csc-red/10` e passa a mentir.
- **Nada que se escreva se perde por um Escape.** Todo o formulário passa pelo
  `useAlteracoesPorGravar` (`src/hooks`), que compara os valores com a
  fotografia tirada à abertura e, se houver diferenças, mostra o
  `<UnsavedChangesModal>` em vez de fechar. **Sujo é "diferente de como abriu",
  não "tem alguma coisa escrita"** — as quatro cópias anteriores testavam se
  algum campo tinha texto, e ao *editar* uma ficha já preenchida isso é sempre
  verdade: abrir a ficha de um atleta e fechá-la logo dava o aviso de
  alterações que nunca se fizeram. Um formulário que carregue os dados da rede
  depois de abrir passa `pronto`, senão o próprio carregamento conta como
  alteração; um que fique aberto depois de gravar chama `marcarComoGravado()`,
  que fotografa **o render seguinte** e não os valores de quem chama — quem
  grava e limpa na mesma passagem (a despesa lançada) ainda tem na mão os
  valores preenchidos, e fotografá-los deixava o formulário limpo "diferente de
  como abriu", sujo depois de cada gravação.
  **E o aviso tem de estar desenhado:** o `tentarFechar()` só o abre, quem usa o
  guarda é que põe o `<UnsavedChangesModal {...guarda.props} />` na página. As
  Despesas/Receitas e as Definições do Financeiro não o desenhavam desde
  2026-09-09: com o formulário sujo, tocar noutro separador abria um aviso que
  não se via, e a barra de separadores parecia morta. `financeiro.spec.ts`
  cobre-o — e o teste falha com o defeito reposto.
  A exceção é a `sempre`, hoje só na edição de evento: sair de lá é sempre
  deliberado porque gravar pode reenviar os pedidos de resposta ao plantel
  todo, e o `dialogos.spec.ts` cobre essa decisão.
  **O diálogo rápido guarda-se a si próprio** — o `QuickFieldModal` e o
  `QuickOpponentModal` trazem o guarda lá dentro, por isso quem os usa passa um
  `onClose` que fecha e limpa, e não um segundo guarda: com os dois, "sair sem
  gravar" abria o aviso outra vez.
- **Um formulário que ocupa a página não se fecha — sai-se dele a navegar.** O
  Perfil, o comunicado por publicar e os dois formulários do Financeiro
  registam-se no `useGuardaDeSaida` (`src/context/SaidaGuardadaContext`), e o
  `useBlocker` do React Router apanha qualquer mudança de caminho, venha de um
  `<Link>`, da barra de baixo ou do **retroceder do browser**. Foi para o ter
  que as rotas passaram a um data router (`createBrowserRouter`, em `App.tsx`):
  o `useBlocker` não existe fora de um. O `beforeunload` cobre fechar o
  separador ou recarregar.
  **O bloqueio só olha ao caminho, não à query.** Trocar de `?ver=` ou abrir uma
  persiana de detalhe não é sair do formulário, e bloquear a cada parâmetro
  perguntaria a quem só abriu uma ficha ao lado. As transições dentro da própria
  página — os separadores do Financeiro, o voltar das secções do Clube — passam
  pelo `pedirSaida()`, que é a porta manual do mesmo guarda.
  `tests/e2e/alteracoes-por-gravar.spec.ts` cobre isto. **Cuidado ao escrevê-lo:
  dois `page.goto()` seguidos são dois documentos, e retroceder entre eles é
  navegação do browser — o router não a bloqueia, e o teste falha a dizer que a
  funcionalidade não existe. A ida tem de ser dentro da app.**
- **Um diálogo tem de levar o foco lá para dentro ao abrir**, e o
  `useModalA11y` trata disso — mas insistindo por `requestAnimationFrame` até o
  painel existir, e não uma vez só. **A paciência conta-se em frames (120), e
  não em milissegundos.** Era meio segundo de relógio, e numa máquina carregada
  o painel monta depois disso: o hook desistia calado, que é o defeito que
  aquele bloco existe para corrigir. Em frames o limite estica com a máquina —
  quando os frames demoram, há mais tempo real para o painel aparecer. Foi
  encontrado a 2026-09-10, pelas falhas do `dialogos.spec.ts` sob carga. A versão anterior tentava com
  `setTimeout(…, 0)` e desistia em silêncio se a ref ainda fosse nula: chegava
  para os diálogos que abrem de um clique, e falhava nas persianas abertas
  **pelo endereço**, porque o `BottomSheet` monta o painel num segundo passo
  para animar a entrada. Medido antes da correção: a ficha do adversário ficava
  com o foco no `<body>` em 10 de 12 aberturas — quem navega por teclado abria o
  diálogo e continuava do lado de fora dele. `dialogos.spec.ts` cobre agora as
  persianas abertas por navegação direta, e repete cada uma quatro vezes: era
  uma corrida, e uma passagem única dava verde com o bug lá.
- **Um cartão não repete o título do ecrã em que está.** A ficha do adversário
  tinha o nome no título da persiana e outra vez, truncado, no primeiro cartão
  — com o nome do campo por baixo, que num clube como o "Grupo Desportivo dos
  Pescadores da Costa da Caparica" é quase a mesma frase: lia-se o nome três
  vezes seguidas. Um cartão sob um título carrega o que o título **não** diz.
  Ali passou a ser o emblema, a sigla e o histórico contra nós; o campo tem a
  sua secção mais abaixo.
  **E um emblema em falta desenha um escudo, nunca as iniciais** — a mesma
  regra que já valia no cartão da Agenda: com a sigla ao lado, as iniciais no
  lugar do emblema eram lê-la duas vezes.
  Desde que as fichas são ecrãs (ver "Uma ficha com nome próprio é um ecrã"),
  **todas** têm título — o nome da entidade —, e a regra vale nas seis: a do
  atleta tirou o nome do cartão de identidade, a de jogo tirou o "CSC vs X" e a
  data do seu cabeçalho interno, e o evento deixou de repetir o título num
  convívio.
- **Um cabeçalho de grupo escreve-se como etiqueta; a linha, como conteúdo.**
  Numa lista agrupada — "Os meus pagamentos" — o cabeçalho leva maiúsculas
  pequenas e espaçadas (`9.5px`, `tracking-[0.16em]`, `text-white/70`) sobre
  uma banda mais clara, e as linhas ficam a `13px font-extrabold` com um recuo
  e uma barra de cor à esquerda com o seu estado. Tinham os dois o mesmo peso,
  e a categoria "Seguro Desportivo" aparecia colada ao encargo "Seguro
  Desportivo 26/27" sem nada a dizer que um era o título do outro.
  **E o grupo é uma caixa só, com as linhas por dentro** — banda em cima, um
  fio entre linhas, nada de caixas irmãs: com o cabeçalho numa caixa e cada
  linha na sua, do mesmo cinzento, voltava a ler-se tudo ao mesmo nível. Foi
  isso que os Pagamentos Programados tinham, e é por isso que a lista é hoje um
  bloco só (`src/components/financeiro/PagamentosProgramados.tsx`), usado pela
  Visão Geral e pelas Despesas/Receitas — ali a linha leva às Despesas, aqui
  abre o registo do pagamento.
  **A linha não repete o que o cabeçalho já diz:** dentro de "Inscrição — Liga
  Masters +35", a linha "Liga Masters +35 — Tranche 1" fica "Tranche 1" — o
  corte é por travessão e um título de uma parte só fica intacto, senão o
  seguro passava a chamar-se "26/27".
- **Uma persiana sobe sempre até meio do ecrã** (`min-h-[55dvh]` no
  `BottomSheet`). Sem isso o painel agarrava-se ao conteúdo, e uma persiana
  curta abria uma tira colada ao fundo do telemóvel — o título à altura dos
  botões do sistema e a lista dentro do bezel. As alturas são em `dvh` e não
  em `vh`: no telemóvel a barra do browser entra e sai, e `vh` conta com ela
  sempre escondida.
- **Um `Modal` não tem tom.** O painel é sempre `bg-csc-fundo`. Havia um
  `tone` cujo `'dark'` dava o verde do clube, ao contrário do `BottomSheet`,
  onde a mesma palavra dá o fundo escuro — um modal escrito por analogia com
  uma persiana saía verde-garrafa. Se algum dia for preciso um painel verde,
  é uma prop nova com o nome da cor, não um "tom".
- **Um cartão que se clica não pode ser um `div` com `onClick`.** Se puder ser
  `<button>`, é; quando tem um link dentro (o do Maps, por exemplo) e isso o
  proíbe, leva `role="button"`, `tabIndex={0}`, um `onKeyDown` para Enter e
  Espaço, e um `aria-label` que diga o que abre. É também o que dá aos testes
  um seletor estável: procurar por `div.bg-csc-dark` partiu-se duas vezes num
  dia, à segunda e à terceira vez que um cartão mudou de aspeto.
- **Presença, nesta app, é a resposta à convocatória — e não se lhe chama
  presença.** A tabela `attendances` existe e nunca foi escrita: zero linhas.
  O que há é `callups.status` — `called` (sem resposta), `confirmed`,
  `declined` — e `callups.responded_at`. Daí o vocabulário dos ecrãs: "Disse
  que sim", "Disse que não", "Sem resposta", nunca "presente", "falta" ou
  "presenças". Só `confirmed` e `declined` entram em percentagens: quem foi
  convocado ontem e ainda não respondeu **não é uma falta**. E o estado vazio é
  a norma, não a exceção — em produção há 1191 convocatórias por responder para
  9 respostas, por isso um histórico desenhado cheio é um histórico a fingir.
- **Mudar o mês de início da época obriga a mexer nas fichas.** A época vive em
  `financial_settings.season_start_month`, mas quem já cá estava tem uma
  `quota_start_date` fixa — e um mês da época anterior a essa data não é devido
  por ninguém. A 2026-09-08 a direção pôs a época a começar em Agosto e tirou
  Agosto dos `quota_excluded_months`: a app continuou a começar em Setembro,
  não porque estivesse errada, mas porque as 22 fichas tinham `2026-09-02`.
  Passaram para `2026-08-01` e o mês entrou (previsão 2420 € → 2640 €, com
  220 € já vencidos). **A alternativa que não deriva é `quota_start_date` a
  NULL** — sem limite inferior, quem já cá estava deve a época toda, seja qual
  for. Ficou a data por ser visível na ficha; se a época voltar a mudar, as
  fichas têm de acompanhar.
- **Os avisos push: as regras vivem em SQL, a Edge Function é só o carteiro.**
  `public.avisos_pendentes()` diz o que falta enviar a quem — já cruzado com as
  preferências de cada um, com o silêncio da noite (hora de Lisboa, e a base
  corre em UTC) e com o que já saiu; a função `enviar-avisos` entrega e chama
  `registar_envio()`. São regras sobre os dados, e em SQL testam-se com uma
  consulta. **O mesmo assunto só sai uma vez**, por `(profile_id, tipo,
  origem_id)` em `notification_deliveries`. As duas funções são só do
  `service_role`. O relógio é o `.github/workflows/avisos.yml` e não o
  `pg_cron`, que não está instalado neste projeto.
  A chave VAPID está criada e a entrega verificada em produção (2026-09-09). A
  pública entra no bundle por `VITE_VAPID_PUBLIC_KEY`; a privada e o
  `AVISOS_TOKEN` vivem só nos segredos do Supabase e do repositório. **Trocar a
  chave invalida todas as subscrições existentes** — passam a responder 403, que
  a função conta e reporta sem as apagar. Ver `docs/avisos-push.md`.
- **Os avisos nascem todos desligados, e é o "Guardar" que liga o telemóvel.**
  `avisos_pendentes()` faz `COALESCE(np.<flag>, false)`: quem nunca abriu o ecrã
  12b não tem linha em `notification_preferences` e não recebe nada — verificado,
  7 subscrições sem preferências dão zero avisos. No cliente, `OMISSOES` em
  `src/components/PreferenciasAvisos.tsx` é tudo `false` e não há botão de
  "Ligar" à parte: guardar com pelo menos um aviso escolhido pede a permissão e
  subscreve; guardar com o último desligado apaga a subscrição deste aparelho.
  Eram dois gestos para uma intenção, e quem fizesse só o primeiro ficava com
  tudo pedido e nada a chegar.
  **A escolha grava-se sempre, mesmo que a subscrição falhe** — as preferências
  são da pessoa e valem em todos os aparelhos, a subscrição é de um só. Quem
  escolher os avisos num Safari sem a app instalada tem de os ver guardados na
  mesma; o aviso do que falhou vai num `toast.warning`, não num erro que
  desfaça o resto.
- **E por isso alguém tem de perguntar.** Nascerem desligados é a decisão certa
  e tem um preço: o ecrã 12b está a três toques — fotografia do cabeçalho,
  Definições, o cartão "Avisos" (que abre um ecrã, desde 2026-09-25) — e ninguém lá vai por iniciativa
  própria. Enquanto assim foi, a app só avisava quem se lembrava de a abrir, e
  é a explicação mais provável para 1191 convocatórias sem resposta.
  O `ConvidarAvisos` (`src/components/ConvidarAvisos.tsx`) faz a pergunta em
  dois sítios, sem bloquear a app: **uma faixa na Home** a quem nunca escolheu
  — é quem nunca responde que precisa de a ver, e essa gente nunca chega ao
  outro momento — e **a seguir a uma resposta na Home**, que é quando a
  pergunta se explica sozinha ("da próxima não tens de vir ver").
  **Mas só quando não fica nada por responder**, e só na Home. Quem tem dois
  compromissos à espera está a meio de uma tarefa, e a persiana a subir entre o
  primeiro e o segundo tapa o botão do segundo — o `convocatoria.spec.ts`
  apanhou-o. Na Agenda não há convite nenhum: ali responde-se de dentro da
  persiana do evento, e empilhar-lhe outra por cima é o que esta app evita em
  todo o lado.
  **O "sim" liga três avisos, e o painel escreve os três antes de haver botão**
  — convocatórias, comunicados e quotas, por decisão da direção. Ligar mais do
  que a pergunta promete era ganhar a resposta com letra pequena. Os avisos de
  quem gere não entram: são sobre o trabalho da equipa técnica e continuam nas
  Definições.
  **"Agora não" adia, e ao fim de três vezes cala-se de vez** (`localStorage`,
  21 dias de descanso). Um convite que volta para sempre é um anúncio. E o
  convite **só se mostra a quem tem o papel de jogador**: promete "quando fores
  convocado", e a quem nunca é convocado isso é falso.
  `tests/e2e/convite-avisos.spec.ts` cobre as três decisões.
- **O dinheiro fala em três cores, e as pastilhas estão num sítio só.**
  `CHIP_ATRASO` / `CHIP_AVISO` / `CHIP_PAGO` / `CHIP_NEUTRO`, as barras
  `BARRA_*` e o `fmtEuro` vivem em `src/components/financeiro/estilos.ts` —
  vermelho em atraso, âmbar a vencer, verde pago, e uma barra de 3px à esquerda
  da linha a dizer o mesmo sem se ler nada, como em `OsMeusPagamentos`. As
  Quotas e os Encargos diziam a mesma coisa de maneiras diferentes. Estavam no
  topo de `FinancePage.tsx` e saíram para um módulo quando a Visão Geral passou
  a ficheiro próprio: um bloco que importasse constantes da página que o
  importa fecha um ciclo.
  **Os dois ecrãs eram, até 2026-09-09, `bg-white` opacos com `text-white`
  dentro** — o nome do jogador e o encargo inteiro invisíveis, brancos sobre
  branco. É a armadilha do `escurecer-tema.py` já descrita acima; foi a única
  ocorrência que restava em `src/` (o resto dos `bg-white` opacos são campos de
  formulário com tinta escura, fundos de emblema e botões de interruptor).
- **O Saldo Previsto no Fim da Época é o último ponto da linha do saldo, e mais
  nada.** A Visão Geral (`src/components/financeiro/VisaoGeralFinanceira.tsx`,
  saída do `FinancePage.tsx` a 2026-09-09) desenha o saldo mês a mês: até hoje
  o acumulado real dos movimentos, daí para a frente as quotas por pagar, o que
  falta de cada encargo e os Pagamentos Programados, cada um no seu prazo. O
  previsto era uma segunda conta à parte, e tinha um buraco — descontava as
  despesas avulsas já lançadas mas não somava as receitas avulsas já recebidas,
  por isso um patrocínio entrava em caixa sem mexer no previsto.
  **A ordem dos cartões é a das perguntas:** saldo, plano, o que está marcado
  para sair, como corre a época, como vai a cobrança — e só depois as
  repartições por categoria, que são consulta e não alerta. Saíram o "Total
  recebido" e o "Total pago" (são as duas parcelas do saldo, e estão inteiros
  mais abaixo) e a "Situação de Quotas dos Atletas", cuja lista de nomes é a do
  separador Quotas, que é onde se resolve.
- **O que se deve ao clube vive no `useEstadoPagamentos`, e mais em lado
  nenhum.** Quotas *e* encargos, com prazos: devolve a cor (vermelho com algo
  vencido, laranja a menos de `DIAS_DE_AVISO` — 8 — dias, nada em dia), a
  contagem e as listas. Alimenta o sinal de € do cabeçalho, a persiana que ele
  abre e o cartão "Os meus pagamentos" do Perfil — antes eram dois cálculos que
  podiam discordar, e o `usePlayerQuotaDebt` só via quotas vencidas: um encargo
  por pagar não aparecia em aviso nenhum.
  **Com um vencido e outro a aproximar-se manda o vermelho** — é o que precisa
  de ser tratado primeiro.
  É a conta de **uma** pessoa, a que tem sessão. A da tesouraria, de toda a
  gente ao mesmo tempo, é o `contasDosAtletas` (ver "Contas por atleta"): lê as
  quotas da vista, como o separador Quotas, e decide os encargos com o mesmo
  `prazoPassou` que este hook usa — são duas contas, mas com as mesmas
  regras. **E mostra-se a quem tem o papel de jogador**, não a
  quem "não é da equipa técnica": a faixa antiga testava `!eAdmin &&
  !eTreinador`, e metade da direção deste clube também joga.
  O texto de como se paga é o `COMO_PAGAR` do `SinalPagamentos`, um só para os
  dois sítios que o mostram.
- **A janela de atividade escreve-se sozinha, a partir do estado.** O gatilho
  `profiles_janela_de_atividade` (`supabase_janela_atividade_trigger_migration.sql`,
  aplicada a 2026-09-08) põe `quota_end_date` ao passar a **Inativo**, e ao
  voltar atualiza `quota_start_date` e limpa o fim; uma ficha nova começa a
  contar no dia em que é criada. **`injured` conta como ativo** — um lesionado
  continua sócio e continua a pagar. Está num gatilho e não no cliente porque
  há mais do que um sítio a escrever `status` (o formulário do Plantel e o
  botão de "Marcar lesionado"), e a quota é calculada a partir desta janela.
  **Uma data escrita à mão no mesmo UPDATE ganha sempre** — a condição compara
  `NEW` com `OLD` em vez de olhar só ao estado. Quem já cá estava ficou com
  2026-09-02, por decisão da direção.
- **A ficha do atleta mostra tudo o que a base tem; a edição é que é
  restrita.** Ver não é editar: a ficha (`?atleta=`, no Plantel) é de
  treinador/direção, a mesma gente que pode abrir o formulário — esconder-lhe
  campos ali não protegia nada e obrigava a entrar em modo de edição só para
  ler um telemóvel. Faltavam-lhe o email, o telemóvel, o tamanho de
  equipamento, o pé preferido, a janela de quota e os meses dispensados. **A
  ficha rápida do convocado (4a) e o plantel do jogador continuam pelo
  `v_players_public`** — essas não têm PII e não mudam.
- **Os documentos dos atletas vivem num bucket privado** (`documentos_atletas`,
  `supabase_documentos_atletas_migration.sql`, aplicada a 2026-09-26), numa
  pasta por ficha. Leem e escrevem o próprio e a equipa técnica — a repartição
  de `profiles`, que já dá ao treinador o número do cartão de cidadão. Para
  abrir um ficheiro pede-se um link temporário de uma hora (`<LinkDocumento>`,
  que o pede ao desenhar e não ao tocar — o Safari do iPhone bloqueia uma
  janela aberta depois de uma espera). Tudo em `src/lib/documentos.ts`.
  **Até 2026-09-26 iam para o `club_assets`, que é público**: um cartão de
  cidadão abria-se sem sessão, a chave anónima listava o bucket inteiro,
  qualquer conta substituía o ficheiro de outra, e uma política de INSERT com
  `WITH CHECK (true)` deixava qualquer conta escrever em qualquer bucket. A
  mesma migração fechou isso (as fotografias e os emblemas continuam a abrir
  pelo endereço público, que num bucket público não passa pela RLS).
- **Cada documento é uma linha de `documentos_atleta`, com até 4 ficheiros**
  (`supabase_documentos_por_epoca_migration.sql`, aplicada a 2026-09-26;
  decisões da direção nesse dia). Eram três colunas da ficha, um ficheiro de
  cada para sempre. Quatro tipos: **cartão de cidadão e proposta de sócio, um
  só por pessoa; apólice do seguro e atestado médico, um por época** — a do
  Financeiro. **Só se carrega para a época em curso**, e as anteriores ficam
  guardadas. Até 4 ficheiros por documento: a frente e o verso do cartão, as
  páginas da proposta (`caminhos text[]`, 1 a 4, `MAX_FICHEIROS`).
  **Quem decide a época, a hora e o autor é o servidor** — o gatilho
  `documentos_atleta_carimbar`, pela hora de Lisboa (`epoca_em_curso()`: a
  base corre em UTC, e na primeira hora de 1 de setembro contava ainda a época
  anterior). **As épocas passadas só a equipa técnica lhes mexe** — a linha e o
  ficheiro: pelo Storage, quem não é da equipa técnica só apaga ou sobrepõe
  ficheiros que já não estejam em documento nenhum (`documento_usa_ficheiro`),
  senão o congelamento guardava a linha e deixava apagar o que ela aponta. E
  **eliminar fichas passou a ser só da equipa técnica**: a regra deixava também
  eliminar a ficha "do meu email", nenhum ecrã o fazia, e a eliminação
  arrastava as convocatórias, as quotas pagas e os documentos.
  **O atleta só junta ficheiros da sua pasta, e a regra está no gatilho, não
  na RLS.** A leitura do bucket aceita também quem é dono da linha — depois de
  uma fusão de fichas o ficheiro fica na pasta da ficha antiga, e sem isso o
  atleta não abria o cartão de cidadão que a direção lhe carregou antes de ele
  ligar a conta. Por isso apontar uma linha para o ficheiro de outro não pode
  passar; e o gatilho, que vê o que a linha já tinha, deixa juntar o verso a
  esse cartão, que a RLS recusaria.
  **Na ficha e no Perfil é o `<BlocoDocumentos>`**: uma linha por documento,
  com o estado (quantos ficheiros e quando, ou "Em falta"), "Carregar" e
  depois "Acrescentar" até 4, cada ficheiro com o seu eliminar, e as épocas
  anteriores recolhidas, só para abrir. **Grava logo, e não com o "Gravar" do
  formulário** — eram campos da ficha, e quem saísse sem gravar deixava um
  ficheiro órfão e nenhum documento. Por isso saíram do formulário de editar
  atleta: carregam-se na ficha.
  **A fusão de fichas leva os documentos** (e, de caminho, os meses
  dispensados de quota, que se perdiam na cascata) — o `associate_my_profile()`
  não copiava as colunas, e um cartão de cidadão carregado pela direção
  perdia-se quando o atleta ligava a conta.
  **As três colunas antigas saíram na segunda parte**
  (`supabase_documentos_por_epoca_colunas_migration.sql`, aplicada a
  2026-09-26 depois do deploy): trouxe o que a app antiga ainda tivesse
  escrito (nada), tirou as colunas do `admin_merge_profiles()` e largou-as.
  `documentos.spec.ts` cobre os links, a época em curso e as anteriores, os 4
  ficheiros, o carregar e o eliminar, e o relatório.
- **Tudo se responde, treinos incluídos — mas o treino tem janela.**
  `convocatoriaFechada()` é o único sítio onde a regra vive. Um evento aceita
  resposta assim que deixa de ser rascunho e tem gente convocada; fecha com a
  ficha de jogo lançada ou passada a hora limite. **O treino abre
  `DIAS_JANELA_TREINO` (6) dias antes e fecha à hora a que começa** — não à de
  concentração, como os outros. São semanais e convocam automaticamente todos
  os aptos: sem janela, a Agenda e a Home tinham sempre um treino por
  responder e a pergunta perdia o efeito. Fora da janela o estado é
  `'ainda-nao-abriu'` e o texto di-lo, para ninguém pensar que perdeu o prazo.
  **E um treino nunca sobe ao cartão de cima da Home** — esse é dos jogos.
  (Regra revista a 2026-09-08: até aí os treinos não se respondiam de todo.)
- **Não há duas portas para o mesmo sítio.** A app tem cinco superfícies de
  navegação — a barra de baixo, o canto do cabeçalho, a folha do [+], o ecrã
  Clube e as ligações dentro das páginas — e um destino escolhe uma. O Perfil
  saiu da lista do Clube porque já é a fotografia do cabeçalho; fica lá o
  Plantel. **Os Comunicados saíram também (2026-09-25):** o sino leva ao
  ecrã `/announcements`, aberto a toda a gente — lê-se ali, e quem gere
  publica e edita no mesmo sítio, com o formulário recolhido atrás de
  "Escrever comunicado". Até aí o sino abria uma persiana com a mesma lista e
  o ecrã era só da gestão. **Abrir o ecrã é lê-los:** os que estavam por ler
  levam "Novo" nessa visita e passam logo a lidos.
- **A barra de quem gere é `Hoje · Agenda · [+] · Competição · Clube`.** O
  handoff dava o quarto lugar ao Plantel, e com isso o treinador chegava às
  classificações e às estatísticas um nível mais fundo do que o jogador, que as
  tem na barra. São os mesmos ecrãs, e quem treina consulta-os tanto ou mais; o
  Plantel passou para a lista do Clube, que é onde vive o resto da gestão. A
  barra acende o Clube também em `/team-management` e `/finance`, os dois
  destinos de gestão que ainda têm rota própria.
- **A gestão vive dentro do ecrã Clube, e não numa página à parte.** É o que o
  handoff manda — "a página Admin desapareceu: tudo o que era gestão vive no
  ecrã Clube, num bloco marcado com 🔒". As quatro áreas são secções do próprio
  Clube, abertas pelo `?ver=` (`dados`, `campos`, `adversarios`, `torneios`),
  cada uma um componente em `src/components/clube/`. Enquanto o backoffice
  existiu como página com separadores, três linhas do Clube caíam todas nela e
  **os campos não tinham porta nenhuma** — só se lá chegava pela fila de
  separadores lá dentro. O endereço `/admin` redireciona, com tradução do
  separador antigo, porque anda em links partilhados.
  **O índice arruma-se pelo que se vem cá fazer** (2026-09-25): *Equipa*
  (Plantel), *Época* (Eventos, Torneios — o de todas as semanas), *Direção*
  (Financeiro, Relatórios — dinheiro e dados pessoais, só `admin`) e
  *Configuração* (Adversários, Campos, Dados do clube — tocados uma vez). O
  cartão "Campo principal" saiu: repetia os Dados do clube, e o campo de casa
  ficou dito no subtítulo da linha Campos. **Uma secção da direção aberta pelo
  endereço por quem não é da direção cai no índice** — o `ProtectedRoute` do
  `/clube` deixa entrar o treinador. `clube.spec.ts` cobre os blocos e isso.
- **Relatórios (`/clube?ver=relatorios`, só da direção): o que se tira da app
  para fora.** Cada relatório abre num `EcraDetalhe` pelo `&relatorio=`
  (`src/components/clube/Relatorios.tsx`). O primeiro são as Contas por
  atleta, que eram o separador "Por atleta" do Financeiro: saíram de lá, não
  ficaram nos dois sítios, e `/finance?ver=atletas` redireciona (com a
  `&conta=`, se vier). O relatório carrega as mesmas tabelas e usa a mesma
  `contasDosAtletas()`, por isso diz o mesmo que as Quotas e os Encargos.
  **O segundo são os Documentos dos atletas** (`RelatorioDocumentos.tsx`):
  escolhe-se o documento — cartão de cidadão, proposta de sócio, apólice,
  atestado, ou a fotografia de perfil — e quem entra, e sai um `.zip` com os
  ficheiros de cada atleta (`RUI-CC.pdf`; com a frente e o verso,
  `RUI-CC-1.jpg` e `RUI-CC-2.jpg`). **A apólice e o atestado escolhem-se por
  época**, em pastilhas — a em curso e as anteriores que tenham documentos —,
  e a época vai no nome (`CSC-Atestado-2026-2027-….zip`). **E o relatório diz
  a quem falta**: os atletas no ativo sem o documento, numa lista à parte e
  fora do `.zip`, para a direção saber a quem o pedir. **Dois passos —
  preparar, e só depois descarregar ou partilhar** —, porque no iPhone a
  partilha nativa (`navigator.share` com ficheiros: email, WhatsApp) só abre
  logo a seguir a um toque, e o tempo de descarregar os documentos pelo meio
  fazia o Safari recusá-la. **Partilhar pergunta antes**: o ficheiro sai do
  controlo do clube com documentos pessoais dentro. **Cada entrega fica
  registada** em `exportacoes_documentos`
  (`supabase_exportacoes_documentos_migration.sql`, aplicada a 2026-09-26) —
  quem, quando, que documento e de que época, de quem e se descarregou ou
  partilhou —, e só pela função `registar_exportacao_documentos()`, que põe o
  `auth.uid()` e a hora ela própria: a tabela não tem política de INSERT, e um
  registo escrito pelo cliente podia dizer outra pessoa. Só a direção a lê e
  só a direção regista; o ecrã mostra as cinco últimas.
  `documentos.spec.ts` cobre a escolha, a época, a lista de quem falta, o
  conteúdo do `.zip`, a fotografia, a partilha com o aviso e o registo.
- **Um ecrã abre sempre no topo.** O `<SubirAoTopo>` (na moldura do router)
  põe a janela a zero a cada mudança de caminho e de `?ver=`. Numa app de
  página única o browser não repõe o scroll: quem estava no fim da Agenda e
  tocava no Plantel caía a meio da lista, sem cabeçalho. Está em
  `useLayoutEffect` e não em `useEffect` — o navegador pinta entre o render e o
  efeito, e via-se o ecrã novo a meio antes de saltar.
  **As fichas não passam por aqui**: `?event=`, `?atleta=`, `?jogo=`,
  `?campo=`, `?adversario=` e `?convocatoria=` também abrem no topo, mas quem
  trata disso é a `<AreaDoEcra>` — que, ao voltar, devolve a lista ao sítio de
  onde a ficha se abriu. Um salto ao topo no regresso perdia o lugar a cada
  ficha que se espreitasse. As persianas (`?conta=`) não mexem no scroll.
  `tests/e2e/topo-da-pagina.spec.ts` cobre as duas metades.
- **O cabeçalho da app é um só, e fica preso ao topo ao rolar**
  (`CabecalhoApp`, em `src/components/nav/`, montado no `Layout`, 2026-09-25).
  À esquerda o emblema, "CSC Veteranos" e a época (`getSeasonLabel`, a mesma
  regra do Financeiro); no canto o sinal de €, o estado clínico, o sino e a
  fotografia, por esta ordem. Era o cabeçalho da Home; os outros ecrãs
  desenhavam o canto no seu `<CabecalhoEcra>`, e o clube só se via na Home.
  **Preso ao topo** como a barra de baixo está presa ao fundo: o canto é para
  onde se olha à procura de comunicados e pagamentos, e não deve obrigar a
  voltar ao princípio de uma lista. Por cima da faixa é transparente; quando o
  conteúdo lhe passa por baixo ganha fundo (`csc-dark` translúcido, com
  desfoque) e uma linha. **O título do ecrã não sobe para lá** — rola com o
  conteúdo; a barra de baixo já diz onde se está.
  **8px entre as peças do canto:** com 12, a 390px e com o € no canto, o nome
  do clube cortava-se ("CSC Vetera…"). **A fotografia não leva lápis**: é
  sempre a mesma porta.
  O `<CabecalhoEcra>` de cada ecrã ficou com a sobrancelha (e o [+] de criar)
  numa linha e o título por baixo, com a largura toda — foi para isso que o
  canto saiu de ao lado do título, e continua a não haver nada ao lado dele
  (ver "O cabeçalho de um ecrã é um só"). `cabecalho.spec.ts` cobre o cabeçalho (o mesmo nos ecrãs, preso
  ao rolar, o nome inteiro a 390px com o €) e `larguras.spec.ts` que nenhum
  título passa da coluna, a 390 e a 360px.
- **A prova escolhida na Classificação vai no endereço** (`?torneio=`), como o
  separador vai no `?ver=`. Sem isso não havia como ligar a uma classificação
  em concreto, e a ficha do adversário — onde um adversário pode estar em mais
  do que uma prova — só podia mandar quem clicasse para a primeira da lista. A
  prova que vem no endereço ganha à escolha automática enquanto existir, senão
  um link para uma prova já terminada caía na primeira em curso.
- **Uma equipa de torneio mostra-se pela sigla e pelo emblema** — nunca pelo
  nome por extenso, que numa tabela de dez colunas sai truncado a meio. O
  `equipaDoTorneio()` de `src/lib/classificacao.ts` é o único sítio que decide
  isso, e a gestão do torneio usa-o também. **A sigla de um adversário é a que a direção
  escreveu na ficha** (`opponents.initials`), e só na falta dela é que se
  recorre ao `formatOpponentSigla()`: esse é para os placares apertados, recusa
  espaços e corta a seis letras — de "Clube Atletismo do Montijo" faz "CADM",
  que ninguém escreveu. O emblema do próprio clube vem de `club_settings`, e
  não de um ficheiro estático nem de um `null` fixo, que era o que punha o
  escudo genérico na linha do clube.
- **Um jogo de prova diz em que jornada conta, e é obrigatório.** Escolhido o
  torneio no evento, aparece ao lado o número da jornada; sem ele não se
  grava. É essa jornada que espelha o jogo em `tournament_matches`
  (`sincronizarJogoNaJornada`, em `src/lib/jornadaDoJogo.ts`): ao criar nasce
  "por realizar", e **a ficha de jogo lança o resultado nos dois sítios ao
  mesmo tempo**. A linha espelhada traz `event_id` — por isso não há como
  duplicar, e na Classificação essa linha não se edita à mão (o resultado vive
  na ficha). Uma linha que a direção já tenha escrito à mão para o mesmo
  encontro é **adotada** em vez de duplicada.
  Antes disto, o nosso jogo simplesmente não entrava na tabela: a
  `StandingsPage` procurava-o em `events` com `status = 'finished'` e
  `home_away = 'casa'`, e **nenhum desses valores existe no esquema**
  (`event_status` é 'agendado'/'concluído'/'adiado'/'cancelado';
  `match_location_type` é 'home'/'away'/'neutral'). A condição nunca deu
  verdade uma única vez, e quem quisesse o jogo na classificação escrevia-o
  outra vez à mão. Esse caminho morto saiu da conta.
  **Casa e visita são as do evento**, não as nossas: num jogo fora,
  `home_score` é o do adversário — é assim que a app inteira lê o placar.
- **A conta da classificação vive em `src/lib/classificacao.ts`**, e mais em
  lado nenhum. Esteve dentro da `StandingsPage`, e por isso o cartão da Home
  só sabia dizer quantas jornadas havia: copiar para lá as cem linhas dos
  desempates dava duas tabelas que podiam discordar. Junto com ela mudaram-se
  o `equipaDoTorneio()` e, para uma página não ser dependência de um cartão da
  Home, as siglas (`src/lib/siglas.ts` — a `CalendarPage` continua a
  exportá-las para quem já as importava de lá).
  **A janela da Home é `janelaDoClube()`:** cinco linhas em torno da nossa,
  com a posição real, porque num resumo não cabem doze equipas e a que se
  procura é sempre a do clube. **E só entram provas com `status = 'ativo'`** —
  uma prova agendada leva a um ecrã vazio.
- **A segunda fase é um grupo novo com inscrições novas** (`SegundaFase`, em
  `components/clube/`, aberta por "Criar 2.ª fase" na Classificação). Os
  apurados vêm marcados pela classificação e a direção corrige-os; o calendário
  todos contra todos sai do `lib/segundaFase.ts`. As linhas da primeira fase
  não se mexem, e por isso **o clube tem uma `tournament_teams` por fase** —
  nunca procurar "a nossa equipa" com um `find` na prova inteira. Um evento
  liga-se a uma linha só: o mesmo adversário aparece nas duas fases, e o jogo
  por realizar herdava o resultado do primeiro.
  **Quantos passam é regra da prova** (`promotion_spots`, "Apurados Fase
  Final"): 4 por grupo dão uma série de 8. **A da Sideline cria-se sozinha**
  (`garantirSegundaFaseSideline`) quando alguém da equipa técnica abre a prova,
  com as oito equipas do calendário oficial da Liga Gold; se as fichas não as
  deixarem reconhecer, vale a tabela, e só com os dois grupos fechados — todos
  os pares com resultado. O calendário (`lib/ligaGoldCalendario.ts`) põe-se nos
  jogos uma vez (`calendario_oficial_aplicado`), sem apagar jogos nem
  resultados. **A hora não está na base:** a dos nossos é a do evento, a dos
  outros a do calendário, enquanto o dia for o oficial. **Os nossos jogos vão
  para a Agenda** (`criarEventosLigaGold`, uma vez por fase, ao abrir a prova ou
  a Agenda): publicados e sem convocatória, por isso sem aviso a ninguém. A criação, uma vez só: a marca `segunda_fase_criada` nas regras é posta num
  UPDATE condicional antes de criar. Sem apurados certos fica o botão. **A Home
  só muda de fase no dia do primeiro jogo** (`grupoComecou`).
  `segunda-fase.spec.ts` cobre-o.
- **As jornadas de um grupo veem-se uma de cada vez**, escolhida em pastilhas
  (a pastilha é navegação, e por isso fica à vista). Abertas todas, uma prova
  de dez jornadas a seis jogos punha mais de sessenta linhas entre a tabela de
  um grupo e a do seguinte. Abre na jornada em foco: a primeira com jogos por
  realizar, ou a última quando está tudo lançado; um ponto dourado na pastilha
  marca as que ainda têm resultado por lançar.
  **O resultado escreve-se na própria linha** — tocar no jogo abre ali os dois
  números, a data e o apagar. O lápis e o caixote em cada linha eram dois
  quadrados cinzentos por jogo, e o que se lê numa lista de jornadas é o
  resultado.
- **Os controlos do mês vivem dentro do cartão do calendário**, com o "Hoje"
  entre as duas setas — não no cabeçalho do ecrã, longe do que mudam e
  encostados ao funil dos filtros. **E o mês passa com o dedo:** um arrasto
  lateral sobre o cartão avança ou recua. O gesto exige 45px de desvio
  horizontal **e** que esse desvio valha uma vez e meia o vertical — o gesto
  natural nesta página é rolar para baixo, e um calendário que mudasse de mês a
  meio de um scroll era pior do que não ter gesto nenhum. As setas ficam: um
  gesto não chega ao teclado nem a quem usa leitor de ecrã.
- **Nas Quotas há dois estados: ou se deve, ou se está em dia.** Devedor é
  quem tem um mês cujo prazo já passou (`status = 'late'` em
  `v_quota_status`); todo o resto está em dia, **incluindo quem tem meses por
  pagar** — a quota de março paga-se em março, e devê-la em setembro não é
  dever nada. Havia uma terceira pastilha, âmbar, com "9 por pagar", que punha
  em aviso quem não devia um cêntimo ao lado do vermelho de quem devia mesmo.
  **A lista abre pelos devedores e ordena cada grupo por nome** — a vista vem
  por número de camisola, e procurar alguém assim é ler os vinte. Cada grupo é
  uma `<section>` com nome, e não uma pilha de cartões: banda em cima com o
  estado, a contagem e (nos devedores) o total por receber, e os atletas como
  linhas separadas por um fio lá dentro. Vinte e dois cartões com moldura,
  fundo e um vão de 12px entre cada dois eram uma parede onde não se
  distinguia nada.
  **A linha diz uma coisa só:** a barra de estado, o nome e, à direita, o que
  interessa ao grupo — quanto se deve, para quem deve; os meses pagos, para
  quem está em dia. Tinha barra, pastilha, contagem por extenso e o número da
  camisola num círculo com aro dourado, quatro maneiras de dizer o mesmo.
  **A grelha dos meses lá dentro continua com três cores**, e é outra
  pergunta: ali interessa separar o mês que já venceu do que ainda não chegou.
- **Na Visão Geral, cada bloco é uma banda com o título e o resumo.** O
  `<Bloco>` de `VisaoGeralFinanceira.tsx` — `<section>` com nome, banda em
  cima, conteúdo por baixo — é a mesma forma dos grupos das Quotas, das
  categorias dos Pagamentos Programados e dos meses das Despesas. Os títulos
  flutuavam dentro do cartão, à mistura com o conteúdo, e o número que resume
  o bloco andava ora ao lado do título ora numa linha de rodapé atrás de um
  traço.
  **O resumo de uma banda soma as linhas que tem por baixo.** Nas repartições
  por categoria era o `totalReceived`/`totalExpenses`, uma segunda conta da
  mesma coisa vinda de outro caminho: uma banda que não bata certo com a sua
  própria lista mente. O "Outras" recolhe o que fica fora do top 5, por isso a
  soma das linhas *é* o total.
- **As despesas e receitas leem-se por mês.** Um bloco por mês, do mais
  recente para o mais antigo, com o saldo do mês na banda e, dentro, o dia, a
  descrição, a categoria e o valor. Era uma fila de caixas cinzentas iguais,
  uma por lançamento, com a data por extenso repetida em todas e os valores em
  `emerald-400`/`red-400`, que não são as cores do clube. **A descrição quebra
  em vez de cortar** — com o valor e os botões ao lado, "Lavandaria dos
  equipamentos" saía "Lavandaria dos equipam…", e é a descrição o que se lê
  primeiro numa linha de caixa.
  **E apagar um lançamento pergunta primeiro**, pelo `<ConfirmModal>` que já
  guardava os encargos e os pagamentos: era o único caixote da página que
  despejava logo, e uma despesa apagada por engano só se recupera
  escrevendo-a outra vez.
  **Os participantes de um encargo seguem a mesma regra**, dentro do encargo
  aberto: deve-se quando o prazo já passou e ainda falta pagar, e antes do
  prazo ninguém deve nada. Eram quatro pastilhas — "pago", "falta X", "deve
  X", "por pagar X" — de três cores, numa lista por ordem de inscrição. A
  linha fica com o nome e o valor em falta, e o "N por pagar" saiu do resumo
  do encargo: a banda dos devedores diz quantos são e quanto falta.
- **Marcar um mês de quota não devolve a lista ao topo.** O `fetchAll()` do
  Financeiro põe `loading` e a página passa a ser só o rodopio: o documento
  encolhe, o browser perde a posição, e quem estivesse no décimo atleta
  voltava ao princípio a cada mês que marcasse. As escritas de quota
  recarregam com `fetchAll(true)`, sem rodopio — a gravação já se vê na
  pastilha, que fica desativada enquanto grava.
- **Pagar um Pagamento Programado pergunta primeiro, e apagar a despesa
  desfaz o pagamento.** Um toque na linha em Despesas/Receitas lançava logo a
  despesa e dava o encargo por pago; apagar a despesa só desfazia metade — a
  chave estrangeira punha o `payable_transaction_id` a NULL e o `payable_paid`
  ficava `true`. Foi assim que o seguro de 700 € saiu da lista a 2026-09-24,
  com o valor a pagar trancado no formulário ("Já pago ao terceiro") e a
  Previsão a contar uma saída que não estava em lado nenhum. Hoje o toque abre
  um `<ConfirmModal>`, e o gatilho `transactions_desfazer_pagamento`
  (`supabase_desfazer_pagamento_programado_migration.sql`, aplicada a
  2026-09-24) repõe o encargo — e a tranche de torneio, que tinha o mesmo
  defeito — quando a despesa que o pagou é apagada, venha o apagar de onde
  vier. **O "pago" é consequência de a despesa existir**, e por isso vive na
  base e não no cliente.
  **O valor a pagar ao terceiro acompanha o total cobrado enquanto for igual a
  ele.** Acrescentar atletas ao seguro subia o que se cobra (25 € × 33) e
  deixava o que se paga à seguradora nos 700 € de quando eram 28. Escrever
  outro valor solta-o — o terceiro pode cobrar outra coisa —, e o formulário
  diz então quanto se cobra, com um botão para o usar.
- **Contas por atleta (Relatórios, `?relatorio=contas`): quem deve o quê, e o mesmo
  em texto para o WhatsApp.** Três secções — Em dívida, A pagamento, Pago — e
  um atleta aparece em cada uma onde tiver alguma coisa. É de propósito: cada
  banda soma as linhas que tem por baixo, e agrupar cada atleta pelo seu pior
  estado punha na banda "A pagamento" um total que não era o que estava a
  pagamento. **Em dívida** é a quota `late` da vista e o encargo com o prazo
  passado; **a pagamento** é só o encargo dentro do prazo — as quotas não
  entram, pela razão das Quotas; **pago** são os meses pagos e o que entrou de
  cada encargo, e um encargo pago em parte fica nas duas. A conta de um atleta
  abre por cima (`?conta=`). As contas vivem em
  `components/financeiro/contasDosAtletas.ts`, e a mensagem sai das mesmas
  linhas que o ecrã desenha (`textoDaLista`, `textoDaConta`) — diz o que o ecrã
  diz. Vai pelo `wa.me/?text=` (no telemóvel abre a app, no computador o
  WhatsApp Web) ou copiada; a partilha da lista mostra a mensagem antes de
  sair, porque leva nomes e valores para o grupo da equipa.
  `contas-por-atleta.spec.ts` cobre-o, com o texto inteiro das mensagens.
- **Um prazo é o último dia** (`prazoPassou` e `diasAtePrazo`, em
  `lib/finance.ts`): no próprio dia ainda se está a tempo, e conta-se em dias
  de calendário, nunca com a hora. O separador Encargos comparava `new Date() >
  new Date(due_date)` — meia-noite UTC, uma da manhã em Lisboa — e dava por
  devedor, às dez da manhã do dia do prazo, quem o sinal de € ainda dizia "a
  vencer". **Os Pagamentos Programados**, o que o clube paga a terceiros,
  tinham as duas falhas ao mesmo tempo: a banda da Visão Geral comparava com a
  hora de agora e dizia "1 em atraso" no dia do prazo, com a linha lá dentro a
  dizer "Vence hoje"; a lista normalizava a meia-noite local, que acerta em
  Lisboa mas não a oeste de UTC — nos Açores, no inverno, o prazo de hoje era
  ainda a véspera às onze da noite. A mesma função decide agora o separador
  Encargos, o sinal de €, as contas por atleta e os Pagamentos Programados
  (com os seus 30 dias de aviso). `financeiro.spec.ts` cobre os dois fusos.
- **Uma fila de separadores que não cabe mostra que há mais**
  (`<FilaSeparadores>`): do lado onde há separadores escondidos, a fila
  desvanece-se e aparece uma seta que rola para lá. O desvanecer é uma máscara
  sobre a própria fila — ela assenta na faixa verde, e um degradê da cor do
  fundo via-se ali como uma mancha. O Financeiro tinha uma fila feita à mão com
  pastilhas, que são de filtros (`aria-pressed`), cortada no fim de um
  separador sem nada a espreitar: quem lá chegava via quatro e não sabia que
  havia sete.
  **O realce do ativo mede o `right` a partir da parte visível** (`clientWidth`)
  e não do fim do conteúdo: com o `scrollWidth`, numa fila que rola a aresta
  direita caía à esquerda da esquerda e o realce não aparecia. A Competição,
  com três separadores que cabem, nunca o mostrou. **E a fila só volta a
  centrar o ativo quando alguma coisa mudou** — o ativo, a largura, o conteúdo
  —, senão desfazia a rolagem de quem a rolou à mão; a medição do
  `document.fonts.ready` de um ativo antigo é ignorada. Os testes que tocam na
  seta esperam pelo `document.fonts.ready`: o Archivo a chegar alarga os
  separadores, e aí recentrar é o certo.
- **Meses dispensados de quota (ecrã 3c): a fila segue a época, não o
  calendário.** Começa em `season_start_month` e dá a volta aos doze meses. Os
  que o clube inteiro não paga (`financial_settings.quota_excluded_months`) e os
  que caem fora da época ficam **bloqueados e riscados** — ninguém os paga, e
  antes eram pastilhas normais que gravavam uma dispensa sem efeito nenhum.
  E **só o admin lhes mexe**: a ficha é de treinador e admin, mas
  `quota_exemptions` só aceita escrita de admin (RLS), por isso um treinador
  carregava numa pastilha e levava com 42501 ao gravar.
  **Uma dispensa desconta na previsão de receita.** O cliente já a respeitava
  (`getPlayerQuotaMonths`, `usePlayerQuotaDebt`), mas a previsão do Financeiro
  vem da vista `v_quota_status`, que não conhecia `quota_exemptions` e gerava
  linha com `expected_amount` para meses dispensados — corrigido a 2026-09-08
  em `supabase_quota_exemptions_reporting_migration.sql`, aplicada (2530 € →
  2420 € em produção). **Uma regra de quota escrita no cliente tem de ser
  escrita também na vista**, como já acontece com `financial_season()` e
  `getSeasonLabel()`.
- **Na Home, o próximo jogo é o título do ecrã.** A data em sobrancelha
  dourada, os dois clubes em 44px sobre a faixa verde e a linha do que falta
  vivem fora do cartão de vidro, que começa nos emblemas — é o cartão 4a, e é
  o que faz a Home abrir no jogo em vez de abrir num bloco de informação. Duas
  consequências: o herói vai **dentro** da página do carrossel (com dois jogos
  marcados, arrastar tem de mudar o título e o cartão ao mesmo tempo), e a
  `<FaixaTopo>` da Home é mais alta — 340px contra os 250px do resto —, altura
  que vem do `Layout` pela rota e não de uma segunda faixa desenhada pela Home,
  que sobreporia dois conjuntos de blocos inclinados.
  **Debaixo de cada emblema vai o nome do clube por extenso** (2026-09-26),
  e não "Casa"/"Fora": isso já o diz a linha por baixo do título ("· em
  casa"), e o nome é o que diz de quem é cada emblema — o título só tem as
  siglas. Quebra em vez de cortar, e o "VS" alinha-se ao meio dos emblemas,
  não da coluna.
- **O cartão de evento da Agenda desenha-se como o cartão do jogo da Home**:
  bandas de largura inteira separadas por uma linha — emblemas com o "VS"
  vazado a dourado, as duas horas divididas, o campo com a morada por baixo do
  nome, e o pedido de resposta na faixa dourada com "Sim, vou / Não posso". Não
  são caixas arredondadas soltas dentro de um `p-5`: o mesmo jogo aparecia de
  duas maneiras conforme o ecrã. Um emblema em falta desenha um escudo e nunca
  as iniciais — quem identifica o clube é a linha de baixo.
  **Debaixo de cada emblema vai o nome do clube por extenso**, como na Home
  (2026-09-26): tinha a sigla e "Casa"/"Fora", e o onde se joga passou para
  uma pastilha no cabeçalho do cartão ("Em casa", "Fora", "Campo neutro"), ao
  lado do "Amigável" — ao contrário da Home, a Agenda não o dizia em mais
  lado nenhum. `calendario.spec.ts` cobre-o.
- **"Aniversários deste mês" é uma fila de fotografias, não uma frase**
  (decisão de 2026-09-26, `src/components/home/Aniversariantes.tsx`). Era um
  `<CartaoSimples>` isolado com um ícone pequeno e uma linha de texto a
  concatenar nomes ("Nuno a 12 · Paulo faz anos hoje"), do mesmo tamanho
  apagado de uma nota de rodapé — ao lado do "Último jogo" e das "Provas em
  curso", que têm o seu próprio `<EtiquetaSeccao>` em maiúsculas pequenas.
  Passou à mesma forma: título de secção por cima, cartão por baixo, e dentro
  dele uma fila com scroll horizontal de uma fotografia por pessoa (ou a
  inicial do nome, sem fotografia). **Continua a ser um cartão só** — a fila
  corre por dentro dele, e não uma miniatura por pessoa como cartão irmão, que
  violaria a mesma regra que já vale nos Eventos e nos Torneios.
  **A pastilha sobre a fotografia é a idade que a pessoa faz, não o dia do
  mês** — a primeira versão punha ali o dia, e lia-se como o número da
  camisola (a mesma bola redonda a marcar o atleta, em todo o resto da app).
  A idade (`anoDeHoje - ano de nascimento`) é a conta que interessa num
  aniversário; o dia e o mês (`DD/MM`) continuam por baixo do nome, como data.
  **Quem faz anos hoje tem o aro dourado e o rótulo "Hoje"**, em vez da data
  — é o sinal de destaque da app (o mesmo do "Modificar evento", abaixo) a
  dizer quem se quer ver primeiro. O dia, o mês e o ano saem do texto
  `AAAA-MM-DD` sem passar por `new Date()`, como o `fmtData` — a versão
  anterior fazia `new Date(birth_date).getMonth()`, que funciona em Lisboa mas
  seria a mesma armadilha do fuso horário se algum dia se corresse a oeste de
  Greenwich.
- **O "Modificar" é dourado quando é a ação principal; "Eliminar" fica sempre
  vermelho.** O `<BotaoIcone>` ganhou a prop `destaque` (decisão de
  2026-09-26): no dossier de convocatória dos Eventos, "Modificar evento" e
  "Eliminar evento" tinham o mesmo cinzento neutro lado a lado, e as duas ações
  liam-se com o mesmo peso — sem nada a dizer que editar é o que se faz mais e
  eliminar é o passo sem volta. `editar-evento.spec.ts` cobre-o.
- **A convocatória é o que está em `callups`, e mais nada — não se filtra por
  elegibilidade.** Quem foi convocado apto e ficou lesionado ou inativo antes do
  jogo continua na lista, marcado com o seu estado (`impedimento` no
  `<CallupRow>`); tirá-lo é decisão da equipa técnica, e há um botão para o
  fazer de uma vez. A persiana da Agenda tinha aqui um
  `filter(isPlayerEligible)` e as consequências foram todas medidas no jogo de
  12/09/2026: o cartão dizia "22 convocados" e a persiana 19; os 3 lesionados
  não apareciam e por isso não havia como os tirar; e a recusa de um deles
  sumia das contagens — uma resposta a menos numa base que tem nove.
  **Esconder linhas nunca é a forma de dizer que estão desatualizadas.**
- **Quem escolhe quem joga é quem treina.** O cartão da Agenda e a persiana do
  evento tinham uma segunda regra, mais larga do que a do
  `getMyCallupForEvent`: sem convocatória minha, inventavam-me uma sempre que
  eu fosse **jogador**, fosse qual fosse o evento. Num treino isso é a regra do
  clube, que convoca automaticamente todos os aptos; num **jogo** dava a
  qualquer jogador a pergunta "Contamos contigo?" sem a equipa técnica o ter
  chamado, e responder inscrevia-o na convocatória. Hoje a regra é uma só, a do
  `getMyCallupForEvent`: convocatória automática só em treino e convívio, a
  quem o `isPlayerEligible` deixar entrar.
  **Quem pode ser convocado depende do tipo** (confirmado pela direção a
  2026-09-26): **num convívio, toda a gente** — treinador, direção e
  lesionados, só os inativos ficam de fora; **num jogo ou num treino, só
  jogadores aptos**. É o `isPlayerEligible` (Agenda e Eventos) e o
  `impedimento` do `EditarEvento`, que dizem o mesmo; `convocatoria.spec.ts`
  cobre o treinador e o lesionado nos dois tipos.
  **E o painel não desaparece, diz porquê** — "Não estás nesta convocatória",
  ou a razão de a convocatória inteira estar fechada. Calado, quem abre um jogo
  não distingue "não fui chamado" de "a app não está a funcionar", e a
  diferença entre as duas é um telefonema ao treinador.
- **De jogos sem convocatória avisa-se só do próximo** (`idDoProximoJogo`, em
  `lib/eventos.ts`; decisão de 2026-12-30), na Home e no cartão da Agenda. O
  calendário de uma prova entra todo de uma vez, e um aviso por jogo ficava
  aceso até maio. Os convívios avisam todos.
- **A minha convocatória é a que tem o meu `id`, e mais nada.** A app
  procurava-a também pelo **nome** e pelo **email** do atleta, em seis sítios
  entre a Agenda e os Eventos. É a mesma falha que a identidade por email já
  tinha fechado do lado da associação de conta, ainda viva do outro lado: o
  nome repete-se entre sócios e o `profiles.email` é escrevível pelo próprio,
  por isso nenhum dos dois identifica ninguém. `player_id` referencia
  `profiles.id`, que é o `auth.uid()`, e chega.
  Não era um buraco de segurança — a RLS recusa a escrita numa linha que não é
  da pessoa —, era pior de outra maneira: a app dava a resposta de um homónimo
  como sendo minha, e responder não fazia nada. **E num sítio era destrutivo:**
  o `handleToggleCallup` encontrava a linha por nome e **apagava-a**, por isso
  tirar um homónimo da convocatória apagava a do outro, com a resposta dele
  dentro. `convocatoria.spec.ts` cobre-o com dois Joões Silva — verificado que
  o teste falha com o defeito reposto.
- **A contagem de quem respondeu é de quem gere, e o atleta recebe o prazo.**
  Ao lado de "Contamos contigo?" estava "0 confirmados", e na persiana
  "Convocatória (22) · 0 confirmados · 22 pendentes" — numa base com 1191
  convocatórias por responder, é o que o atleta lia quase sempre: a prova de
  que ninguém responde, no momento em que lhe pedimos que responda. A regra já
  valia nas pastilhas do cabeçalho do cartão e faltava nestes dois sítios.
  No lugar da contagem, o `textoPrazoResposta()` (`src/lib/eventos.ts`) diz o
  que faltava e a app sempre soube: **"Responde até terça, 17h00"**, calculado
  do mesmo valor que fecha a convocatória. Dentro da persiana, o atleta vê os
  "sim" enquanto houver algum e nada quando não há; o quórum e a procura de
  convocados são ferramentas de quem monta a convocatória e ficaram só para
  quem gere. Veio da crítica de 2026-09-11; `convocatoria.spec.ts` cobre-a.
- **Onde é o evento decide-se no `localDoEvento()`, e o campo ganha.** O cartão
  da Agenda dava precedência ao `location` escrito à mão e devolvia a morada
  vazia; a persiana do mesmo evento fazia o contrário, e a consulta do Maps
  seguia a do cartão. Com os dois preenchidos, o cartão dizia um sítio e a
  persiana dizia outro — a única informação deste ecrã que, errada, leva
  alguém a conduzir para o lado errado. O `location` é hoje a exceção, para
  eventos sem campo na base.
- **Um dia sem eventos não desenha painel nenhum.** O painel do dia dizia "Sem
  eventos neste dia" e ocupava 160px por baixo do calendário — e, como a
  Agenda abre no dia de hoje e o clube tem 52 eventos por época, era a
  primeira frase do ecrã em quase todos os dias do ano. Medido antes: nenhum
  pixel de nenhum evento ficava acima da dobra num telemóvel de 727px. É
  também resposta a uma pergunta que ninguém fez — o dia não foi escolhido,
  foi o de hoje.
- **A regra dos 44px é sobre o que se toca, não sobre o que se vê.** Os três
  círculos do canto do cabeçalho têm 36 a 38px de desenho e não podem crescer
  sem desmanchar a fila; a classe `.alvo-toque` (`src/index.css`) estica-lhes a
  caixa clicável para 44px com um pseudo-elemento, sem mexer num pixel. Foram
  medidos dez alvos abaixo do mínimo na Agenda a 2026-09-11, incluindo as setas
  do mês (36px), as do carrossel de convocatórias (28px) e o fechar das
  persianas (36px). **Medir, e não confiar na classe:** um `w-9 h-9` não avisa
  ninguém.
- **A Agenda abre no que está por realizar** (`ESTADO_POR_OMISSAO`), não em
  "Todos": a lista é ordenada por data e a época tem meses feitos, por isso
  abrir em tudo era abrir num jogo de janeiro. Isto é o ponto de partida e não
  um filtro posto por alguém — o `temFiltros` mede-se a partir daqui, o funil
  não acende só por a app ter aberto, e o "Limpar" volta a este estado.
  **O filtro de tempo é da lista e não do calendário do mês:** o mês desenha
  `eventosDoCalendario` (todos os filtros menos o tempo) e a lista
  `filteredEvents`. Aplicá-lo aos dois apagava os pontos dos dias já passados
  do próprio mês que se está a ver, e escolher o dia de um jogo da semana
  anterior respondia "Sem eventos neste dia". Como o passado deixa de estar na
  lista, há duas saídas para ele que têm de continuar a existir: o "Ver
  realizados" ao lado do título e o vazio "Nada por realizar" — sem eles o
  histórico fica sem porta, com o filtro escondido atrás do funil.
- **Procura à vista, tudo o resto atrás do funil.** É a forma de todos os
  ecrãs de lista: uma caixa de procura e, ao lado, o botão do funil que abre a
  persiana com os filtros. **Uma pastilha à vista é navegação; o que filtra
  fica escondido.** Havia três formas ao mesmo tempo — a Agenda e os Eventos
  com as pastilhas de tipo à vista, as Fichas e o Plantel com a procura, as
  Estatísticas sem nada —, e o mesmo filtro, o tipo de evento ou de jogo,
  estava à vista num ecrã e escondido no outro. Na Competição era pior: uma
  fila de pastilhas de filtro por baixo da fila de separadores, iguais a olho.
  **O funil só acende quando alguém mexeu no que estava**, e o que ele esconde
  escreve-se por baixo: um filtro que não se vê é um filtro que se esquece, e
  depois a lista parece vazia sem razão. O ponto de partida de cada ecrã não
  conta como filtro — a Agenda abre em "Por realizar" e as Estatísticas em
  "Oficiais", e o funil fica apagado.
  As Estatísticas não têm procura porque não há lá texto para procurar; ficam
  só com o funil.
- **A cor de um tipo de evento vive em `CORES_TIPO`** (`src/lib/eventos.ts`,
  desde a vaga 5), num sítio só. O ponto do calendário e a pastilha do cartão
  diziam a mesma coisa em tons diferentes — o convívio era `csc-azul-texto` no
  ponto e `blue-300` no rótulo —, e o dossier dos Eventos pintava o jogo de
  azul e o convívio de roxo, com a Agenda a pintar o jogo de vermelho.
- **Não há cores da paleta do Tailwind fora dos gráficos** (vaga 5,
  2026-09-26). Eram 163 (`emerald-*`, `amber-*`, `red-*`, `blue-*`…) e
  passaram aos tokens: verde → `csc-light`/`csc-verde-texto`, vermelho →
  `csc-red`/`csc-vermelho-texto`, âmbar → `csc-gold`, azul →
  `csc-blue`/`csc-azul-texto`. O "âmbar a vencer" do dinheiro é hoje o
  dourado do clube. **A exceção são as paletas categóricas dos gráficos**
  (`RECEITA_CORES`, `DESPESA_CORES` no Financeiro, os Encargos na Visão
  Geral): cinco categorias precisam de cinco tons, e o clube tem três. E a
  bolha verde da pré-visualização do WhatsApp nas Contas por atleta, que
  imita o WhatsApp de propósito. Os toasts deixaram os quatro gradientes
  (verde-azulado, rosa, âmbar, cinzento) e são a superfície da app com a cor
  do tipo na moldura.
- **Filtrar uma lista tem uma forma só, o `<ProcuraEFiltros>`**
  (`src/components/`; decisão de 2026-09-26): a procura (`<CaixaProcura>`),
  o funil `Filtros` que acende, a linha de resumo com o "Limpar", e um lugar
  para o [+]. Sem texto para procurar — Estatísticas, Classificações — o
  lugar da caixa fica com uma `legenda` ("A contar: Oficiais"). Havia três
  formas ao mesmo tempo: cinco cópias à mão do padrão (Agenda, Eventos,
  Fichas, Plantel, Contas por atleta, cada uma com o seu nome no funil —
  "Pesquisa e filtros", "Filtros e apresentação"), os mosaicos da
  convocatória com um "Limpar Filtro" à parte, e nas Classificações um botão
  com ar de etiqueta ("AGENDADOS E ATIVOS ⌃") com o organizador da prova
  colado ao lado, a ler-se como parte do filtro. O estado das provas passou
  para o funil e o organizador para baixo das pastilhas.
  **Três formas, e só três:** filtrar é o funil; escolher o que o ecrã mostra
  (prova, fase, jornada) são pastilhas à vista; e os **contadores que
  filtram** são o `<Mosaicos>` (`src/components/ui`) — a exceção à regra do
  funil, porque o número é o resumo do ecrã. **Tocar no mosaico aceso volta
  a todos**, na convocatória e no Plantel, e não há botão de limpar à parte.
  Uma caixa de procura dentro de um bloco (a convocatória, o editar evento,
  fundir fichas) é a `<CaixaProcura>`, sem funil — a de fundir fichas tinha a
  lupa branca sobre o campo branco.
  `procura-e-filtros.spec.ts` cobre o funil em todos os ecrãs de lista, as
  Classificações e os mosaicos.
- **Uma data sem hora escreve-se com o `fmtData()`** (`src/lib/datas.ts`),
  nunca com `new Date(x).toLocaleDateString()`: a data `AAAA-MM-DD` é a
  meia-noite UTC, e a oeste de Greenwich sai o dia anterior. Prazos,
  pagamentos, janela de quota, nascimento e validade do cartão passaram a
  ele; um instante com hora (`published_at`, `date_time`) continua no
  `toLocaleDateString`. O euro é o `fmtEuro()`, e mais nenhum `Intl` à mão.
- **O toque vibra `light`; o resultado vibra pelo toast.** O `toast.*` já
  chama o `triggerHaptic` do seu tipo (`ToastContext`), por isso um
  `triggerHaptic('success')` antes de um `toast.success` vibrava duas vezes —
  o Financeiro e a Classificação faziam-no em cinco sítios. O `triggerHaptic`
  à mão é para o gesto (`light`, ou `warning` antes de uma ação destrutiva).
- **Eliminar é o verbo de tudo o que se apaga** (decisão de 2026-09-25): no
  botão, no título da confirmação ("Eliminar encargo") e no botão que
  confirma ("Sim, eliminar encargo"), e no toast ("Encargo eliminado.").
  "Apagar" e "Remover" saíram. **Tirar** fica para desfazer uma pertença que
  não apaga nada — um atleta da convocatória, uma equipa de um grupo.
- **O que é frequente e reversível faz-se logo e desfaz-se no toast.** Tirar
  um atleta da convocatória e desmarcar um mês de quota não perguntam: o
  `toast.comAnular()` mostra "Anular" durante 7 s e repõe a linha. Eliminar
  uma entidade (evento, encargo, categoria…) pergunta sempre, pelo
  `<ConfirmModal>`.
- **Um erro diz-se em português, pelo `mensagemDeErro()`** (`lib/erros.ts`).
  Os toasts colavam o `error.message` do Supabase — "new row violates
  row-level security policy…" — com cinco remendos diferentes para quando
  vinha vazio. Os códigos do Postgres (42501, 23505, 23503…) e as falhas de
  rede traduzem-se; o original vai para a consola.
- **As três listas do plantel inteiro leem-se da mesma maneira.** Plantel,
  Quotas e Encargos mostram as mesmas pessoas, e mostravam-nas de três
  maneiras: no Plantel uma bola verde com o número, nas Quotas um número
  apagado ao lado da barra, nos Encargos nada. A `<LinhaAtleta>`
  (`src/components/ui`) é a linha das três — **a bola verde com o número é de
  todas, a fotografia e a posição são só do Plantel**, que é o ecrã onde a
  pergunta é quem é a pessoa; nos outros dois é quanto deve.
- **Uma lista de atletas lê-se por ordem alfabética do nome da camisola**
  (`compararPorCamisola`, em `src/lib/eventos.ts` — o nome que se mostra, o
  do `getPlayerDisplayName`: camisola, senão alcunha, senão nome; decisão de
  2026-09-26). Em todo o lado: o Plantel, a convocatória, o editar evento, a
  ficha de jogo, as Quotas, os participantes de um encargo, as Contas por
  atleta. Havia seis ordens — número de camisola, nome completo, a camisola
  sem a alcunha, a ordem da base —, e a mesma pessoa mudava de sítio conforme
  o ecrã. **Os rankings ordenam-se pelo número** (as estatísticas, os
  melhores marcadores) e usam esta ordem só como desempate; o número de
  camisola continua a ser uma das ordens do Plantel, escolhida no funil.
  `listas-do-plantel.spec.ts` cobre-o, com um atleta primeiro pelo nome e
  último pela camisola.
- **Na linha do Plantel, a letra pequena são as posições, em sigla.** "PL",
  "DCE · MC", "GR" — as mesmas siglas do campo (`siglaDaPosicao`, em
  `src/lib/posicoes.ts`), e os dois pontas de lança dão "PL" os dois, como lá.
  Tinha o nome por extenso à frente da posição, a competir com a alcunha logo
  por cima, e "Ponta de Lança (Esq)" enchia a linha. Quem não joga não tem
  posições e fica sem letra pequena — o grupo já diz que é da equipa técnica ou
  da direção.
- **O Plantel agrupa por perfil, e quem tem vários conta pelo primeiro desta
  ordem: jogador, treinador, direção.** Metade da direção deste clube também
  joga, e quem joga aparece entre os jogadores. Os inativos ficam num grupo à
  parte no fim, como já estavam. **A ordem por omissão passou a ser o nome**: o
  handoff pedia o número de camisola, mas com a lista agrupada a numeração já
  não corre seguida, e procurar um nome numa lista por número é lê-la toda. O
  número continua a ser uma das ordens, na persiana dos filtros.
  `tests/e2e/listas-do-plantel.spec.ts` cobre as duas coisas.
- **Um número de atletas conta quem joga, não as fichas** (`eJogador()`, em
  `src/lib/papeis.ts` — a mesma regra do agrupamento: tem o papel de
  jogador). Os mosaicos do Plantel diziam "Aptos 29" num clube de 34 membros
  somando o treinador e a direção, e o Clube dizia "N atletas" pela mesma
  conta. Tocar num mosaico mostra os **jogadores** nesse estado. A mesma falha
  estava em dois sítios que faziam mais do que contar: os convocados
  automáticos dos treinos na Agenda e nos Eventos listavam também quem não
  joga, e a sincronização de treinos do Plantel **escrevia** convocatórias na
  base para o treinador que passasse a apto. Hoje os três usam a regra do
  `isPlayerEligible`. `listas-do-plantel.spec.ts` cobre as contagens.
  **Quem passa a apto entra sozinho nos treinos futuros, e quem fica
  lesionado ou inativo sai deles — mas só quem joga.** A regra vive no
  `sincronizarTreinosFuturos()` (`src/lib/treinosFuturos.ts`), usado pelo
  Plantel e pelo botão de estado clínico das Definições. Eram duas cópias, e
  a das Definições não olhava a quem joga: chegaram a estar na base 237
  convocatórias de treino de treinadores e direção, nenhuma respondida,
  apagadas a 2026-09-26. O "acrescentar" do dossier dos Eventos também só
  mostra quem o `isPlayerEligible` deixa entrar no tipo do evento.
  `convocatoria.spec.ts` cobre as Definições nos dois casos.
- **O cabeçalho de um ecrã é um só, pela mesma ordem** (`<CabecalhoEcra>`,
  decisão de 2026-09-26): o "‹ Origem" (`voltar`, quando se veio de outro
  sítio), a linha da sobrancelha com o [+] no canto (`acoes`), o título, e
  por baixo, por esta ordem, separadores, mosaicos e a procura com o funil.
  Havia onze formas. **A linha da sobrancelha existe sempre, com 48px** — só
  aparecia com sobrancelha ou [+], e o círculo esticava-a: o título caía
  colado ao "‹ Clube" nos Torneios e 120px abaixo no Plantel. **Todos os
  ecrãs têm sobrancelha**, com o contexto: o mês na Agenda, as contagens no
  Plantel e nos Eventos, a época no Financeiro, o bloco do índice nas secções
  do Clube (Configuração, Época, Direção), o tipo nas fichas. O "‹" vai
  dentro do cabeçalho (`voltar`) e não solto por cima, senão cada página
  punha o seu espaço entre os dois. **E a margem por baixo também é do
  cabeçalho** (20px): cada ecrã passava a sua — 4, 12, 16 ou 24px —, e no
  Tailwind 4 o `space-y` do contentor é uma margem por baixo com
  especificidade zero, por isso o `mb-1` do Plantel colava-lhe os mosaicos ao
  título. Não se passa `mb-*` ao `<CabecalhoEcra>`. A Home é a exceção: lá o
  título é o próximo jogo.
  **Criar tem um botão só, o `<BotaoCriar>` em círculo, no canto da
  sobrancelha** — em todos os ecrãs, haja ou não filtro. Estava em cinco
  sítios: ao lado da sobrancelha (Plantel), ao lado da procura (Campos,
  Adversários, Torneios), numa barra dourada por cima da procura (Eventos,
  que tinham perdido o título), numa barra feita à mão no meio do conteúdo
  (Comunicados, Encargos), e em lado nenhum. As secções do Clube recebem o
  cabeçalho já montado (`PropsDaSeccao`, em `components/clube/seccao.ts`) e
  juntam-lhe o seu [+].
  **Um cartão não repete o cabeçalho:** o "Eventos & quórum · A mostrar 45 de
  49" dentro da lista dos Eventos saiu. O Perfil deixou de ser o único ecrã
  sem título principal — o nome curto é o título, e a fotografia fica com o
  nome completo por baixo.
  `cabecalho-ecra.spec.ts` mede a altura do título em doze ecrãs e a posição
  do [+] em sete — verificado que falha no código de antes.
- **O plantel lê-se de `v_players_public`, não de `profiles`.** Tudo o que mostre
  colegas de equipa — listas, convocatórias, fichas de jogo, estatísticas — usa a
  vista, que só tem colunas de equipa. `profiles` fica para a própria ficha e para o
  Plantel (treinador/admin), onde os dados pessoais são o assunto.
- **A folha do [+] abre o formulário, e não a lista.** Cada opção leva à
  página que sabe criar a entidade, com a intenção no endereço (`?criar=…`), e
  a página tem de a ler: os Eventos abrem o formulário no tipo escolhido, os
  Torneios abrem o gestor da prova a decorrer. O parâmetro sai do endereço a
  seguir (`replace`), senão recarregar volta a atirar a pessoa para dentro de
  um formulário. Durante uns meses as páginas ignoraram o parâmetro e caíam na
  lista — quem escolhia "Jogo" ficava na gestão de eventos sem nada a dizer que
  faltava um toque. `tests/e2e/folha-criar.spec.ts` cobre os três tipos.
- **Os golos dos atletas têm de bater certo com o resultado.** Somar mais do
  que o resultado é impossível e a ficha recusa gravar; somar menos pergunta
  antes, porque um autogolo do adversário conta para nós e não tem marcador. A
  conta aparece à vista enquanto se escreve, e não só ao carregar em Guardar.
  Sem isto gravou-se um 2-1 com quatro golos repartidos pelos jogadores, e
  esses números alimentam as estatísticas e — desde que o jogo se espelha na
  jornada — também a classificação. **Os nossos golos são os da visita quando
  jogamos fora**: `home_score` é o da casa do jogo, não o nosso.
- **Guardar um evento leva à convocatória** — um ecrã, o passo 2 de criar
  (era persiana até 2026-09-25), com "‹ Eventos" no lugar do "Agora não" e as
  ações presas ao fundo por cima da barra —, e é lá que as linhas de `callups`
  são escritas — em mais lado nenhum do fluxo de criação
  (`ConvocatoriaAoCriar`, ecrãs 4f/4g). Era um bloco no meio do formulário, e
  ter dois sítios a escrever a mesma tabela é como se perde a conta de quem
  está chamado.
- **Uma ficha com nome próprio é um ecrã; a persiana é para espreitar.** O
  detalhe do evento, a ficha de atleta, o dossier de convocatória, a ficha de
  jogo e as fichas do adversário e do campo abrem num `<EcraDetalhe>`
  (`src/components/EcraDetalhe.tsx`): "‹" para onde se volta, o cabeçalho de
  sempre com o nome como título principal, e o scroll da janela. Continuam no
  endereço (`?event=`, `?atleta=`…), portanto há link próprio e o retroceder do
  browser volta à lista (ver Riscos, ponto 6).
  Até 2026-09-25 eram persianas (`VistaDetalhe`, apagada), e a revisão de
  acessibilidade desse dia mediu o custo: um diálogo modal a 90% da altura,
  sem título principal nem regiões para um leitor de ecrã saltar; com o texto
  a 200% sobrava uma fresta; e o que se abria lá dentro empilhava diálogo sobre
  diálogo. **Ficam persiana** os filtros, a folha do [+], partilhar, os
  alertas, o convite aos avisos, os pagamentos do próprio, a ficha rápida do
  convocado e a conta de um atleta na Tesouraria (`?conta=`) — o pormenor de
  uma linha, quando o trabalho é a lista.
  **A lista não se desmonta, esconde-se.** A página fica montada — dados,
  estado, o cartão tocado — e a `<AreaDoEcra>` (no `Layout`) põe-lhe a classe
  `.pagina-por-baixo`: altura zero e `visibility: hidden`. A ficha desenha-se
  ao lado, por portal. Ao voltar, a lista reaparece onde estava e o foco volta
  ao cartão que a abriu. **Os diálogos da página continuam a ver-se** por cima
  da ficha porque são todos `fixed` e a classe lhes devolve a visibilidade —
  um diálogo novo que não seja `fixed`, ou um `display: none`/`aria-hidden` na
  página por baixo, levava-os com ela.
  **As fichas empilham-se:** a ficha de jogo abre-se a partir do dossier do
  evento como o ecrã seguinte, e só a de cima se vê.
  **Um formulário longo também é ecrã; o modal é para uma pergunta** (revisão
  de 2026-09-25). Criar e editar atleta, evento, torneio e encargo, editar a ficha de jogo e os grupos de uma prova
  abrem num `<EcraDetalhe>`: o "‹" passa pelo `tentarFechar()` do guarda, e o
  gravar fica no fim do formulário — ou preso ao fundo, por cima da barra
  (`sticky bottom-[108px]`), quando há uma lista comprida pelo meio. Aberto a
  partir de uma ficha, fica por cima dela e o "‹" volta à ficha, em vez de a
  fechar primeiro. **Ficam modal** as confirmações, o aviso de alterações, o
  campo e o adversário rápidos (vivem por cima de um formulário), criar campo
  e adversário, novo grupo, nova jornada e editar comunicado — meia dúzia de
  campos, no máximo. Fundir fichas passou a persiana: é escolher numa lista.
  **Estes formulários não vão no endereço**, como não iam como modais — e por
  isso **o retroceder do browser é o "‹"**: com `ecraDeFormulario: true` no
  `useAlteracoesPorGravar`, o formulário regista-se no `SaidaGuardadaProvider`
  (`useEcraDeFormulario`) e o retroceder fica onde está e chama o
  `tentarFechar()` — fecha se estiver limpo, pergunta se não. Antes saltava-lhes
  por cima: fechava a ficha de baixo e deixava o formulário aberto sobre a
  lista, ou saía da página sem perguntar. Uma navegação para a frente (a barra
  de baixo) só pára com alterações por gravar, e aí também é o guarda do
  formulário que pergunta; depois de sair, toca-se outra vez.
  `alteracoes-por-gravar.spec.ts` cobre os dois casos.
- **O "‹" é o retroceder do browser, e diz para onde vai** (vaga 2 da
  auditoria de design, 2026-09-25 — `docs/auditoria-design-2026-09.md`).
  Havia três comportamentos para a mesma seta: as fichas tiravam o parâmetro
  com `replace` (e deixavam uma entrada morta no histórico), as do Clube com
  `push` (e o retroceder a seguir **reabria** a ficha), e uma ficha aberta de
  fora da sua lista voltava à lista e não à origem — o jogo tocado na Home
  dizia "‹ Agenda" e caía na Agenda, com o retroceder a levar à Home.
  Hoje uma ficha no endereço fecha-se pelo `useVoltarDaFicha(chaves, lista)`:
  com uma entrada anterior nesta visita (`haEntradaAnterior()`, pelo
  `history.state.idx` do data router) faz `navigate(-1)`; aberta por um link,
  tira os parâmetros com `replace` e cai na lista. **Quem abre uma ficha de
  fora da lista dela passa `state={{ origem }}`** (`nomeDoEcra()`, em
  `lib/rotas.ts`), e o "‹" diz esse nome. O mesmo vale para as rotas abertas
  pelo Clube (Plantel, Eventos, Financeiro): o `<VoltarAOrigem>` só aparece
  com origem, e **um `replace` nesses ecrãs tem de passar o `state` adiante**,
  senão o "‹ Clube" desaparece ao trocar de separador. O Perfil volta ao ecrã
  de onde a fotografia foi tocada. `voltar.spec.ts` cobre-o.
- **Uma linha que se toca não leva `›`.** O cartão ou a linha já diz que se
  toca; a seta aparecia em metade das listas e faltava na outra metade. O
  `ChevronDown` de expandir no sítio fica — esse diz outra coisa.
- **Um evento e a sua convocatória editam-se num sítio só: os Eventos**
  (decisão de 2026-09-26). A Agenda e a Home mostram o evento; a única
  escrita que lá fica é a resposta do próprio. Quem gere tem, no fim do
  evento na Agenda, o "Editar nos Eventos", que abre o mesmo evento no
  dossier (`/events?convocatoria=`) com `state.origem`, e o "‹" volta ao
  evento na Agenda. Saíram da Agenda o editar, o eliminar, o lançar a ficha
  de jogo, as ações por convocado e o "Tirar" de quem ficou sem condições —
  eram duas portas a escrever a mesma tabela, com ferramentas diferentes em
  cada uma.
  **A convocatória desenha-se com o `<BlocoConvocatoria>`**
  (`src/components/callups/`), o que era da Agenda: cabeçalho com as
  contagens, quórum, procura, o aviso dos sem condições e a lista. Nos
  Eventos leva `acoes` (e o acrescentar); na Agenda vai sem elas, e cada
  linha diz a resposta numa pastilha.
- **Editar um evento é um componente só, o `EditarEvento`**
  (`src/components/eventos/`). Havia duas cópias, uma por página, e gravavam
  coisas diferentes para a mesma edição: a Agenda escrevia o `location` com
  campo escolhido e intitulava o jogo sem o adversário, os Eventos apagavam o
  `max_players` e perguntavam sempre se reenviavam os pedidos. O componente
  tem o seu estado e a sua gravação: data e hora separadas (como o criar),
  "Jogo vs Adversário", a formação e as ocorrências da ficha preservadas na
  descrição, as regras da prova (inscritos, suspensos, limite de convocados,
  exceções de idade), e a pergunta de reenvio só com convocados num evento
  publicado. A convocatória lá dentro segue a regra de cima: é o que está em
  `callups`, e um convocado que ficou impedido aparece marcado.
  `editar-evento.spec.ts` entra pela Agenda, salta para os Eventos e verifica
  o corpo do PATCH campo a campo; `convocatoria.spec.ts` verifica que a
  convocatória na Agenda só se lê.
  `tests/e2e/ecra-detalhe.spec.ts` cobre o contrato — título com foco,
  nenhum diálogo, voltar pelo "‹" e pelo browser, o foco de volta ao cartão.
- **Um deploy com a app aberta não pode acabar num ecrã em inglês.** Cada
  página é um `React.lazy` com hash no nome; o push para a `main` troca os
  hashes e a janela que ficou aberta pede ficheiros que já não existem
  ("Failed to fetch dynamically imported module"). O service worker piorava:
  com `autoUpdate` e `cleanupOutdatedCaches`, o SW novo apagava a cache antiga
  com a página antiga ainda a correr. `src/lib/atualizacaoDaApp.ts` recarrega
  em três momentos — `vite:preloadError`, o `errorElement` das rotas
  (`EcraDeErro`, em `App.tsx`) e o `controllerchange` do SW — **mas uma vez
  só** (15 s em `sessionStorage`): um ficheiro que não existe mesmo dava um
  ecrã a piscar para sempre, e à segunda falha mostra-se o ecrã com o botão.
  **E nunca por cima de um formulário por gravar**: o `SaidaGuardadaProvider`
  avisa o módulo, e a recarga espera que se grave ou descarte.
  `tests/e2e/versao-da-app.spec.ts` cobre as duas metades.
- Comentários e strings de UI em português.
- Assets públicos são referenciados com o prefixo literal `/csc-vet/` (não com
  `import.meta.env.BASE_URL`).

## Riscos conhecidos (revisto em 2026-09)

1. **~~P1 — Qualquer autenticado lê a ficha completa de toda a gente.~~ Corrigido em
   2026-09-02** (`supabase_rls_profiles_migration.sql`, aplicada). Havia uma política
   `FOR ALL ... USING (true)` que, por serem as permissivas somadas por OR, dava leitura
   *e escrita* de todas as fichas a qualquer conta. Hoje: a própria ficha e a equipa
   técnica. Verificado na base — admin vê 27, jogador vê 1.
   A contrapartida no cliente está feita: as leituras de plantel passaram para a vista
   `public.v_players_public` (nome, alcunha, camisola, número, foto, posição, estado,
   papéis — sem IBAN, NIF, morada, contactos ou notas médicas), incluindo as
   convocatórias e estatísticas que trazem o jogador aninhado. A tabela `profiles` fica
   para a própria ficha (AuthContext, Definições), para a associação de conta e para o
   Plantel, que é de treinador/admin.
2. **~~Crítico — escrita anónima em `profiles` pela vista do plantel.~~ Corrigido em
   2026-09-02** (`supabase_rls_v_players_public_migration.sql`, aplicada).
   `v_players_public` é SECURITY DEFINER (é o que lhe permite servir o plantel depois
   de `profiles` estar fechada) e, sendo uma vista simples, é automaticamente
   atualizável — e os privilégios por omissão davam INSERT/UPDATE/DELETE a `anon`. Ou
   seja, a chave anónima do bundle público dava escrita direta em `profiles` sem
   sessão, incluindo `role = 'admin'`. Hoje: só `SELECT`, e só a `authenticated`.
   **Lição para vistas novas:** uma vista SECURITY DEFINER sobre uma tabela protegida
   precisa sempre de `REVOKE ALL` + `GRANT SELECT` — a RLS da tabela base não a cobre.
   **A mesma lição vale para funções:** `REVOKE ALL ... FROM PUBLIC` não chega — este
   projeto tem *default privileges* no schema `public` que concedem `EXECUTE` a `anon`
   e `authenticated` diretamente em toda função nova, não via `PUBLIC`. Uma função
   interna (não pensada para RPC) precisa de `REVOKE ALL ... FROM anon, authenticated`
   explícito. Apanhado em 2026-09-02 no `_merge_profile_references` do ponto 3 — ver
   `get_advisors(security)` do Supabase, que sinaliza isto.
3. **~~P1 — Associação de conta a jogador partida.~~ Corrigido em 2026-09-02**
   (`supabase_profile_merge_migration.sql` +
   `supabase_profile_merge_security_fix_migration.sql`, aplicadas). `associate_my_profile()`
   referia `public.tournament_players`, tabela que nunca existiu neste esquema — a função
   rebentava a meio sempre que a associação automática (por email, telefone ou nome)
   chegava a esse ponto, desfazendo os passos já feitos (é uma transação implícita só).
   Confirmado nos logs: o login do André Couto às 20:56:13 gerou o erro
   `relation "public.tournament_players" does not exist` um segundo depois. Corrigida a
   lista de tabelas (com `insurance_payments` e `announcement_reads`, que a função
   original não cobria e por isso perdiam-se em CASCADE DELETE ao apagar a ficha antiga).
   De caminho, criado `admin_merge_profiles()` para o admin fundir duas fichas à mão —
   ver Plantel, "Fundir com Outra Ficha" — e corrigida (na segunda migração) uma falha de
   autorização introduzida nessa própria função: `IF get_user_role() <> 'admin'` não
   dispara quando `get_user_role()` é `NULL` (chamada anon, ou conta sem perfil ainda) —
   `<>` com `NULL` dá `NULL`, e um `IF` com condição `NULL` em plpgsql conta como `FALSE`.
   **Lição:** uma guarda de autorização em plpgsql tem de usar `IS DISTINCT FROM`, nunca
   `<>`/`=`, quando o valor comparado pode ser `NULL`.
4. **~~P1 — Escalada de privilégios na UI pela etiqueta em `medical_notes`.~~ Já não
   se aplica** (verificado na base em 2026-09-06). O texto anterior dizia que um
   jogador podia injetar `<!--roles:admin-->` nas suas notas médicas e ganhar a UI de
   admin. Entretanto passou a existir a coluna `profiles.roles`, que
   `extractRolesFromProfile()` lê **primeiro** e só ignora se vier vazia — e está
   preenchida nas 28 fichas. Mudá-la está travado: a política de UPDATE do próprio
   tem `WITH CHECK (… AND role = get_user_role() AND NOT (roles IS DISTINCT FROM
   get_user_roles()))`. A etiqueta é hoje um resto, alcançável só numa ficha com
   `roles` vazio, que não existe.
   **~~O que ficava por apertar.~~ Corrigido em 2026-09-06**
   (`supabase_seguranca_insert_execute_migration.sql`, aplicada). A política de
   INSERT era `WITH CHECK (auth.uid() = id OR equipa técnica)` e não dizia nada sobre
   `role` — uma ficha criada pelo próprio podia nascer admin. Ninguém lá chegava,
   porque o gatilho `on_auth_user_created` cria a ficha com `role = 'player'` no
   mesmo instante em que a conta nasce e um INSERT do próprio bate na chave primária
   (zero contas sem ficha); mas esse gatilho engole os seus erros com um `EXCEPTION
   WHEN OTHERS` e `profiles.email` é NOT NULL, por isso uma conta sem email deixaria
   a ficha por criar e a porta aberta. Hoje o WITH CHECK exige que uma ficha criada
   pelo próprio nasça `role = 'player'` e `roles = {player}`. Verificado: inserir
   como admin dá 42501, inserir como jogador — o que a app faz — passa.
8. **~~P1 — Documentos de identificação num bucket público.~~ Corrigido em
   2026-09-26** — ver "Os documentos dos atletas vivem num bucket privado".
   **Lição para o Storage:** um bucket público serve os ficheiros a quem tiver
   o endereço, e a política de `SELECT` para `public` deixa ainda listá-los; o
   que é pessoal vai para um bucket privado, com links temporários.
7. **~~Funções SECURITY DEFINER chamáveis sem sessão.~~ Corrigido em 2026-09-06**
   (mesma migração). Sete funções estavam expostas em `/rest/v1/rpc/…` à chave
   anónima. Tinham guarda interna, mas a guarda é a segunda linha de defesa.
   **Completa a lição do ponto 2:** ali o problema era o EXECUTE estar concedido
   *diretamente* a `anon`/`authenticated`, e um `REVOKE ... FROM PUBLIC` não chegar.
   O inverso também é verdade — o Postgres concede EXECUTE a `PUBLIC` em toda a
   função nova, e `anon` herda de lá. **Uma função nova precisa de
   `REVOKE ... FROM PUBLIC, anon` e de um `GRANT` explícito a quem a deve chamar.**
   `handle_new_user`, sendo gatilho e não RPC, saiu da API para os dois lados.
   **E leva sempre `SET search_path`** — `public` se ler tabelas, vazio se só usar
   o que é do `pg_catalog`. Sem ele a função resolve os nomes pelo caminho de
   quem a chama. As quatro que o herdavam (`nome_do_mes`, `nome_mes_ano`,
   `nome_palavras` e o gatilho `profiles_janela_de_atividade`) ficaram com o
   caminho vazio a 2026-09-26 (`supabase_funcoes_search_path_migration.sql`,
   aplicada, com os mesmos resultados antes e depois); o `get_advisors` deixou
   de as marcar.
5. **P2 — Ficheiros grandes:** `CalendarPage` tem ~3100 linhas e `EventsPage` ~2900.
   Não há modais escritos à mão sem acessibilidade — todos passaram pelo `<Modal>`,
   `<ConfirmModal>`, `<UnsavedChangesModal>` ou pelo hook `useModalA11y`. Até
   2026-09-25 isto não era verdade para três: os grupos e equipas de uma prova
   (passaram a ecrã) e dois avisos de instalar a app que ninguém importava
   (apagados).
   O redesenho parte-os por secções à medida que cada área é tocada — não como
   refactor à parte.
6. **~~P2 — O retroceder do browser nem sempre fecha a persiana.~~ Corrigido em
   2026-09-09.** A causa não era o `React.lazy`, como se tinha concluído: era as
   persianas guardarem a sua própria abertura em **estado**, sincronizado do
   endereço por um efeito com o objeto dos parâmetros nas dependências. Quando a
   identidade desse objeto não mudava, o efeito não corria — o endereço perdia o
   `?event=` e a persiana ficava aberta por cima da lista.
   **A abertura de uma persiana deriva-se do endereço durante o render**, nunca
   se copia para estado:
   `const aberta = Boolean(searchParams.get('event'))`. O conteúdo (o evento, a
   ficha) esse fica retido, para a persiana poder deslizar para fora antes de
   desaparecer. Foi assim que as fichas do adversário e do campo nasceram, e são
   as únicas que nunca falharam.
   Medido depois da correção: `vista-detalhe` (hoje `ecra-detalhe`) e `dialogos`, nos dois perfis, com
   `--retries=0 --repeat-each=3` — 126 execuções, zero falhas. Antes eram ~7%.
   **Com a causa resolvida, o `React.lazy` voltou às cinco páginas** que tinham
   sido tiradas dele, e o arranque desceu de ~157 kB para ~64 kB comprimidos.
   O `tests/e2e/ecra-detalhe.spec.ts` é o que impede isto de voltar. (A regra
   de derivar a abertura do endereço continua a valer com as fichas passadas a
   ecrã.)

**A identidade de uma pessoa é o endereço de email, e mais nada.** Uma conta liga-se
à ficha que a direção criou quando — e só quando — o email do registo é igual ao
email da ficha; se não houver ficha com esse email, a conta fica por ligar e é a
direção que resolve no ecrã 3d (ou corrige o email na ficha, que resolve também
para a próxima vez). `supabase_identidade_por_email_migration.sql`, aplicada a
2026-09-07.

O email que conta é o de **`auth.users`**, verificado pelo Supabase. Nunca o de
`public.profiles`: a política de UPDATE da própria ficha só guarda `role` e
`roles`, por isso o `email` e o `phone` da própria ficha são escrevíveis pelo
cliente e não provam identidade nenhuma. Era por aí que entrava a falha que esta
migração fechou — `associate_my_profile()` aceitava também o telefone como prova,
e bastava pôr no telefone da própria ficha o número de um sócio, ir buscar o `id`
dele a `v_players_public` e chamar a função para lhe absorver a ficha (NIF, IBAN,
morada, notas médicas) e apagar a original. Saiu também a prova pelo primeiro e
último nome, que confundia homónimos.

**Consequências no cliente, para não voltarem a aparecer:** o `AutoAssociationModal`
foi apagado — com o email como chave a correspondência é certa e o `AuthContext`
liga-a sozinho, não há nada para confirmar, e o modal oferecia escolher *qualquer*
ficha do plantel. As sugestões de fusão do Plantel e as coincidências do ecrã 3d
também são só por email. **Nenhum caminho de ligação pode voltar a usar telefone
ou nome.**

**`profiles` são as pessoas do clube, não os atletas.** Há quem jogue, quem jogue
e treine, quem jogue e dirija, e quem não jogue de todo — um treinador, alguém da
direção. Uma ficha sem número de camisola nem posição **não** é uma ficha por
ligar: pode muito bem ser a de quem não entra em campo.

Isto tem consequência em dois sítios, e nos dois a regra é a mesma: **decidir só
por colunas que o próprio não pode escrever.** São elas `role` e `roles` (a
política de UPDATE da própria ficha impede mudá-los) e `jersey_number` e
`position` (no Perfil são só de leitura, e não vão no que o próprio guarda).
`birth_date` e `member_number` **não servem**, por muito que pareçam: as
Definições deixam o próprio escrevê-los, e bastava preencher o aniversário para
se deixar de ser contado. Idem telefone, fotografia e alcunha — e, desde
2026-09-08, **também o tamanho de equipamento e o pé preferido**, que passaram
a ser editáveis pelo próprio (estavam no mesmo bloco travado, e para mudar de
tamanho era preciso pedir à direção). O que fica travado no Perfil é só o que a
equipa técnica atribui: posições, funções e número de camisola.

- `public.admin_contas_por_ligar()` (`supabase_contas_por_ligar_migration.sql`,
  aplicada a 2026-09-07) alimenta o ecrã 3d. Chamava-se `admin_contas_sem_atleta()`
  e olhava a camisola, o sócio, o nascimento e a posição — listava o treinador do
  clube como "conta sem atleta". Hoje exige também que o clube nunca tenha contado
  com a pessoa: sem convocatórias, sem estatísticas, sem quotas.
- `useFichaPorLigar()` (`src/components/FichaPorLigar.tsx`) decide se o ecrã 11a
  substitui a Home. Faz o teste das colunas de graça e, só para quem passa, vai
  confirmar à rede que não há convocatórias — porque aqui um falso positivo não é
  uma linha a mais numa lista, é a app inteira que desaparece.

**Sobre o `.env` e a chave anónima.** O `.env` deixou de ser versionado (`cdf2187`) mas
continua no histórico, e a chave que lá está tem `role: anon` — é pública por desenho:
o Vite injeta-a no bundle que qualquer visitante do site descarrega. Rodá-la não muda
nada, porque a nova volta para o mesmo sítio público. O que protege os dados é a RLS,
ou seja, o ponto 1. Nunca foi versionada uma `service_role` — essa sim seria crítica e
teria de ser rodada de imediato.

## Regras de trabalho

- **O que cada coisa faz em produção** — não há staging nem base de
  desenvolvimento:
  - **push a `dev`** → nada. É a branch de integração; não faz deploy.
  - **push a `main`** → deploy da app no GitHub Pages (`deploy.yml`, com lint,
    unitários e build antes).
  - **`apply_migration` / SQL de escrita / deploy da Edge Function** → produção
    **no instante**, seja qual for a branch. É manual e é do Backend.
  - o `avisos.yml` corre de 15 em 15 minutos a partir da branch por omissão.
- **Fluxo de deploy** (coordenador; desde 2026-12-06, a partir do
  `docs/playbook-agentes-e-qualidade.md` do IronHealth):
  1. `git add <ficheiros>` — nunca `git add -A` nem `git commit -a`.
  2. Commit e push de `dev-claude`.
  3. `git fetch`, ver o lock de `dev`, merge em `dev` e push **por SHA**
     (`git push origin <sha>:refs/heads/dev`) sem pedir autorização.
  4. `main` **só com autorização explícita e fresca** do utilizador, nunca
     reaproveitada de pedidos anteriores, e depois do agente
     `.claude/agents/pre-deploy-reviewer.md` sobre `git diff origin/main...dev`.
  5. Nunca commit nem push direto em `main`.
  6. O hook demora (a bateria e2e inteira no push a `main`, ~13 min): correr o
     push em background, com timeout longo, e não fazer commits enquanto corre.
- **O portão é o `.githooks/pre-push`** (ativo com `git config core.hooksPath
  .githooks`): lint, unitários, build, e2e (os specs alterados e o fumo dos
  diálogos; a bateria inteira para `main`), aviso de backend e revisão por
  `claude -p`, que só bloqueia com um 🔴 recebido. `git push --no-verify` só
  por decisão do utilizador. O CI (`ci.yml`) repete lint, unitários, build e o
  `deno check` da função nas branches `dev*`.
- **Uma migration é produção quando é aplicada, não quando chega a `main`.**
  Ordem: contrato fechado → Backend aplica (com pedido do utilizador) → app
  integrada → `main`. Tirar uma coluna vai em duas partes: a app deixa de a
  usar em `main`, e só depois a base a larga.
- **Lock de sessão:** `.claude-session-lock.<branch>.json` na raiz, com commit.
  Ao começar, `git fetch` e ler `origin/<branch>:.claude-session-lock.<branch>.json`;
  com o `heartbeatAt` de há menos de 45 min, parar e perguntar ao utilizador.
  Senão, escrever o lock no primeiro commit e fazer push cedo; atualizar o
  `heartbeatAt` em cada push. Antes de push a `dev`, ver também o lock de `dev`.
- **Cada worktree corre o e2e na sua porta** (`E2E_PORT`: 5174 coordenador,
  5175 Frontend, 5176 Backend) — com `reuseExistingServer`, duas na mesma porta
  testavam o mesmo Vite, e o código de outra worktree dava verde.
- A branch de integração `redesign` foi apagada a 2026-09-09 (ficou 44 commits
  atrás); entre essa data e 2026-12-06 trabalhou-se em PRs direto contra a
  `main`. A `dev` existe para que a `main` só ande com pedido.
- Antes de cada commit: `npm run lint`, `npm run build` e `npm run test:e2e` têm de
  passar. **Ler o código de saída do Playwright, e não a última linha:** um
  `npm run test:e2e | tail -6` devolve o estado do `tail` e esconde as falhas.
- **A bateria corre com três workers e 60s por teste** (`playwright.config.ts`).
  Com os workers por omissão — metade dos dez núcleos — cada um é um Chromium,
  todos partilham um só Vite, e as falhas apareciam sempre nas asserções com
  prazo: o foco a entrar numa persiana, uma desmontagem de contexto a estourar
  os 30s. Medido a 2026-09-10: cinco falhados e oito instáveis antes, zero e
  zero depois, e a bateria passou de 12,6 a 6,7 minutos.
- **Não esperar por `networkidle` quando há uma asserção a seguir.** É uma
  promessa sobre a rede inteira, e basta um pedido pendurado — uma fotografia,
  um tipo de letra — para nunca chegar; era o que estourava os prazos em
  `ficha-atleta.spec.ts`. Esperar pelo elemento que o teste vai usar diz a
  mesma coisa e não depende da rede.
- Qualquer alteração de UI tem de ser verificada em janela **estreita e larga**: em
  ambas tem de aparecer a mesma coisa, centrada. Diferenças entre as duas são bug.
  **`tests/e2e/larguras.spec.ts` verifica-o sozinho**, de duas maneiras. A
  estrutural percorre os ecrãs todos e as persianas a 390px e a 1440px e compara
  o texto visível, a largura e o centro da coluna, e o scroll lateral, que nunca
  deve existir. A visual fotografa a coluna nas duas janelas — com a coluna à
  mesma largura dos dois lados, senão o texto quebra noutros sítios e falha
  sempre — e compara pixel a pixel, o que apanha o que muda de aspeto sem mudar
  de palavras. **Não guarda imagens de referência**: compara duas capturas do
  mesmo instante, portanto não há nada para versionar nem para atualizar quando o
  desenho mudar de propósito. Um ecrã novo acrescenta-se à lista `ECRAS`.
  **O limite é 0,10% e é o chão do ruído medido**, não um número escolhido a
  olho: numa passagem verde, dez ecrãs dão 0,0000%, o Plantel 0,0012%, as
  Definições 0,0057%, o detalhe do evento 0,0385% e a ficha do adversário
  0,0530%. Com o limite a 0,05% essa última passava num dia e falhava no outro
  sem nada ter mudado. Uma diferença a sério dá ordens de grandeza acima —
  0,22% no caso que apanhou o separador dos torneios a empurrar a página —, e
  uma coluna de tamanho diferente falha logo nas dimensões, sem chegar a
  comparar pixels.
- Ao redesenhar um ecrã, cruzar com `Mapa de Navegação.dc.html` do handoff para
  nenhum botão ficar sem destino, e manter o vocabulário do código (posições GR–PL,
  estados Apto/Lesionado/Inativo, tipos de evento, participação na ficha de jogo).

# Model & Effort Selector

DESIGN/ARCHITECTURE → Opus 5 + xhigh
IMPLEMENTATION → Sonnet 5 + high
DEBUGGING → Opus 5 + high
REFACTOR → Opus 5 + xhigh
TESTING → Sonnet 5 + high
QUICK EDITS → Haiku 4.4 + low
DOCS → Sonnet 5 + medium
INFRASTRUCTURE → Opus 5 + high
CODE REVIEW → Opus 5 + high
MIGRATION → Fable 5.1 + high
INTEGRATION → Opus 5 + xhigh

Analyze the task and recommend /model and /effort.
