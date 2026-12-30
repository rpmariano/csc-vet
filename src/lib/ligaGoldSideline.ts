import { supabase } from './supabaseClient'
import { EQUIPAS_OFICIAIS, correspondeEquipaOficial } from './sincronizarEquipas'
import { CALENDARIO_LIGA_GOLD, EQUIPAS_LIGA_GOLD, instanteEmLisboa, jogoOficialEntre } from './ligaGoldCalendario'

export interface EquipaComNome {
  id: string
  opponent_id: string | null
  opponent?: { name?: string | null; initials?: string | null } | null
}

/** O nome oficial de uma equipa inscrita. A sigla ganha ao nome, que é mais ambíguo. */
export const nomeOficial = (e: EquipaComNome | null | undefined): string | null => {
  if (!e) return null
  if (!e.opponent_id) return 'Cascais'
  const sigla = (e.opponent?.initials ?? '').trim().toLowerCase()
  /* Os Veteranos do Sul por último: "veteranos" e "santa cruz" cabem no nome
     de mais do que um clube, e quem tiver outra correspondência fica com ela. */
  const outras = EQUIPAS_OFICIAIS.filter(eq => eq.nome !== 'Cascais')
    .sort((a, b) => Number(a.nome === 'Veteranos Sul') - Number(b.nome === 'Veteranos Sul'))
  return (outras.find(eq => eq.sigla.toLowerCase() === sigla)
    ?? outras.find(eq => correspondeEquipaOficial(eq, e.opponent?.name ?? '')))?.nome ?? null
}

/** As 8 equipas da Liga Gold entre as inscritas, ou `null` se não estiverem lá, uma e uma só vez cada. */
export const equipasDaLigaGold = <T extends EquipaComNome>(equipas: T[]): Map<string, T> | null => {
  const porNome = new Map<string, T>()
  for (const e of equipas) {
    const nome = nomeOficial(e)
    if (!nome || !EQUIPAS_LIGA_GOLD.includes(nome)) continue
    if (porNome.has(nome)) return null
    porNome.set(nome, e)
  }
  return porNome.size === EQUIPAS_LIGA_GOLD.length ? porNome : null
}

/**
 * A hora oficial de um jogo da Liga Gold. Vem do calendário e não da base:
 * lançar um resultado grava só o dia. Um jogo adiado para outro dia já não é à
 * hora que lá está, e fica sem ela.
 */
export const horaOficial = (
  casa: EquipaComNome | undefined, fora: EquipaComNome | undefined, matchDate: string | null | undefined,
): string | null => {
  const oficial = jogoOficialEntre(nomeOficial(casa), nomeOficial(fora))
  return oficial?.data && oficial.data === matchDate?.slice(0, 10) ? oficial.hora : null
}

const idDoJogo = (grupoId: string, numero: number) => grupoId.slice(0, 24) + String(numero).padStart(12, '0')

/**
 * Põe os jogos da fase final a par do calendário oficial: jornada, quem recebe
 * e o dia. Os que faltarem criam-se; nenhum se apaga e nenhum resultado se
 * perde — se a visitada for a outra, os golos trocam com ela.
 *
 * Uma vez por fase: a marca nas regras é o id do grupo, e só se põe no fim.
 * Depois disso, um jogo adiado à mão fica como a direção o deixou; uma fase
 * eliminada e refeita é outro grupo, e recebe o calendário outra vez.
 *
 * **Pode correr em dois telemóveis ao mesmo tempo.** O id de cada jogo novo
 * sai do grupo e do número oficial, e o segundo a chegar não insere nada.
 */
