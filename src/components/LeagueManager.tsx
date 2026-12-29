import React, { useEffect, useState } from 'react'
import { Botao, BotaoIcone } from './ui'
import { supabase } from '../lib/supabaseClient'
import { Trash2, Shield, Plus, Pencil } from 'lucide-react'
import { toast } from '../context/ToastContext'
import { ConfirmModal } from './ConfirmModal'
import { Modal } from './Modal'
import { EcraDetalhe } from './EcraDetalhe'
import { CLUBE_SIGLA } from '../lib/clube'
import { useClub } from '../context/ClubContext'
import { equipaDoTorneio } from '../lib/classificacao'
import {
  isTorneioEliminatoria,
  obterFasesEliminatoria,
  DEFAULT_KNOCKOUT_TOURNAMENT_RULES,
  type KnockoutRoundDef,
} from './clube/torneios'
import { useAlteracoesPorGravar } from '../hooks/useAlteracoesPorGravar'
import { UnsavedChangesModal } from './UnsavedChangesModal'
import { mensagemDeErro } from '../lib/erros'
import { CLASSE_CAMPO } from './ui/formulario'

interface LeagueManagerProps {
  tournamentId: string
  onClose: () => void
}

// Gestão de Grupos e Equipas de um torneio. A introdução de jornadas e
// resultados passou para a Classificação (StandingsPage) — faz mais sentido
// ficar junto da tabela que esses resultados alimentam, em vez de aqui.
//
// É um ecrã (`EcraDetalhe`), com "‹ Torneios", desde 2026-09-25. Era uma
// janela escrita à mão sem role="dialog", sem Escape e sem prisão de foco — o
// Tab continuava na lista por baixo —, e é uma área de trabalho, com o seu
// próprio modal de novo grupo por cima.
export const LeagueManager: React.FC<LeagueManagerProps> = ({ tournamentId, onClose }) => {
  const { clubSettings } = useClub()
  const [tournament, setTournament] = useState<any>(null)
  const [groups, setGroups] = useState<any[]>([])
  const [teams, setTeams] = useState<any[]>([])
  const [opponents, setOpponents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedGroupForTeam, setSelectedGroupForTeam] = useState<string>('')
  const [selectedOpponentToAdd, setSelectedOpponentToAdd] = useState<string>('')

  // New Group modal
  const [isNewGroupModalOpen, setIsNewGroupModalOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupPhase, setNewGroupPhase] = useState('1')

  /* Um grupo meio preenchido não se perde num Escape ou num clique ao lado. */
  const guardaGrupo = useAlteracoesPorGravar({
    aberto: isNewGroupModalOpen,
    valores: [newGroupName, newGroupPhase],
    aoGravar: () => handleAddGroup(),
    aoSair: () => setIsNewGroupModalOpen(false),
    descricao: 'O grupo que estás a criar ainda não foi gravado. Se saíres agora, perde-se.',
  })

  // Modal genérico de confirmação — substitui os confirm() nativos do browser
  const [confirmModalConfig, setConfirmModalConfig] = useState<{
    isOpen: boolean
    title: string
    description?: string
    confirmText?: string
    onConfirm: () => void | Promise<void>
  }>({
    isOpen: false,
    title: '',
    onConfirm: () => {}
  })
  const closeConfirmModal = () => setConfirmModalConfig(prev => ({ ...prev, isOpen: false }))

  const [adversarioEmEdicao, setAdversarioEmEdicao] = useState<{ id: string; name: string; initials: string } | null>(null)
  const [gravandoAdversario, setGravandoAdversario] = useState(false)

  // Fases da Taça / Eliminatória
  const [fasesTaca, setFasesTaca] = useState<KnockoutRoundDef[]>([])
  const [gravandoFases, setGravandoFases] = useState(false)

  const handleGravarAdversario = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!adversarioEmEdicao) return
    setGravandoAdversario(true)
    try {
      const payload = {
        name: adversarioEmEdicao.name.trim(),
        initials: adversarioEmEdicao.initials.trim() || null,
      }
      const { error } = await supabase
        .from('opponents')
        .update(payload)
        .eq('id', adversarioEmEdicao.id)
      if (error) throw error

      toast.success('Adversário atualizado com sucesso!')
      setTeams(prev =>
        prev.map(t =>
          t.opponent?.id === adversarioEmEdicao.id
            ? { ...t, opponent: { ...t.opponent, ...payload } }
            : t
        )
      )
      setOpponents(prev =>
        prev.map(o => (o.id === adversarioEmEdicao.id ? { ...o, ...payload } : o))
      )
      setAdversarioEmEdicao(null)
    } catch (err: any) {
      toast.error('Erro ao atualizar adversário: ' + mensagemDeErro(err))
    } finally {
      setGravandoAdversario(false)
    }
  }

  /* O efeito fica **depois** da função que chama: em cima referia uma `const`
     ainda por inicializar, o que só funciona porque o corpo do componente
     corre inteiro antes de o efeito disparar. */
  const fetchData = async () => {
    setLoading(true)
    const [tourRes, groupsRes, teamsRes, oppsRes] = await Promise.all([
      supabase.from('tournaments').select('*').eq('id', tournamentId).single(),
      supabase.from('tournament_groups').select('*').eq('tournament_id', tournamentId).order('name'),
      supabase.from('tournament_teams').select('*, opponent:opponents(*)').eq('tournament_id', tournamentId),
      supabase.from('opponents').select('*').order('name')
    ])

    if (tourRes.data) {
      setTournament(tourRes.data)
      setFasesTaca(obterFasesEliminatoria(tourRes.data.rules))
    }
    if (groupsRes.data) {
      setGroups(groupsRes.data)
      if (groupsRes.data.length === 1) {
        setSelectedGroupForTeam(groupsRes.data[0].id)
      }
    }
    if (teamsRes.data) setTeams(teamsRes.data)
    if (oppsRes.data) setOpponents(oppsRes.data)

    const firstError = tourRes.error || groupsRes.error || teamsRes.error || oppsRes.error
    if (firstError) {
      toast.error('Erro ao carregar dados da liga: ' + mensagemDeErro(firstError))
    }

    setLoading(false)
  }

  useEffect(() => {
    fetchData()
  }, [tournamentId])

  const handleSalvarFasesTaca = async () => {
    setGravandoFases(true)
    try {
      const currentRules = tournament?.rules || DEFAULT_KNOCKOUT_TOURNAMENT_RULES
      const novasRegras = {
        ...currentRules,
        knockout_rounds: fasesTaca.map((f, i) => ({
          round: i + 1,
          name: f.name.trim() || `Fase ${i + 1}`,
        })),
      }
      const { error } = await supabase.from('tournaments').update({ rules: novasRegras }).eq('id', tournamentId)
      if (error) throw error
      toast.success('Fases da eliminatória guardadas com sucesso!')
      setTournament((prev: any) => ({ ...prev, rules: novasRegras }))
    } catch (err: any) {
      toast.error('Erro ao guardar fases: ' + mensagemDeErro(err))
    } finally {
      setGravandoFases(false)
    }
  }

  const handleAddGroup = async () => {
    if (!newGroupName.trim()) return
    const phase = parseInt(newGroupPhase) || 1
    const { error } = await supabase.from('tournament_groups').insert([{ tournament_id: tournamentId, name: newGroupName.trim(), phase }])
    if (error) {
      toast.error('Não foi possível criar o grupo: ' + mensagemDeErro(error))
      return
    }
    toast.success('Grupo criado com sucesso!')
    setNewGroupName('')
    setNewGroupPhase('1')
    setIsNewGroupModalOpen(false)
    fetchData()
  }

  const handleAddTeamToGroup = async () => {
    if (!selectedGroupForTeam || !selectedOpponentToAdd) return

    // selectedOpponentToAdd = 'csc' for Cascais, otherwise UUID
    const opponent_id = selectedOpponentToAdd === 'csc' ? null : selectedOpponentToAdd

    /* Uma equipa está num só grupo **de cada fase**: quem se apura entra
       também no da fase seguinte, com uma inscrição nova. */
    const faseDoGrupo = (id: string | null) => groups.find(g => g.id === id)?.phase ?? 1
    const existing = teams.find(t =>
      (t.opponent_id ?? null) === opponent_id && faseDoGrupo(t.group_id) === faseDoGrupo(selectedGroupForTeam))
    if (existing) {
      toast.warning('Esta equipa já está num grupo desta fase.')
      return
    }

    const { error } = await supabase.from('tournament_teams').insert([{
      tournament_id: tournamentId,
      group_id: selectedGroupForTeam,
      opponent_id
    }])

    if (error) {
      toast.error('Não foi possível adicionar a equipa: ' + mensagemDeErro(error))
      return
    }

    if (groups.length !== 1) setSelectedGroupForTeam('')
    setSelectedOpponentToAdd('')
    fetchData()
  }

  const handleRemoveTeam = (id: string) => {
    setConfirmModalConfig({
      isOpen: true,
      title: 'Tirar equipa do grupo',
      description: 'Esta equipa deixa de fazer parte do grupo. Os resultados já registados não são eliminados.',
      confirmText: 'Sim, tirar do grupo',
      onConfirm: async () => {
        closeConfirmModal()
        const { error } = await supabase.from('tournament_teams').delete().eq('id', id)
        if (error) {
          toast.error('Não foi possível tirar a equipa: ' + mensagemDeErro(error))
          return
        }
        fetchData()
      }
    })
  }

  /* Só as fases seguintes: é o desfazer de "Criar 2.ª fase". Eliminar um grupo
     da primeira levava a classificação da época inteira. */
  const handleRemoveGroup = (g: { id: string; name: string }) => {
    setConfirmModalConfig({
      isOpen: true,
      title: `Eliminar ${g.name}`,
      description: 'As equipas, os jogos e os resultados desta fase são eliminados. A primeira fase e os eventos na Agenda ficam como estão.',
      confirmText: 'Sim, eliminar fase',
      onConfirm: async () => {
        closeConfirmModal()
        const { error } = await supabase.from('tournament_groups').delete().eq('id', g.id)
        if (error) {
          toast.error('Não foi possível eliminar a fase: ' + mensagemDeErro(error))
          return
        }
        toast.success('Fase eliminada.')
        fetchData()
      }
    })
  }

  const ehTaca = isTorneioEliminatoria(tournament)

  return (
    <>
    <EcraDetalhe
      aberto
      voltarPara="Torneios"
      aoVoltar={onClose}
      sobrancelha={ehTaca ? 'Fases e equipas da Taça' : 'Grupos e equipas'}
      titulo={tournament?.name ?? 'Torneio'}
      legenda={[tournament?.season, tournament?.organizer_name ? `Organização: ${tournament.organizer_name}` : null]
        .filter(Boolean).join(' · ') || undefined}
    >
        <div>
          {loading ? (
            <div className="text-center py-10 text-white/62 font-bold">A carregar...</div>
          ) : (
            <div className="space-y-6">
              {ehTaca ? (
                /* Configuração das Fases da Taça (estilo campeonato) */
                <div className="cartao-simples p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                    <div>
                      <h4 className="font-display font-black text-white text-[14px]">
                        Fases da Eliminatória ({fasesTaca.length})
                      </h4>
                      <p className="text-[11px] text-white/60 mt-0.5">
                        Define a sequência e os nomes das eliminatórias desta competição.
                      </p>
                    </div>
                    <Botao onClick={handleSalvarFasesTaca} disabled={gravandoFases}>
                      {gravandoFases ? 'A guardar…' : 'Guardar fases'}
                    </Botao>
                  </div>

                  <div className="space-y-2">
                    {fasesTaca.map((f, idx) => (
                      <div key={idx} className="flex items-center gap-2 bg-white/5 p-2 rounded-xl border border-white/10">
                        <span className="w-7 h-7 rounded-lg bg-csc-gold/20 text-csc-gold font-display font-black text-[12px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={f.name}
                          onChange={e => {
                            const val = e.target.value
                            setFasesTaca(prev => prev.map((item, i) => (i === idx ? { ...item, name: val } : item)))
                          }}
                          placeholder="Nome da Fase (ex: Quartos de Final)"
                          className={CLASSE_CAMPO}
                        />
                        {fasesTaca.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setFasesTaca(prev => prev.filter((_, i) => i !== idx))}
                            title="Remover esta fase"
                            className="p-2 text-red-400 hover:bg-red-400/10 rounded-lg shrink-0 cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setFasesTaca(prev => [...prev, { round: prev.length + 1, name: `Fase ${prev.length + 1}` }])}
                    className="w-full py-2 rounded-xl border border-dashed border-csc-gold/40 text-csc-gold hover:bg-csc-gold/10 font-display font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={13} />
                    Adicionar nova fase
                  </button>
                </div>
              ) : (
                <>
                  <Botao
                    aparencia="vidro"
                    largo
                    onClick={() => setIsNewGroupModalOpen(true)}
                  >
                    <Plus size={15} />
                    Novo grupo
                  </Botao>
                  <p className="text-xs text-white/62 -mt-2">
                    As jornadas (jogos, datas e resultados) gerem-se na página de Classificações, depois de criares aqui os grupos e as equipas.
                  </p>
                </>
              )}

              {/* Add Team UI */}
              {groups.length > 0 && (
                <div className="cartao-simples p-4 flex flex-wrap gap-3 items-end">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs font-bold text-white/60 mb-1">
                      {ehTaca ? 'Quadro / Grupo' : 'Grupo'}
                    </label>
                    <select
                      value={selectedGroupForTeam}
                      onChange={e => setSelectedGroupForTeam(e.target.value)}
                      className={CLASSE_CAMPO}
                    >
                      <option value="">Escolhe o grupo</option>
                      {groups.map(g => (
                        <option key={g.id} value={g.id}>{g.name} (Fase {g.phase})</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs font-bold text-white/60 mb-1">Equipa</label>
                    <select
                      value={selectedOpponentToAdd}
                      onChange={e => setSelectedOpponentToAdd(e.target.value)}
                      className={CLASSE_CAMPO}
                    >
                      <option value="">Escolhe a equipa</option>
                      <option value="csc">{CLUBE_SIGLA} (nós)</option>
                      {opponents.map(o => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={handleAddTeamToGroup}
                    disabled={!selectedGroupForTeam || !selectedOpponentToAdd}
                    className="px-4 py-2 bg-csc-blue text-white rounded-lg text-sm font-bold hover:bg-csc-blue disabled:opacity-50 cursor-pointer"
                  >
                    Adicionar Equipa
                  </button>
                </div>
              )}

              {groups.length === 0 ? (
                <div className="text-center py-6 bg-white/4 rounded-xl border border-dashed border-white/15 text-white/62 text-sm">
                  {ehTaca
                    ? 'Nenhum quadro configurado. Cria o "Quadro Competitivo" para associar as equipas participantes.'
                    : 'Nenhum grupo configurado. Cria o "Grupo Único" ou "Grupo A", "Grupo B".'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {groups.map(g => (
                    <div key={g.id} className="cartao-simples p-4">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <h4 className="font-black text-white">{g.name} <span className="text-xs text-white/62 font-medium">(Fase {g.phase})</span></h4>
                        {!ehTaca && g.phase > 1 && (
                          <BotaoIcone rotulo={`Eliminar ${g.name}`} icone={Trash2} perigo discreto onClick={() => handleRemoveGroup(g)} />
                        )}
                      </div>
                      <div className="space-y-2">
                        {teams.filter(t => t.group_id === g.id).map(t => {
                          const { sigla, logo, eOClube } = equipaDoTorneio(t, clubSettings)
                          return (
                            <div key={t.id} className="text-sm font-medium text-white/80 bg-white/6 px-3 py-2 rounded-lg flex justify-between items-center gap-2">
                              <span className="flex items-center gap-2 min-w-0">
                                {logo ? (
                                  <img src={logo} alt="" className="w-5 h-5 rounded-full object-contain bg-white shrink-0" />
                                ) : (
                                  <Shield size={16} className={eOClube ? 'text-csc-gold' : 'text-white/62'} />
                                )}
                                <span className={`truncate ${eOClube ? 'font-bold text-csc-gold' : ''}`}>{sigla}</span>
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {!eOClube && t.opponent && (
                                  <BotaoIcone
                                    rotulo={`Editar sigla e nome de ${t.opponent.name}`}
                                    icone={Pencil}
                                    discreto
                                    onClick={() => setAdversarioEmEdicao({ id: t.opponent.id, name: t.opponent.name, initials: t.opponent.initials || '' })}
                                  />
                                )}
                                {!eOClube && (
                                  <BotaoIcone rotulo="Tirar a equipa do grupo" icone={Trash2} perigo discreto onClick={() => handleRemoveTeam(t.id)} />
                                )}
                              </div>
                            </div>
                          )
                        })}
                        {teams.filter(t => t.group_id === g.id).length === 0 && (
                          <div className="text-xs text-white/62 italic">Sem equipas neste grupo.</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
    </EcraDetalhe>

      {/* MODAL: Criar Novo Grupo — mesma moldura partilhada da Nova Jornada */}
      <Modal
        isOpen={isNewGroupModalOpen}
        onClose={guardaGrupo.tentarFechar}
        size="md"
        headerStyle="brand"
        icon={<Plus size={18} className="text-csc-gold" />}
        title="Novo Grupo"
        footer={
          <>
            <Botao aparencia="vidro" onClick={guardaGrupo.tentarFechar}>Cancelar</Botao>
            <Botao onClick={handleAddGroup} disabled={!newGroupName.trim()}>
              Criar Grupo
            </Botao>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-white/60 mb-1" htmlFor="novo-grupo-nome">Nome do Grupo *</label>
            <input
              id="novo-grupo-nome"
              type="text"
              value={newGroupName}
              onChange={e => setNewGroupName(e.target.value)}
              placeholder="Ex: Grupo A, Apuramento Campeão"
              className={CLASSE_CAMPO}
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-white/60 mb-1" htmlFor="novo-grupo-fase">Fase</label>
            <select
              id="novo-grupo-fase"
              value={newGroupPhase}
              onChange={e => setNewGroupPhase(e.target.value)}
              className={CLASSE_CAMPO}
            >
              <option value="1">Fase 1 (Fase Inicial)</option>
              <option value="2">Fase 2 (Fase Final)</option>
            </select>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={confirmModalConfig.isOpen}
        title={confirmModalConfig.title}
        description={confirmModalConfig.description}
        confirmText={confirmModalConfig.confirmText}
        onConfirm={confirmModalConfig.onConfirm}
        onCancel={closeConfirmModal}
      />

      <UnsavedChangesModal {...guardaGrupo.props} />

      <Modal
        isOpen={Boolean(adversarioEmEdicao)}
        onClose={() => setAdversarioEmEdicao(null)}
        title="Editar equipa adversária"
        icon={<Shield size={20} className="text-csc-gold" />}
      >
        {adversarioEmEdicao && (
          <form onSubmit={handleGravarAdversario} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-white/60 mb-1" htmlFor="lm-adv-nome">
                Nome da equipa *
              </label>
              <input
                id="lm-adv-nome"
                type="text"
                required
                value={adversarioEmEdicao.name}
                onChange={e => setAdversarioEmEdicao({ ...adversarioEmEdicao, name: e.target.value })}
                className={CLASSE_CAMPO}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-white/60 mb-1" htmlFor="lm-adv-sigla">
                Sigla nos placares e tabelas
              </label>
              <input
                id="lm-adv-sigla"
                type="text"
                value={adversarioEmEdicao.initials}
                onChange={e => setAdversarioEmEdicao({ ...adversarioEmEdicao, initials: e.target.value })}
                placeholder="Ex: GDPCC"
                className={CLASSE_CAMPO}
              />
              <p className="text-[11px] text-white/60 mt-1">
                Aparece na classificação do torneio e nos placares de jogos.
              </p>
            </div>
            <div className="pt-3 border-t border-white/10 flex gap-2 justify-end">
              <Botao aparencia="vidro" type="button" onClick={() => setAdversarioEmEdicao(null)}>
                Cancelar
              </Botao>
              <Botao type="submit" disabled={gravandoAdversario}>
                {gravandoAdversario ? 'A guardar…' : 'Guardar alterações'}
              </Botao>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
