import { test, expect, type Page } from '@playwright/test'
import { montarSupabaseFalso } from './supabase-mock'

/**
 * A segunda fase de um campeonato: os apurados dos grupos numa série única.
 *
 * O mais perigoso não era criá-la, era abri-la: a classificação liga sozinha
 * os nossos jogos aos eventos, e fazia-o só pelo adversário — o jogo por
 * realizar contra quem já defrontámos nos grupos ficava com o resultado dessa
 * primeira vez.
 */

const adv = (n: number, sigla: string) => ({ id: `o${n}`, name: `Clube ${sigla}`, initials: sigla, logo_url: null })
const equipa = (id: string, grupo: string, o: ReturnType<typeof adv> | null) => ({
  id, tournament_id: 't1', group_id: grupo, opponent_id: o?.id ?? null, points_carryover: 0, opponent: o,
})
const jogo = (id: string, grupo: string, matchday: number, casa: string, fora: string, golos: [number, number] | null, evento: string | null = null) => ({
  id, tournament_id: 't1', group_id: grupo, matchday, match_date: '2026-10-11', home_team_id: casa, away_team_id: fora,
  status: golos ? 'finished' : 'scheduled', home_score: golos?.[0] ?? null, away_score: golos?.[1] ?? null, event_id: evento,
})

const JAN = adv(1, 'JAN'), TIR = adv(2, 'TIR'), VSUL = adv(3, 'VSUL')
const AMO = adv(4, 'AMO'), FER = adv(5, 'FER')

/** Grupo A: JAN, TIR, VSUL por esta ordem. Grupo B: nós, AMO, FER. */
const BASE = {
  club_settings: [{ id: 1, name: 'Grupo Dramático e Sportivo de Cascais', initials: 'GDS Cascais', logo_url: null, home_field_id: 'f1' }],
  fields: [{ id: 'f1', name: 'Campo do Cascais', address: null }],
  opponents: [JAN, TIR, VSUL, AMO, FER],
  tournaments: [{
    id: 't1', name: 'Campeonato de Teste', season: '2026/2027', status: 'ativo', organizer_name: null, image_url: null,
    rules: { format: 'two_phases', promotion_spots: 2 },
  }],
  tournament_groups: [
    { id: 'gA', tournament_id: 't1', name: 'Grupo A', phase: 1 },
    { id: 'gB', tournament_id: 't1', name: 'Grupo B', phase: 1 },
  ],
  tournament_teams: [
    equipa('a1', 'gA', JAN), equipa('a2', 'gA', TIR), equipa('a3', 'gA', VSUL),
    equipa('b1', 'gB', null), equipa('b2', 'gB', AMO), equipa('b3', 'gB', FER),
  ],
  tournament_matches: [
    jogo('m1', 'gA', 1, 'a1', 'a2', [2, 0]), jogo('m2', 'gA', 2, 'a2', 'a3', [2, 0]), jogo('m3', 'gA', 3, 'a1', 'a3', [2, 0]),
    jogo('m4', 'gB', 1, 'b1', 'b2', [3, 1], 'ev1'), jogo('m5', 'gB', 2, 'b2', 'b3', [2, 0]), jogo('m6', 'gB', 3, 'b1', 'b3', [2, 0], 'ev2'),
  ],
  events: [
    evento('ev1', AMO, 1, [3, 1]),
    evento('ev2', FER, 3, [2, 0]),
  ],
}

function evento(id: string, o: ReturnType<typeof adv>, matchday: number, golos: [number, number] | null) {
  return {
    id, tournament_id: 't1', type: 'match', matchday, is_active: true, date_time: '2026-10-11T10:00:00Z', meeting_time: null,
    home_away: 'home', home_score: golos?.[0] ?? null, away_score: golos?.[1] ?? null, opponent_id: o.id, is_friendly: false,
    location: 'Cascais', title: `Jogo vs ${o.name}`, description: null, field_id: 'f1', opponent: o,
    tournament: { id: 't1', name: 'Campeonato de Teste', season: '2026/2027', rules: null }, field: { id: 'f1', name: 'Campo do Cascais' },
  }
}