export const aplicarCalendarioLigaGold = async (torneioId: string): Promise<'aplicado' | 'nada' | 'outras-equipas'> => {
  const [torneio, grupos, equipas, jogos] = await Promise.all([
    supabase.from('tournaments').select('season, rules').eq('id', torneioId).maybeSingle(),
    supabase.from('tournament_groups').select('id, name, phase').eq('tournament_id', torneioId),
    supabase.from('tournament_teams').select('id, group_id, opponent_id, opponent:opponents(name, initials)').eq('tournament_id', torneioId),
    supabase.from('tournament_matches').select('id, group_id, matchday, home_team_id, away_team_id, home_score, away_score, match_date, event_id').eq('tournament_id', torneioId),
  ])
  const erro = torneio.error ?? grupos.error ?? equipas.error ?? jogos.error
  if (erro) throw erro
  if (!/2026\D+(20)?27/.test(torneio.data?.season ?? '')) return 'nada'

  const finais = (grupos.data ?? []).filter(g => (g.phase ?? 1) > 1)
  if (finais.length !== 1) return 'nada'
  const final = finais[0]
  if (torneio.data?.rules?.calendario_oficial_aplicado === final.id) return 'nada'

  const doGrupo = ((equipas.data ?? []) as unknown as (EquipaComNome & { group_id: string })[]).filter(e => e.group_id === final.id)
  const porNome = equipasDaLigaGold(doGrupo)
  if (!porNome || doGrupo.length !== EQUIPAS_LIGA_GOLD.length) return 'outras-equipas'

  const existentes = (jogos.data ?? []).filter(m => m.group_id === final.id)
  const novos: object[] = []
  const alteracoes: { id: string; valores: object }[] = []

  for (const oficial of CALENDARIO_LIGA_GOLD) {
    const casa = porNome.get(oficial.casa)!.id
    const fora = porNome.get(oficial.fora)!.id
    const atual = existentes.find(m =>
      (m.home_team_id === casa && m.away_team_id === fora) || (m.home_team_id === fora && m.away_team_id === casa))
    if (!atual) {
      novos.push({
        id: idDoJogo(final.id, oficial.numero),
        tournament_id: torneioId, group_id: final.id, matchday: oficial.matchday,
        home_team_id: casa, away_team_id: fora, match_date: oficial.data, status: 'scheduled',
      })
      continue
    }
    const trocada = atual.home_team_id !== casa
    alteracoes.push({
      id: atual.id,
      valores: {
        matchday: oficial.matchday,
        home_team_id: casa,
        away_team_id: fora,
        ...(trocada ? { home_score: atual.away_score, away_score: atual.home_score } : {}),
        /* O dia de um jogo com evento é o da Agenda; o de um já feito, o que lá está. */
        ...(oficial.data && !atual.event_id && atual.home_score === null ? { match_date: oficial.data } : {}),
      },
    })
  }

  const respostas = await Promise.all([
    ...alteracoes.map(a => supabase.from('tournament_matches').update(a.valores).eq('id', a.id)),
    ...(novos.length > 0 ? [supabase.from('tournament_matches').upsert(novos, { onConflict: 'id', ignoreDuplicates: true })] : []),
  ])
  const falhou = respostas.find(r => r.error)
  if (falhou?.error) throw falhou.error

  if (final.name === 'Fase Final') {
    await supabase.from('tournament_groups').update({ name: 'Liga Gold' }).eq('id', final.id)
  }

  const { data: atual, error: erroRegras } = await supabase.from('tournaments').select('rules').eq('id', torneioId).maybeSingle()
  if (erroRegras) throw erroRegras
  const { error: erroMarca } = await supabase
    .from('tournaments').update({ rules: { ...atual?.rules, calendario_oficial_aplicado: final.id } }).eq('id', torneioId)
  if (erroMarca) throw erroMarca
  return 'aplicado'
}

/** Os Veteranos do Sul recebem no Sabugo nesta fase; a ficha deles tem o campo da primeira. */
const LOCAL_DO_DOCUMENTO: Record<string, string> = { 'Veteranos Sul': 'Sabugo' }

/**
 * Os nossos jogos da Liga Gold na Agenda, cada um ligado à sua jornada.
 * Devolve quantos criou.
 *
 * Nascem publicados e **sem convocatória**: não sai aviso nenhum até a equipa
 * técnica escolher quem vai. Um jogo que já esteja na Agenda — ligado à
 * jornada, ou contra o mesmo adversário no mesmo dia ou jornada — não se repete,
 * e um jogo já feito ou adiado para um dia sem hora oficial fica por criar.
 *
 * Uma vez por fase (`eventos_oficiais_criados` é o id do grupo): um evento que
 * a direção elimine não volta. O id de cada um sai do grupo, pela mesma razão
 * do dos jogos: dois telemóveis ao mesmo tempo não o criam duas vezes.
 */