/** A mesma prova já com a segunda fase: nós, AMO, JAN e TIR, por jogar. */
const COM_FASE_2 = {
  ...BASE,
  tournament_groups: [...BASE.tournament_groups, { id: 'gF', tournament_id: 't1', name: 'Fase Final', phase: 2 }],
  tournament_teams: [
    ...BASE.tournament_teams,
    equipa('f1', 'gF', null), equipa('f2', 'gF', AMO), equipa('f3', 'gF', JAN), equipa('f4', 'gF', TIR),
  ],
  tournament_matches: [
    ...BASE.tournament_matches,
    jogo('n1', 'gF', 1, 'f1', 'f2', null), jogo('n2', 'gF', 1, 'f3', 'f4', null),
  ],
}

/** A base devolve o id do grupo criado; o mock devolvia o do primeiro que existe. */
const comGrupoNovo = (page: Page) =>
  page.route('**/rest/v1/tournament_groups*', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'gNovo' }) })
      : route.fallback())

const abrir = async (page: Page) => {
  await page.goto('/csc-vet/competicao?ver=classificacoes')
  await expect(page.locator('table').first()).toBeVisible()
}

test('cria a segunda fase com os apurados dos dois grupos, todos contra todos', async ({ page }) => {
  await montarSupabaseFalso(page, BASE)
  await comGrupoNovo(page)
  await abrir(page)
  await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()

  await expect(page.getByRole('heading', { name: 'Criar 2.ª fase' })).toBeVisible()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(4)
  await expect(page.getByRole('checkbox', { name: /VSUL/ })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: /FER/ })).not.toBeChecked()
  await expect(page.getByText('4 equipas · 3 jornadas · 6 jogos')).toBeVisible()

  const escrita = (tabela: string) => page.waitForRequest(r => r.method() === 'POST' && r.url().includes(`/rest/v1/${tabela}`))
  const pedidos = Promise.all([escrita('tournament_groups'), escrita('tournament_teams'), escrita('tournament_matches')])
  await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()
  const [grupo, equipas, jogos] = (await pedidos).map(r => r.postDataJSON())

  expect(grupo[0]).toMatchObject({ tournament_id: 't1', name: 'Fase Final', phase: 2 })
  expect(equipas.map((e: { opponent_id: string | null }) => e.opponent_id).sort()).toEqual([null, 'o1', 'o2', 'o4'].sort())
  const ids = new Set(equipas.map((e: { id: string }) => e.id))
  expect(jogos).toHaveLength(6)
  for (const j of jogos) {
    expect(j.group_id).toBe('gNovo')
    expect(ids.has(j.home_team_id) && ids.has(j.away_team_id)).toBe(true)
  }
  await expect(page.getByText('Segunda fase criada.')).toBeVisible()
})

test('um erro a meio desfaz a fase em vez de a deixar por acabar', async ({ page }) => {
  await montarSupabaseFalso(page, BASE)
  await page.route('**/rest/v1/tournament_matches*', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'rls' }) })
      : route.fallback())
  await abrir(page)
  await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()
  const desfeito = page.waitForRequest(r => r.method() === 'DELETE' && r.url().includes('/tournament_groups'))
  await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()
  await desfeito
  await expect(page.getByText(/Não foi possível criar a segunda fase/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Criar 2.ª fase' })).toBeVisible()
})