export const criarEventosLigaGold = async (torneioId: string): Promise<number> => {
  const { data: torneio, error: erroTorneio } = await supabase
    .from('tournaments').select('rules').eq('id', torneioId).maybeSingle()
  if (erroTorneio) throw erroTorneio
  const grupoId: string | undefined = torneio?.rules?.calendario_oficial_aplicado
  if (!grupoId || torneio?.rules?.eventos_oficiais_criados === grupoId) return 0

  const [equipas, jogos, eventos, clube] = await Promise.all([
    supabase.from('tournament_teams').select('id, group_id, opponent_id, opponent:opponents(name, initials, home_field_id)').eq('tournament_id', torneioId),
    supabase.from('tournament_matches').select('id, group_id, matchday, home_team_id, away_team_id, home_score, match_date, event_id').eq('tournament_id', torneioId),
    supabase.from('events').select('id, opponent_id, tournament_id, matchday, date_time').eq('type', 'match').gte('date_time', '2027-01-01T00:00:00Z'),
    supabase.from('club_settings').select('home_field_id').eq('id', 1).maybeSingle(),
  ])
  const erro = equipas.error ?? jogos.error ?? eventos.error ?? clube.error
  if (erro) throw erro

  type Equipa = EquipaComNome & { group_id: string; opponent?: { name?: string | null; initials?: string | null; home_field_id?: string | null } | null }
  const doGrupo = ((equipas.data ?? []) as unknown as Equipa[]).filter(e => e.group_id === grupoId)
  const nossa = doGrupo.find(e => !e.opponent_id)
  if (!nossa) return 0

  const novos: object[] = []
  const ligacoes: { jogoId: string; eventoId: string }[] = []

  for (const m of (jogos.data ?? []).filter(x => x.group_id === grupoId)) {
    const emCasa = m.home_team_id === nossa.id
    if (!emCasa && m.away_team_id !== nossa.id) continue
    if (m.event_id || m.home_score !== null) continue
    const deles = doGrupo.find(e => e.id === (emCasa ? m.away_team_id : m.home_team_id))
    const nome = nomeOficial(deles)
    const hora = horaOficial(emCasa ? nossa : deles, emCasa ? deles : nossa, m.match_date)
    if (!deles || !nome || !hora) continue

    const dia = (m.match_date as string).slice(0, 10)
    const id = idDoJogo(grupoId, 100 + jogoOficialEntre('Cascais', nome)!.numero)
    const porLigar = (eventoId: string) => !(jogos.data ?? []).some(x => x.event_id === eventoId)
    const jaNaAgenda = (eventos.data ?? []).find(ev =>
      ev.id === id || (ev.opponent_id === deles.opponent_id && (
        ev.date_time?.slice(0, 10) === dia || (ev.tournament_id === torneioId && ev.matchday === m.matchday && porLigar(ev.id)))))
    if (jaNaAgenda) {
      if (porLigar(jaNaAgenda.id) && jaNaAgenda.tournament_id === torneioId) ligacoes.push({ jogoId: m.id, eventoId: jaNaAgenda.id })
      continue
    }

    const local = emCasa ? null : LOCAL_DO_DOCUMENTO[nome] ?? null
    const campo = local ? null : (emCasa ? clube.data?.home_field_id : deles.opponent?.home_field_id) ?? null
    novos.push({
      id,
      title: `Jogo vs ${deles.opponent?.name ?? nome}`,
      type: 'match',
      date_time: instanteEmLisboa(dia, hora),
      field_id: campo,
      location: campo ? null : local ?? EQUIPAS_OFICIAIS.find(eq => eq.nome === (emCasa ? 'Cascais' : nome))?.campoNome ?? null,
      is_friendly: false,
      is_active: true,
      tournament_id: torneioId,
      matchday: m.matchday,
      opponent_id: deles.opponent_id,
      home_away: emCasa ? 'home' : 'away',
    })
    ligacoes.push({ jogoId: m.id, eventoId: id })
  }

  if (novos.length > 0) {
    const { error } = await supabase.from('events').upsert(novos, { onConflict: 'id', ignoreDuplicates: true })
    if (error) throw error
  }
  const respostas = await Promise.all(ligacoes.map(l =>
    supabase.from('tournament_matches').update({ event_id: l.eventoId }).eq('id', l.jogoId).is('event_id', null)))
  const falhou = respostas.find(r => r.error)
  if (falhou?.error) throw falhou.error

  const { data: atual, error: erroRegras } = await supabase.from('tournaments').select('rules').eq('id', torneioId).maybeSingle()
  if (erroRegras) throw erroRegras
  const { error: erroMarca } = await supabase
    .from('tournaments').update({ rules: { ...atual?.rules, eventos_oficiais_criados: grupoId } }).eq('id', torneioId)
  if (erroMarca) throw erroMarca
  return novos.length
}