test('o jogo da segunda fase não herda o resultado da primeira contra o mesmo adversário', async ({ page }) => {
  /* As inscrições da segunda fase vêm primeiro: a consulta não tem ordem, e o
     defeito só aparecia quando a base as devolvia assim. */
  await montarSupabaseFalso(page, {
    ...COM_FASE_2,
    tournament_teams: [...COM_FASE_2.tournament_teams].reverse(),
  })
  const escritas: string[] = []
  page.on('request', r => {
    if (r.method() === 'PATCH' && r.url().includes('/tournament_matches')) escritas.push(r.url())
  })
  await abrir(page)

  // Abre na fase que se está a jogar, e sem marcas de apuramento.
  await expect(page.getByRole('button', { name: 'Fase 2' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Fase Final' })).toBeVisible()
  await expect(page.getByText(/Apuramento para Fase Final/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Criar 2.ª fase' })).toHaveCount(0)

  await expect(page.getByText('VS', { exact: true })).toHaveCount(2)
  await expect(page.getByText('3 - 1')).toHaveCount(0)
  expect(escritas).toEqual([])

  // E a primeira continua lá, com os resultados dela.
  await page.getByRole('button', { name: 'Fase 1' }).click()
  await expect(page.getByRole('heading', { name: 'Grupo B' })).toBeVisible()
  await expect(page.getByText('Apuramento para Fase Final (2 primeiros)').first()).toBeVisible()
})

test('editar um jogo da primeira fase mantém-no no grupo dela', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...COM_FASE_2,
    tournament_matches: COM_FASE_2.tournament_matches.map(m =>
      m.id === 'm4' ? { ...m, status: 'scheduled', home_score: null, away_score: null } : m),
    events: [evento('ev1', AMO, 1, null), BASE.events[1]],
  })
  await page.goto('/csc-vet/events?convocatoria=ev1&editar=1')
  const gravado = page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('/tournament_matches'))
  await page.getByRole('button', { name: /^(Guardar|Gravar)/ }).first().click()
  const pedido = await gravado
  expect(pedido.url()).toContain('id=eq.m4')
  expect(pedido.postDataJSON()).toMatchObject({ group_id: 'gB', home_team_id: 'b1', away_team_id: 'b2' })
})

/* ── Um evento não apaga o resultado de outro ─────────────────────────── */

const gravarEvento = async (page: Page, id: string) => {
  await page.goto(`/csc-vet/events?convocatoria=${id}&editar=1`)
  await page.getByRole('button', { name: /^(Guardar|Gravar)/ }).first().click()
}

test('um segundo jogo contra o mesmo adversário não ocupa a linha do primeiro', async ({ page }) => {
  await montarSupabaseFalso(page, { ...BASE, events: [...BASE.events, evento('ev9', AMO, 1, null)] })
  const mexidas: string[] = []
  page.on('request', r => {
    if (r.method() === 'PATCH' && r.url().includes('/tournament_matches')) mexidas.push(r.url())
  })
  const criada = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/tournament_matches'))
  await gravarEvento(page, 'ev9')
  expect((await criada).postDataJSON()[0]).toMatchObject({ event_id: 'ev9', group_id: 'gB' })
  expect(mexidas).toEqual([])
})

test('um jogo da segunda fase não apaga um resultado da primeira escrito à mão', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...COM_FASE_2,
    // Os nossos jogos dos grupos sem evento, e a fase final ainda sem jogos.
    tournament_matches: BASE.tournament_matches.map(m => ({ ...m, event_id: null })),
    events: [evento('ev9', AMO, 1, null)],
  })
  const mexidas: string[] = []
  page.on('request', r => {
    if (r.method() === 'PATCH' && r.url().includes('/tournament_matches')) mexidas.push(r.url())
  })
  const criada = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/tournament_matches'))
  await gravarEvento(page, 'ev9')
  expect((await criada).postDataJSON()[0]).toMatchObject({ event_id: 'ev9', group_id: 'gF' })
  expect(mexidas).toEqual([])
})

test('um jogo marcado antes da segunda fase passa para a linha dela', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...COM_FASE_2,
    tournament_matches: [
      ...COM_FASE_2.tournament_matches,
      jogo('perdida', 'gB', 1, 'b1', 'a1', null, 'ev9'),
      jogo('n3', 'gF', 2, 'f1', 'f3', null),
    ],
    events: [...BASE.events, evento('ev9', JAN, 2, null)],
  })
  const apagada = page.waitForRequest(r => r.method() === 'DELETE' && r.url().includes('/tournament_matches'))
  const adotada = page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('id=eq.n3'))
  await gravarEvento(page, 'ev9')
  expect((await apagada).url()).toContain('id=eq.perdida')
  expect((await adotada).postDataJSON()).toMatchObject({ event_id: 'ev9', group_id: 'gF', home_team_id: 'f1', away_team_id: 'f3' })
})

/* ── A da Sideline cria-se sozinha ────────────────────────────────────── */

/** Dois grupos de cinco, com tudo jogado: ganha sempre a de número mais baixo. */
const SIDELINE = (() => {
  const equipas = ['A', 'B'].flatMap(g => [1, 2, 3, 4, 5].map(n => {
    const o = g === 'B' && n === 1 ? null : { ...adv(n, `${g}${n}`), id: `o${g}${n}` }
    return equipa(`${g}${n}`, `g${g}`, o)
  }))
  const jogos = ['A', 'B'].flatMap(g => [1, 2, 3, 4, 5].flatMap(a => [1, 2, 3, 4, 5].filter(b => b > a)
    .map(b => jogo(`${g}${a}${b}`, `g${g}`, 1, `${g}${a}`, `${g}${b}`, [2, 0]))))
  return {
    ...BASE,
    tournaments: [{ ...BASE.tournaments[0], name: 'Liga Masters +35', organizer_name: 'Sideline Events' }],
    tournament_teams: equipas, tournament_matches: jogos, events: [],
  }
})()

const semCalendarioOficial = (page: Page) =>
  page.addInitScript(() => sessionStorage.setItem('csc_sideline_2026_grupob_synced', '1'))

test('Sideline: com os grupos fechados, a fase final nasce sozinha com os 4 primeiros de cada um', async ({ page }) => {
  await montarSupabaseFalso(page, SIDELINE)
  await comGrupoNovo(page)
  await semCalendarioOficial(page)
  const escrita = (metodo: string, tabela: string) =>
    page.waitForRequest(r => r.method() === metodo && r.url().includes(`/rest/v1/${tabela}`))
  const pedidos = Promise.all([escrita('PATCH', 'tournaments'), escrita('POST', 'tournament_teams'), escrita('POST', 'tournament_matches')])
  await page.goto('/csc-vet/competicao?ver=classificacoes')
  const [regras, equipas, jogos] = await pedidos

  // Reserva condicional: dois telemóveis abertos não criam duas fases.
  expect(decodeURIComponent(regras.url())).toContain('rules->>segunda_fase_criada=is.null')
  expect(regras.postDataJSON().rules).toMatchObject({ promotion_spots: 4, segunda_fase_criada: true })
  expect(equipas.postDataJSON().map((e: { opponent_id: string | null }) => e.opponent_id ?? 'nós').sort())
    .toEqual(['nós', 'oA1', 'oA2', 'oA3', 'oA4', 'oB2', 'oB3', 'oB4'].sort())
  const lista = jogos.postDataJSON() as { matchday: number }[]
  expect(lista).toHaveLength(28)
  expect(new Set(lista.map(j => j.matchday)).size).toBe(7)
  await expect(page.getByText(/Segunda fase criada/)).toBeVisible()
})

for (const [caso, fixtures] of [
  ['com um resultado em falta', {
    ...SIDELINE,
    tournament_matches: SIDELINE.tournament_matches.map(j => j.id === 'A45' ? { ...j, status: 'scheduled', home_score: null, away_score: null } : j),
  }],
  /* A4, A5 e A3 ganham uma à outra em roda: ficam iguais, e a ordem era a da consulta. */
  ['com um empate a três no último lugar', {
    ...SIDELINE,
    tournament_matches: SIDELINE.tournament_matches.map(j => j.id === 'A35' ? { ...j, home_score: 0, away_score: 2 } : j),
  }],
  ['depois de a direção a ter eliminado', {
    ...SIDELINE,
    tournaments: [{ ...SIDELINE.tournaments[0], rules: { format: 'two_phases', promotion_spots: 4, segunda_fase_criada: true } }],
  }],
] as const) {
  test(`Sideline: ${caso}, não se cria sozinha e fica o botão com os 8 marcados`, async ({ page }) => {
    await montarSupabaseFalso(page, fixtures as unknown as typeof BASE)
    await semCalendarioOficial(page)
    const escritas: string[] = []
    page.on('request', r => { if (['POST', 'PATCH'].includes(r.method()) && /tournament/.test(r.url())) escritas.push(r.url()) })
    await abrir(page)
    await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(8)
    await expect(page.getByText('8 equipas · 7 jornadas · 28 jogos')).toBeVisible()
    expect(escritas).toEqual([])

    // Criada à mão, a prova fica a saber que passaram 4 e que não volta a nascer.
    const marca = page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('/rest/v1/tournaments'))
    await page.getByRole('button', { name: 'Criar 2.ª fase' }).click()
    expect((await marca).postDataJSON().rules).toMatchObject({ promotion_spots: 4, segunda_fase_criada: true })
  })
}

/* ── A Home muda de fase no dia do primeiro jogo ──────────────────────── */

for (const [dia, fase, adversario] of [
  ['2026-11-16', 'Grupo B', 'FER'],
  ['2026-11-17', 'Fase Final', 'JAN'],
] as const) {
  test(`Home: a ${dia}, com o primeiro jogo a 17 de novembro, a classificação é a de ${fase}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${dia}T10:00:00`))
    await montarSupabaseFalso(page, {
      ...COM_FASE_2,
      tournament_matches: COM_FASE_2.tournament_matches.map(m =>
        m.group_id === 'gF' ? { ...m, match_date: m.id === 'n1' ? '2026-11-17' : null } : m),
    })
    await page.goto('/csc-vet/')
    const cartao = page.locator('a[href*="ver=classificacoes&torneio=t1"]')
    await expect(cartao).toContainText(fase)
    await expect(cartao).toContainText(adversario)
  })
}

/* ── O calendário oficial da Liga Gold ────────────────────────────────── */

const GOLD = (() => {
  const nomes: [string, string, string, string][] = [
    ['gA', 'bpor', 'G.D. Banco de Portugal', 'BPOR'], ['gA', 'vsul', 'Veteranos do Sul', 'VSUL'],
    ['gA', 'cam', 'G.D. Águias Camarate', 'CAM'], ['gA', 'dsp', 'DS Private T. V.', 'DSP'], ['gA', 'tir', 'URD Tires', 'TIR'],
    ['gB', 'tor', 'A.F.D. Torre', 'TOR'], ['gB', 'tec', 'Técnico F.C.', 'TEC'],
    ['gB', 'bcac', 'A. Bola Cacém', 'BCAC'], ['gB', 'amo', 'Amora FC', 'AMO'],
  ]
  const adversarios = nomes.map(([, id, name, initials]) => ({ id: `o-${id}`, name, initials, logo_url: null }))
  return {
    ...SIDELINE,
    opponents: adversarios,
    tournament_teams: [equipa('csc', 'gB', null), ...nomes.map(([g, id], i) => equipa(id, g, adversarios[i]))],
    tournament_matches: [] as ReturnType<typeof jogo>[],
  }
})()
const APURADAS = ['csc', 'bpor', 'vsul', 'cam', 'dsp', 'tor', 'tec', 'bcac']
const GOLD_CRIADA = {
  ...GOLD,
  tournaments: [{ ...GOLD.tournaments[0], rules: { format: 'two_phases', promotion_spots: 4, segunda_fase_criada: true } }],
  tournament_groups: [...GOLD.tournament_groups, { id: 'gF', tournament_id: 't1', name: 'Fase Final', phase: 2 }],
  tournament_teams: [
    ...GOLD.tournament_teams,
    ...APURADAS.map(id => ({ ...GOLD.tournament_teams.find(t => t.id === id)!, id: `f-${id}`, group_id: 'gF' })),
  ],
}

test('Liga Gold: a fase nasce com as 8 equipas do calendário oficial, sem esperar pelos resultados', async ({ page }) => {
  await montarSupabaseFalso(page, GOLD)
  await comGrupoNovo(page)
  await semCalendarioOficial(page)
  const equipas = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/tournament_teams'))
  await page.goto('/csc-vet/competicao?ver=classificacoes')
  expect((await equipas).postDataJSON().map((e: { opponent_id: string | null }) => e.opponent_id ?? 'o-csc').sort())
    .toEqual(APURADAS.map(id => `o-${id}`).sort())
})

test('Liga Gold: os jogos já criados recebem a jornada, a visitada e o dia oficiais', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...GOLD_CRIADA,
    tournament_matches: [
      // Ao contrário e noutra jornada: Torre - Cascais é o jogo 2, a 10 de janeiro.
      { ...jogo('x1', 'gF', 5, 'f-csc', 'f-tor', null), match_date: null as unknown as string },
      // Já jogado: os golos trocam com as equipas e o dia fica.
      { ...jogo('x2', 'gF', 6, 'f-vsul', 'f-bpor', [1, 3]), match_date: '2027-01-07' },
    ],
  })
  await semCalendarioOficial(page)
  const mexida = (id: string) => page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes(`id=eq.${id}`))
  const pedidos = Promise.all([
    mexida('x1'), mexida('x2'),
    page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/tournament_matches')),
    page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('/rest/v1/tournaments')),
  ])
  await page.goto('/csc-vet/competicao?ver=classificacoes')
  const feitos = await pedidos
  const [x1, x2, novos, regras] = feitos.map(r => r.postDataJSON())
  // Dois telemóveis ao mesmo tempo: o mesmo jogo tem o mesmo id, e o repetido ignora-se.
  expect(feitos[2].headers()['prefer']).toContain('resolution=ignore-duplicates')
  expect(new Set(novos.map((n: { id: string }) => n.id)).size).toBe(26)
  expect(x1).toEqual({ matchday: 1, home_team_id: 'f-tor', away_team_id: 'f-csc', home_score: null, away_score: null, match_date: '2027-01-10' })
  expect(x2).toEqual({ matchday: 1, home_team_id: 'f-bpor', away_team_id: 'f-vsul', home_score: 3, away_score: 1 })
  expect(novos).toHaveLength(26)
  expect(regras.rules).toMatchObject({ calendario_oficial_aplicado: 'gF', segunda_fase_criada: true, promotion_spots: 4 })
})

test('Liga Gold: a jornada mostra o dia e a hora, e o calendário não se volta a impor', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...GOLD_CRIADA,
    tournaments: [{ ...GOLD_CRIADA.tournaments[0], rules: { ...GOLD_CRIADA.tournaments[0].rules, calendario_oficial_aplicado: 'gF', eventos_oficiais_criados: 'gF' } }],
    tournament_matches: [
      { ...jogo('x1', 'gF', 1, 'f-tor', 'f-csc', null), match_date: '2027-01-10' },
      // Adiado pela direção: o dia é o novo, e a hora oficial já não vale.
      { ...jogo('x3', 'gF', 1, 'f-cam', 'f-tec', null), match_date: '2027-01-12' },
    ],
  })
  await semCalendarioOficial(page)
  const escritas: string[] = []
  page.on('request', r => { if (['POST', 'PATCH'].includes(r.method()) && /tournament/.test(r.url())) escritas.push(r.url()) })
  await abrir(page)
  await expect(page.getByText('10/01')).toBeVisible()
  await expect(page.getByText('18:30')).toHaveCount(1)
  await expect(page.getByText('12/01')).toBeVisible()
  expect(escritas).toEqual([])
})

test('Liga Gold: uma fase eliminada e refeita volta a receber o calendário', async ({ page }) => {
  await montarSupabaseFalso(page, {
    ...GOLD_CRIADA,
    tournaments: [{ ...GOLD_CRIADA.tournaments[0], rules: { ...GOLD_CRIADA.tournaments[0].rules, calendario_oficial_aplicado: 'gAntigo' } }],
    tournament_matches: [{ ...jogo('x1', 'gF', 5, 'f-csc', 'f-tor', null), match_date: null as unknown as string }],
  })
  await semCalendarioOficial(page)
  const mexida = page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('id=eq.x1'))
  await page.goto('/csc-vet/competicao?ver=classificacoes')
  expect((await mexida).postDataJSON()).toMatchObject({ matchday: 1, match_date: '2027-01-10' })
})

/** O calendário já aplicado, e os nossos jogos ainda por pôr na Agenda. */
const POR_AGENDAR = (() => {
  const regras = { ...GOLD_CRIADA.tournaments[0].rules, calendario_oficial_aplicado: 'gF' }
  const nosso = (id: string, md: number, casa: string, fora: string, dia: string, ev: string | null = null) =>
    ({ ...jogo(id, 'gF', md, casa, fora, null, ev), match_date: dia })
  return {
    ...GOLD_CRIADA,
    tournaments: [{ ...GOLD_CRIADA.tournaments[0], rules: regras }],
    opponents: GOLD.opponents.map(o => ({ ...o, home_field_id: `campo-${o.initials}` })),
    tournament_teams: GOLD_CRIADA.tournament_teams.map(t =>
      ({ ...t, opponent: t.opponent && { ...t.opponent, home_field_id: `campo-${t.opponent.initials}` } })),
    tournament_matches: [
      // O mesmo adversário na primeira fase, já jogado: fica com o seu evento.
      jogo('g1', 'gB', 1, 'csc', 'tor', [2, 0], 'evGrupos'),
      nosso('x1', 1, 'f-tor', 'f-csc', '2027-01-10'),
      nosso('x2', 2, 'f-csc', 'f-cam', '2027-01-31'),
      // Já está na Agenda, e ligado: não se repete.
      nosso('x3', 3, 'f-csc', 'f-dsp', '2027-02-21', 'evDsp'),
      nosso('x4', 4, 'f-vsul', 'f-csc', '2027-03-07'),
      // Já está na Agenda por ligar, marcado à mão para outro dia: liga-se, não se repete.
      nosso('x5', 5, 'f-csc', 'f-bcac', '2027-04-04'),
      // Adiado para um dia sem hora oficial.
      nosso('x6', 6, 'f-tec', 'f-csc', '2027-04-20'),
      nosso('x7', 7, 'f-csc', 'f-bpor', '2027-05-16'),
      // Dos outros: nunca vai para a Agenda.
      nosso('x8', 1, 'f-cam', 'f-tec', '2027-01-09'),
    ],
    events: [
      { ...evento('evGrupos', GOLD.opponents.find(o => o.initials === 'TOR')!, 1, [2, 0]), tournament: { id: 't1', name: 'Sideline', season: '2026/2027', rules: regras } },
      { ...evento('evDsp', GOLD.opponents.find(o => o.initials === 'DSP')!, 3, null), date_time: '2027-02-21T18:00:00Z' },
      { ...evento('evBcac', GOLD.opponents.find(o => o.initials === 'BCAC')!, 5, null), date_time: '2027-04-11T17:00:00Z' },
    ],
  }
})()

for (const [onde, endereco] of [['da Agenda', 'calendar'], ['da prova', 'competicao?ver=classificacoes']]) {
  test(`Liga Gold: abrir o ecrã ${onde} põe os nossos jogos na Agenda, sem convocar ninguém`, async ({ page }) => {
    await montarSupabaseFalso(page, POR_AGENDAR)
    await semCalendarioOficial(page)
    const convocatorias: string[] = []
    const ligados: Record<string, string> = {}
    page.on('request', r => {
      if (r.method() === 'POST' && r.url().includes('/rest/v1/callups')) convocatorias.push(r.url())
      const id = r.url().match(/tournament_matches\?id=eq\.(x\d)/)?.[1]
      if (r.method() === 'PATCH' && id && r.postDataJSON().event_id) ligados[id] = r.postDataJSON().event_id
    })
    const pedidos = Promise.all([
      page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/rest/v1/events')),
      page.waitForRequest(r => r.method() === 'PATCH' && r.url().includes('/rest/v1/tournaments') && Boolean(r.postDataJSON().rules?.eventos_oficiais_criados)),
    ])
    await page.goto(`/csc-vet/${endereco}`)
    const [criar, marca] = await pedidos

    const comum = { type: 'match', is_active: true, is_friendly: false, tournament_id: 't1' }
    const novos = criar.postDataJSON()
    expect(novos).toHaveLength(4)
    expect(novos[0]).toMatchObject({ ...comum, opponent_id: 'o-tor', matchday: 1, home_away: 'away', date_time: '2027-01-10T18:30:00.000Z', field_id: 'campo-TOR', location: null })
    expect(novos[1]).toMatchObject({ ...comum, opponent_id: 'o-cam', matchday: 2, home_away: 'home', date_time: '2027-01-31T18:00:00.000Z', field_id: 'f1' })
    // O documento diz Sabugo; a ficha do adversário tem o campo da primeira fase.
    expect(novos[2]).toMatchObject({ ...comum, opponent_id: 'o-vsul', matchday: 4, home_away: 'away', field_id: null, location: 'Sabugo' })
    expect(novos[3]).toMatchObject({ ...comum, opponent_id: 'o-bpor', matchday: 7, home_away: 'home', date_time: '2027-05-16T17:00:00.000Z' })
    // Dois telemóveis ao mesmo tempo: o mesmo jogo tem o mesmo id.
    expect(criar.headers()['prefer']).toContain('resolution=ignore-duplicates')
    expect(marca.postDataJSON().rules).toMatchObject({ eventos_oficiais_criados: 'gF', calendario_oficial_aplicado: 'gF', segunda_fase_criada: true })
    expect(ligados).toMatchObject({ x1: novos[0].id, x2: novos[1].id, x4: novos[2].id, x5: 'evBcac', x7: novos[3].id })
    expect(convocatorias).toEqual([])
    await expect(page.getByText(/4 jogos .* na Agenda, por convocar/)).toBeVisible()
  })
}

test('Liga Gold: com os eventos já criados, a Agenda não os volta a pôr', async ({ page }) => {
  const regras = { ...POR_AGENDAR.tournaments[0].rules, eventos_oficiais_criados: 'gF' }
  await montarSupabaseFalso(page, {
    ...POR_AGENDAR,
    tournaments: [{ ...POR_AGENDAR.tournaments[0], rules: regras }],
    events: POR_AGENDAR.events.map(e => ({ ...e, tournament: { ...e.tournament, rules: regras } })),
  })
  const criados: string[] = []
  page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/rest/v1/events')) criados.push(r.url()) })
  await page.goto('/csc-vet/calendar')
  await expect(page.getByRole('button', { name: /DSP|Private/ }).first()).toBeVisible()
  expect(criados).toEqual([])
})
