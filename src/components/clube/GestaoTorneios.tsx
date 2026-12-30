import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useVoltarDaFicha } from '../../hooks/useVoltarDaFicha'
import { Trophy, Shield, Trash2, Save, ChevronDown, Pencil, Sparkles } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { extractRolesFromProfile } from '../../context/AuthContext'
import { toast } from '../../context/ToastContext'
import { triggerHaptic } from '../../utils/haptics'
import { EcraDetalhe } from '../EcraDetalhe'
import { Botao, BotaoIcone, EstadoVazio, Pastilha, BotaoCriar } from '../ui'
import { useAlteracoesPorGravar } from '../../hooks/useAlteracoesPorGravar'
import { UnsavedChangesModal } from '../UnsavedChangesModal'
import { ConfirmModal } from '../ConfirmModal'
import { LeagueManager } from '../LeagueManager'
import { CAMPO, ETIQUETA } from './comum'
import {
  DEFAULT_TOURNAMENT_RULES,
  DEFAULT_KNOCKOUT_TOURNAMENT_RULES,
  DEFAULT_SIDELINE_TOURNAMENT_RULES,
  DEFAULT_TACA_CASCAIS_RULES,
  obterFasesEliminatoria,
  type KnockoutRoundDef,
  redistributeInstallments,
  isTorneioEliminatoria,
  verificarElegibilidadeIdadeTorneio,
  type Torneio,
  type TournamentRules,
} from './torneios'
import {
  garantirTacaVeteranos2026,
  NOME_TACA_VETERANOS_2026,
  EPOCA_TACA_VETERANOS_2026,
  ORGANIZADOR_TACA_VETERANOS_2026,
  IMAGEM_TACA_VETERANOS_2026,
} from '../../lib/tacaVeteranos2026'
import { garantirSidelineVeteranos2026 } from '../../lib/sidelineVeteranos2026'
import { mensagemDeErro } from '../../lib/erros'
import { ProcuraEFiltros } from '../ProcuraEFiltros'
import type { PropsDaSeccao } from './seccao'
import BottomSheet from '../BottomSheet'

/*
  Torneios e jornadas (ecrã 9a, e o gestor de liga).

  Era o quarto separador do `AdminDashboard`; hoje é um ecrã aberto a partir
  do Clube. O formulário das regras veio inteiro, tal como estava — são regras
  de prova, não desenho, e reescrevê-las era arriscar perder uma.

  O `?criar=jornada` da folha do [+] chega aqui: abre o gestor de liga do
  torneio a decorrer, que é onde uma jornada se cria.
*/

const ROTULO_ESTADO = { ativo: 'A decorrer', agendado: 'Agendados', terminado: 'Terminados' } as const

export const GestaoTorneios: React.FC<PropsDaSeccao> = ({ cabecalho }) => {
  const [params, setParams] = useSearchParams()

  const [tournaments, setTorneios] = useState<Torneio[]>([])
  const [profiles, setProfiles] = useState<any[]>([])
  const [tourSearch, setTourSearch] = useState('')
  const [tourStatusFilter, setTourStatusFilter] = useState<'all' | 'agendado' | 'ativo' | 'terminado'>('all')

  const [isTourModalOpen, setIsTourModalOpen] = useState(false)
  /* Os grupos e equipas de uma prova são um ecrã, e vão no endereço
     (`?liga=`) como as fichas: era estado local, e o retroceder do browser
     saía da página em vez de voltar aos Torneios. */
  const gestorDeLiga = params.get('liga')
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const abrirGestorDeLiga = (id: string) => {
    const seguintes = new URLSearchParams(params)
    seguintes.set('liga', id)
    setParams(seguintes)
  }
  const { aoVoltar: fecharGestorDeLiga } = useVoltarDaFicha(['liga'], 'Torneios')
  const [editingTourId, setEditingTourId] = useState<string | null>(null)
  const [tourName, setTourName] = useState('')
  const [tourSeason, setTourSeason] = useState('')
  const [tourStatus, setTourStatus] = useState<'agendado' | 'ativo' | 'terminado'>('agendado')
  const [tourOrganizerName, setTourOrganizerName] = useState('')
  const [tourImage, setTourImage] = useState<File | null>(null)
  const [existingTourImageUrl, setExistingTourImageUrl] = useState<string | null>(null)
  const [uploadingTourImage, setUploadingTourImage] = useState(false)
  const [tourRules, setTourRules] = useState<TournamentRules>(DEFAULT_TOURNAMENT_RULES)
  const [tourPlayers, setTourPlayers] = useState<string[]>([])
  /* Os inscritos vêm da rede depois de o formulário abrir; até chegarem, o
     guarda de alterações não tira a fotografia. */
  const [inscritosCarregados, setInscritosCarregados] = useState(true)

  const [confirmacao, setConfirmacao] = useState<{
    isOpen: boolean
    title: string
    description?: string
    onConfirm: () => void | Promise<void>
  }>({ isOpen: false, title: '', onConfirm: () => {} })

  const carregar = async () => {
    const [resTorneios, resPlantel] = await Promise.all([
      supabase.from('tournaments').select('*').order('created_at', { ascending: false }),
      supabase.from('v_players_public')
        .select('id, name, shirt_name, jersey_number, birth_date, photo_url, position, role, roles')
        .order('name'),
    ])
    setTorneios((resTorneios.data as Torneio[]) ?? [])
    setProfiles(resPlantel.data ?? [])
  }

  useEffect(() => {
    carregar()
    garantirTacaVeteranos2026().then(id => {
      if (id) carregar()
    })
    garantirSidelineVeteranos2026().then(res => {
      if (res?.totalCriados) carregar()
    })
  }, [])

  /*
    O [+] da barra manda para cá com `?criar=jornada`. Uma jornada nasce dentro
    de um torneio, por isso abre-se o gestor de liga do que estiver a decorrer.
  */
  useEffect(() => {
    if (params.get('criar') !== 'jornada' || tournaments.length === 0) return
    const emCurso = tournaments.find(t => t.status === 'ativo') ?? tournaments[0]
    const seguintes = new URLSearchParams(params)
    seguintes.delete('criar')
    seguintes.set('liga', emCurso.id)
    setParams(seguintes, { replace: true })
  }, [params, setParams, tournaments])

  const abrirCriacao = () => {
    triggerHaptic('light')
    setEditingTourId(null)
    setTourName('')
    setTourSeason('')
    setTourStatus('agendado')
    setTourOrganizerName('')
    setTourImage(null)
    setExistingTourImageUrl(null)
    setTourRules(DEFAULT_TOURNAMENT_RULES)
    setTourPlayers([])
    setInscritosCarregados(true)
    setIsTourModalOpen(true)
  }

  const aplicarModeloTacaCascais = () => {
    triggerHaptic('light')
    if (!tourName.trim()) setTourName(NOME_TACA_VETERANOS_2026)
    if (!tourSeason.trim()) setTourSeason(EPOCA_TACA_VETERANOS_2026)
    if (!tourOrganizerName.trim()) setTourOrganizerName(ORGANIZADOR_TACA_VETERANOS_2026)
    if (!existingTourImageUrl && !tourImage) setExistingTourImageUrl(IMAGEM_TACA_VETERANOS_2026)
    setTourRules(prev => ({
      ...DEFAULT_TACA_CASCAIS_RULES,
      registration_fee: prev.registration_fee,
      knockout_matches: prev.knockout_matches,
    }))
    toast.success('Regras da Taça de Cascais (UCFFCC) aplicadas!')
  }

  const aplicarModeloSideline = () => {
    triggerHaptic('light')
    if (!tourName.trim()) setTourName('Liga Masters +35')
    if (!tourSeason.trim()) setTourSeason('2026/2027')
    if (!tourOrganizerName.trim()) setTourOrganizerName('Sideline Events')
    setTourRules(prev => ({
      ...DEFAULT_SIDELINE_TOURNAMENT_RULES,
      registration_fee: prev.registration_fee,
      segunda_fase_criada: prev.segunda_fase_criada,
      calendario_oficial_aplicado: prev.calendario_oficial_aplicado,
      eventos_oficiais_criados: prev.eventos_oficiais_criados,
    }))
    toast.success('Regras da Liga Sideline (+35) aplicadas!')
  }

  const abrirEdicao = async (t: Torneio) => {
    triggerHaptic('light')
    setEditingTourId(t.id)
    setTourName(t.name)
    setTourSeason(t.season || '')
    setTourStatus(t.status)
    setTourOrganizerName(t.organizer_name || '')
    setTourImage(null)
    setExistingTourImageUrl(t.image_url || null)
    const baseRules = isTorneioEliminatoria(t) ? DEFAULT_KNOCKOUT_TOURNAMENT_RULES : DEFAULT_TOURNAMENT_RULES
    setTourRules({ ...baseRules, ...(t.rules || {}) })
    setTourPlayers([])
    setInscritosCarregados(false)
    setIsTourModalOpen(true)

    const { data } = await supabase.from('tournament_players').select('player_id').eq('tournament_id', t.id)
    setTourPlayers((data ?? []).map(linha => linha.player_id))
    setInscritosCarregados(true)
  }

  /*
    Uma categoria de despesa própria para a inscrição deste torneio, criada
    uma vez só. Reaproveita se já existir com o mesmo nome, já que
    `expense_categories.name` é único: cobre reabrir o formulário sem gravar,
    e torneios com nomes repetidos. Fica `allow_income` para também se poder
    criar um Encargo nesta categoria e cobrar aos jogadores.
  */
  const garantirCategoriaDeInscricao = async (nomeDoTorneio: string): Promise<string | null> => {
    const nome = 'Inscrição — ' + nomeDoTorneio
    try {
      const { data: existente } = await supabase
        .from('expense_categories').select('id').eq('name', nome).maybeSingle()
      if (existente) return existente.id
      const { data, error } = await supabase
        .from('expense_categories').insert([{ name: nome, allow_income: true }]).select('id').single()
      if (error) throw error
      return data.id
    } catch (err) {
      console.error('Erro ao criar a categoria de inscrição do torneio:', err)
      return null
    }
  }

  const gravar = async () => {
    if (!tourName.trim()) {
      toast.warning('O nome da competição é obrigatório.')
      return
    }

    setUploadingTourImage(true)
    let urlDaImagem: string | null = existingTourImageUrl

    try {
      let regras = tourRules
      if (tourRules.registration_fee && !tourRules.registration_fee.category_id) {
        const categoria = await garantirCategoriaDeInscricao(tourName.trim())
        if (categoria) {
          regras = { ...tourRules, registration_fee: { ...tourRules.registration_fee, category_id: categoria } }
        }
      }

      if (tourImage) {
        const extensao = tourImage.name.split('.').pop()
        const ficheiro = 'tournament_' + Math.random() + '.' + extensao
        const { error: erroUpload } = await supabase.storage
          .from('club_assets').upload(ficheiro, tourImage, { upsert: true })
        if (erroUpload) throw erroUpload
        const { data } = supabase.storage.from('club_assets').getPublicUrl(ficheiro)
        urlDaImagem = data.publicUrl
      }

      const valores = {
        name: tourName.trim(),
        season: tourSeason.trim(),
        status: tourStatus,
        organizer_name: tourOrganizerName.trim() || null,
        image_url: urlDaImagem,
        rules: regras,
      }

      const id = editingTourId
      if (id) {
        const { error } = await supabase.from('tournaments').update(valores).eq('id', id)
        if (error) throw error
        /* Apagar e reinserir: a lista de inscritos é curta, e um diff não
           compensa o risco de a deixar meia escrita. */
        const { error: erroApagar } = await supabase.from('tournament_players').delete().eq('tournament_id', id)
        if (erroApagar) throw erroApagar
        if (tourPlayers.length > 0) {
          const uniquePlayers = Array.from(new Set(tourPlayers))
          const { error: erroInscrever } = await supabase.from('tournament_players')
            .insert(uniquePlayers.map(pid => ({ tournament_id: id, player_id: pid })))
          if (erroInscrever) throw erroInscrever
        }
        toast.success('Torneio atualizado com sucesso!')
      } else {
        const { data, error } = await supabase.from('tournaments').insert([valores]).select().single()
        if (error) throw error
        /* O torneio já existe: se a inscrição falhar a seguir, gravar outra
           vez tem de o atualizar, e não criar um segundo. */
        if (data) setEditingTourId(data.id)
        if (data && tourPlayers.length > 0) {
          const uniquePlayers = Array.from(new Set(tourPlayers))
          const { error: erroInscrever } = await supabase.from('tournament_players')
            .insert(uniquePlayers.map(pid => ({ tournament_id: data.id, player_id: pid })))
          if (erroInscrever) throw erroInscrever
        }
        toast.success('Torneio criado com sucesso!')
      }

      setIsTourModalOpen(false)
      carregar()
    } catch (err: any) {
      toast.error('Erro ao guardar torneio: ' + mensagemDeErro(err))
    } finally {
      setUploadingTourImage(false)
    }
  }

  const aoSubmeter = async (e: React.FormEvent) => {
    e.preventDefault()
    await gravar()
  }

  /* Os inscritos entram na comparação ordenados: a ordem em que os nomes
     chegam da rede não é uma alteração de quem está a editar. */
  const guarda = useAlteracoesPorGravar({
    aberto: isTourModalOpen,
    // É um ecrã: o retroceder do browser é o "‹".
    ecraDeFormulario: true,
    pronto: inscritosCarregados,
    valores: [
      editingTourId, tourName, tourSeason, tourStatus, tourOrganizerName,
      tourImage?.name ?? null, tourRules, [...tourPlayers].sort(),
    ],
    aoGravar: gravar,
    aoSair: () => setIsTourModalOpen(false),
    descricao: 'As alterações a este torneio ainda não foram gravadas. Se saíres agora, perdem-se.',
  })

  const eliminar = (id: string, nome: string) => {
    setConfirmacao({
      isOpen: true,
      title: 'Eliminar torneio',
      description: 'Tens a certeza que queres eliminar o torneio "' + nome + '"?',
      onConfirm: async () => {
        setConfirmacao(prev => ({ ...prev, isOpen: false }))
        const { error } = await supabase.from('tournaments').delete().eq('id', id)
        if (error) {
          toast.error('Erro ao eliminar torneio: ' + mensagemDeErro(error))
          return
        }
        toast.success('Torneio eliminado!')
        carregar()
      },
    })
  }

  const filtrados = tournaments.filter(t => {
    const q = tourSearch.toLowerCase().trim()
    const bateNoTexto = !q || t.name.toLowerCase().includes(q) || (t.season && t.season.toLowerCase().includes(q))
    const bateNoEstado = tourStatusFilter === 'all' || t.status === tourStatusFilter
    return bateNoTexto && bateNoEstado
  })

  const isFormatoTaca = tourRules.format === 'knockout'

  return (
    <>
      <div className="space-y-4">
        {/* Procura, funil e [+]. O estado era uma fila segmentada à vista,
            com os valores da base em `capitalize` ("ativo"); é filtro, e vai
            para a persiana como em todas as listas. */}
        {cabecalho(<BotaoCriar rotulo="Criar torneio" onClick={abrirCriacao} />)}
        <ProcuraEFiltros
          procura={tourSearch}
          aoProcurar={setTourSearch}
          placeholder="Nome ou época"
          rotulo="Procurar torneios"
          aoAbrirFiltros={() => setFiltrosAbertos(true)}
          filtrosAtivos={tourStatusFilter !== 'all'}
          resumo={tourStatusFilter === 'all' ? [] : [ROTULO_ESTADO[tourStatusFilter]]}
          contagem={`${filtrados.length} de ${tournaments.length}`}
          aoLimpar={() => { setTourSearch(''); setTourStatusFilter('all') }}
        />

        <BottomSheet
          isOpen={filtrosAbertos}
          onClose={() => setFiltrosAbertos(false)}
          title="Filtrar torneios"
          tone="dark"
          footer={
            <>
              <Botao aparencia="vidro" onClick={() => setTourStatusFilter('all')} disabled={tourStatusFilter === 'all'}>
                Limpar
              </Botao>
              <Botao onClick={() => setFiltrosAbertos(false)}>Ver {filtrados.length}</Botao>
            </>
          }
        >
          <p className={ETIQUETA}>Estado</p>
          <div className="flex flex-wrap gap-2">
            {(['all', 'ativo', 'agendado', 'terminado'] as const).map(st => (
              <Pastilha key={st} ativa={tourStatusFilter === st} onClick={() => setTourStatusFilter(st)}>
                {st === 'all' ? 'Todos' : ROTULO_ESTADO[st]}
              </Pastilha>
            ))}
          </div>
        </BottomSheet>

        {/* Lista de Torneios */}
        {/* Um cartão, e os torneios como linhas lá dentro. Era um cartão cujo
            único conteúdo eram outros cartões, com três botões em caixa e
            sombra em cada um. */}
        <div className="cartao-simples text-white overflow-hidden">
          {filtrados.length === 0 ? (
            <EstadoVazio icone={Trophy} titulo="Nenhum torneio encontrado." texto="Tenta mudar a procura ou cria uma competição nova." />
          ) : (
            <div>
              {filtrados.map(t => {
                const ehTaca = isTorneioEliminatoria(t)
                return (
                  <div
                    key={t.id}
                    className="linha-leve flex justify-between items-center gap-3 pl-4 pr-2 py-3"
                  >
                    {/* O estado é a cor da letra pequena, e não uma pastilha
                        com moldura por baixo do nome. */}
                    <div className="min-w-0">
                      <h4 className="font-display font-extrabold text-[13.5px] text-white truncate">{t.name}</h4>
                      <p className="text-[11px] mt-0.5 truncate">
                        <span className={`font-bold ${
                          t.status === 'ativo' ? 'text-csc-verde-texto' :
                          t.status === 'terminado' ? 'text-white/55' : 'text-csc-gold'
                        }`}>
                          {({ ativo: 'A decorrer', agendado: 'Agendado', terminado: 'Terminado' } as Record<string, string>)[t.status] ?? t.status}
                        </span>
                        {t.season && <span className="text-white/55"> · {t.season}</span>}
                        <span className="text-white/50"> · {ehTaca ? 'Taça / Eliminatórias' : 'Liga'}</span>
                      </p>
                    </div>

                    {/* Os três botões sem caixa (`discreto`): continuam com 44px
                        de alvo, e deixam de ser três quadrados por linha. */}
                    <div className="flex items-center shrink-0">
                      <BotaoIcone discreto rotulo={`Gerir Grupos e Equipas: ${t.name}`} icone={Shield} onClick={() => abrirGestorDeLiga(t.id)} />
                      <BotaoIcone discreto rotulo={`Editar o torneio ${t.name}`} icone={Pencil} onClick={() => abrirEdicao(t)} />
                      <BotaoIcone discreto rotulo={`Eliminar o torneio ${t.name}`} icone={Trash2} perigo onClick={() => eliminar(t.id, t.name)} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Criar e editar um torneio é um ecrã, não um modal: são campos de
          regras, pontuação, desempates, inscritos —, e numa caixa a 90% da
          altura liam-se a rolar por dentro de outra página. */}
      <EcraDetalhe
        aberto={isTourModalOpen}
        voltarPara="Torneios"
        aoVoltar={guarda.tentarFechar}
        sobrancelha={editingTourId ? 'Editar torneio' : 'Torneio'}
        titulo={editingTourId ? (tourName.trim() || 'Torneio') : 'Novo torneio'}
      >
            <form onSubmit={aoSubmeter} className="space-y-4">
              <div>
                <label className={ETIQUETA}>
                  Nome da Competição *
                </label>
                <input
                  type="text"
                  required
                  value={tourName}
                  onChange={e => setTourName(e.target.value)}
                  placeholder="Ex: Liga Veteranos AF Lisboa"
                  className={CAMPO}
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className={ETIQUETA}>
                    Época Desportiva
                  </label>
                  <input
                    type="text"
                    value={tourSeason}
                    onChange={e => setTourSeason(e.target.value)}
                    placeholder="Ex: 2025/2026"
                    className={CAMPO}
                  />
                </div>
                <div>
                  <label className={ETIQUETA}>
                    Estado do Torneio
                  </label>
                  <select
                    value={tourStatus}
                    onChange={e => setTourStatus(e.target.value as any)}
                    className={CAMPO}
                  >
                    <option value="agendado">Agendado</option>
                    <option value="ativo">Ativo (Em Curso)</option>
                    <option value="terminado">Terminado</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={ETIQUETA}>
                  Empresa Organizadora
                </label>
                <input
                  type="text"
                  value={tourOrganizerName}
                  onChange={e => setTourOrganizerName(e.target.value)}
                  placeholder="Ex: Associação de Futebol de Lisboa"
                  className={CAMPO}
                />
              </div>

              <div>
                <label className={ETIQUETA}>
                  Imagem do Torneio
                </label>
                {existingTourImageUrl && !tourImage && (
                  <div className="flex items-center gap-3 mb-2 p-2 bg-white/5 rounded-xl">
                    <img src={existingTourImageUrl} alt="Imagem Atual" className="w-10 h-10 object-contain p-1 bg-white rounded-lg border border-white/20" />
                    <span className="text-xs text-white/60 font-medium truncate flex-1">Imagem atualmente guardada</span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => setTourImage(e.target.files ? e.target.files[0] : null)}
                  className="w-full px-4 py-2 rounded-xl text-xs bg-white/5 text-white/70 file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-csc-gold file:text-csc-tinta"
                />
                <p className="text-[11px] text-white/62 font-medium mt-1">Acompanha os ecrãs desta competição (Gestão da Liga, Classificações, badges de jogo).</p>
              </div>

              <details className="mt-4 rounded-xl bg-white/5 overflow-hidden group">
                <summary className="px-4 py-3 text-sm font-bold text-white/80 cursor-pointer flex justify-between items-center hover:bg-white/10 transition-colors">
                  <span>Regras da prova (opcional)</span>
                  <ChevronDown size={15} className="text-white/62 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="p-4 border-t border-white/10 grid grid-cols-1 gap-3 max-h-[380px] overflow-y-auto">
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/10 flex-wrap">
                    <h4 className="text-xs font-black text-white/62 uppercase tracking-wider">Formato da Competição</h4>
                    {isFormatoTaca ? (
                      <button
                        type="button"
                        onClick={aplicarModeloTacaCascais}
                        className="text-[11px] font-bold text-csc-gold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={11} />
                        Predefinir com regras da Taça de Cascais (UCFFCC)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={aplicarModeloSideline}
                        className="text-[11px] font-bold text-csc-gold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={11} />
                        Predefinir com regras da Sideline (Liga +35)
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Modelo de Liga</label>
                      <select
                        value={tourRules.format || 'single_league'}
                        onChange={e => {
                          const novoFormato = e.target.value as TournamentRules['format']
                          if (novoFormato === 'knockout' && tourRules.format !== 'knockout') {
                            setTourRules(prev => ({
                              ...DEFAULT_KNOCKOUT_TOURNAMENT_RULES,
                              registration_fee: prev.registration_fee,
                              knockout_matches: prev.knockout_matches,
                              format: 'knockout',
                            }))
                          } else {
                            setTourRules({ ...tourRules, format: novoFormato })
                          }
                        }}
                        className={CAMPO}
                      >
                        <option value="single_league">Liga Única (1 Fase)</option>
                        <option value="two_phases">2 Fases (Grupos + Fase Final)</option>
                        <option value="knockout">Taça / Eliminatórias (Taça de Portugal)</option>
                      </select>
                    </div>

                    {isFormatoTaca ? (
                      <div>
                        <label className={ETIQUETA}>Desempate na Eliminatória</label>
                        <select
                          value={tourRules.knockout_tiebreaker || 'penalties'}
                          onChange={e => setTourRules({ ...tourRules, knockout_tiebreaker: e.target.value as any })}
                          className={CAMPO}
                        >
                          <option value="penalties">Grandes Penalidades (no fim do tempo)</option>
                          <option value="extra_time_penalties">Prolongamento + Grandes Penalidades</option>
                          <option value="two_legs">Eliminatória a 2 Mãos</option>
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className={ETIQUETA}>Critério de Desempate</label>
                        <select
                          value={tourRules.tiebreaker || 'head_to_head'}
                          onChange={e => setTourRules({ ...tourRules, tiebreaker: e.target.value as any })}
                          className={CAMPO}
                        >
                          <option value="head_to_head">Confronto Direto (H2H)</option>
                          <option value="goal_difference">Diferença de Golos Geral</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {isFormatoTaca ? (
                    <div className="grid grid-cols-1 gap-3 col-span-1">
                      <div>
                        <label className={ETIQUETA}>Fase Inicial da Prova</label>
                        <select
                          value={tourRules.knockout_starting_round || 'round_of_16'}
                          onChange={e => {
                            const sr = e.target.value as any
                            const novasFases: KnockoutRoundDef[] = sr === 'quarter_finals'
                              ? [{ round: 1, name: 'Quartos de Final' }, { round: 2, name: 'Meias Finais' }, { round: 3, name: 'Final' }]
                              : sr === 'semi_finals'
                              ? [{ round: 1, name: 'Meias Finais' }, { round: 2, name: 'Final' }]
                              : [{ round: 1, name: 'Oitavos de Final' }, { round: 2, name: 'Quartos de Final' }, { round: 3, name: 'Meias Finais' }, { round: 4, name: 'Final' }]
                            setTourRules({
                              ...tourRules,
                              knockout_starting_round: sr,
                              knockout_rounds: novasFases,
                            })
                          }}
                          className={CAMPO}
                        >
                          <option value="round_of_16">Oitavos de Final (4 Fases)</option>
                          <option value="quarter_finals">Quartos de Final (3 Fases)</option>
                          <option value="semi_finals">Meias Finais (2 Fases)</option>
                          <option value="final">Apenas Final (1 Fase)</option>
                        </select>
                        <p className="text-[10px] text-white/50 mt-0.5">Define a estrutura inicial de eliminatórias da competição.</p>
                      </div>

                      {/* Lista configurável de Fases da Prova */}
                      <div className="bg-white/5 p-3 rounded-xl border border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-white uppercase tracking-wider">
                            Fases Configuradas ({obterFasesEliminatoria(tourRules).length})
                          </label>
                          <span className="text-[10px] text-csc-gold font-bold">Editável</span>
                        </div>

                        <div className="space-y-1.5">
                          {obterFasesEliminatoria(tourRules).map((f, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-md bg-csc-gold/20 text-csc-gold font-display font-black text-[11px] flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                value={f.name}
                                onChange={e => {
                                  const novoNome = e.target.value
                                  const fasesAtuais = obterFasesEliminatoria(tourRules)
                                  const atualizadas = fasesAtuais.map((item, i) => (i === idx ? { ...item, name: novoNome } : item))
                                  setTourRules({ ...tourRules, knockout_rounds: atualizadas })
                                }}
                                placeholder="Nome da Fase"
                                className={`${CAMPO} flex-1 py-1.5 text-xs`}
                              />
                              {obterFasesEliminatoria(tourRules).length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const fasesAtuais = obterFasesEliminatoria(tourRules)
                                    const filtradas = fasesAtuais.filter((_, i) => i !== idx).map((item, i) => ({ ...item, round: i + 1 }))
                                    setTourRules({ ...tourRules, knockout_rounds: filtradas })
                                  }}
                                  title="Remover esta fase"
                                  className="p-1.5 text-red-400 hover:bg-red-400/10 rounded-md shrink-0 cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const fasesAtuais = obterFasesEliminatoria(tourRules)
                            const novaLista = [
                              ...fasesAtuais,
                              { round: fasesAtuais.length + 1, name: `Fase ${fasesAtuais.length + 1}` },
                            ]
                            setTourRules({ ...tourRules, knockout_rounds: novaLista })
                          }}
                          className="w-full py-1.5 rounded-lg border border-dashed border-csc-gold/30 text-csc-gold hover:bg-csc-gold/10 font-display font-bold text-[10.5px] flex items-center justify-center gap-1 cursor-pointer mt-1"
                        >
                          + Adicionar Fase
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 col-span-1">
                      <div>
                        <label className={ETIQUETA}>Apurados Fase Final (topo)</label>
                        <input
                          type="number"
                          min="0"
                          value={tourRules.promotion_spots ?? 0}
                          onChange={e => setTourRules({ ...tourRules, promotion_spots: Number(e.target.value) })}
                          className={CAMPO}
                          placeholder="Ex: 2 (passam à fase seguinte)"
                        />
                        <p className="text-[10px] text-white/50 mt-0.5">Destaca as equipas apuradas na tabela.</p>
                      </div>
                      <div>
                        <label className={ETIQUETA}>Lugares Fundo (opcional)</label>
                        <input
                          type="number"
                          min="0"
                          value={tourRules.relegation_spots ?? 0}
                          onChange={e => setTourRules({ ...tourRules, relegation_spots: Number(e.target.value) })}
                          className={CAMPO}
                          placeholder="Ex: 0"
                        />
                        <p className="text-[10px] text-white/50 mt-0.5">Taça de consolação / descida.</p>
                      </div>
                    </div>
                  )}

                  <h4 className="col-span-1 text-xs font-black text-white/62 uppercase tracking-wider mb-[-5px] mt-2">Idades & Inscrições</h4>
                  <div className="grid grid-cols-2 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Idade Mínima</label>
                      <input type="number" min="0" value={tourRules.min_age} onChange={e => setTourRules({ ...tourRules, min_age: Number(e.target.value) })} className={CAMPO} />
                    </div>
                    <div>
                      <label className={ETIQUETA}>Ano Nasc. Máximo (opcional)</label>
                      <input
                        type="number"
                        min="1940"
                        max="2020"
                        value={tourRules.max_birth_year ?? ''}
                        onChange={e => setTourRules({
                          ...tourRules,
                          max_birth_year: e.target.value === '' ? null : Number(e.target.value),
                        })}
                        placeholder="Ex: 1990 (≤ 1990)"
                        className={CAMPO}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={ETIQUETA}>Permitir Exceções</label>
                    <select value={tourRules.exceptions_allowed ? 'true' : 'false'} onChange={e => setTourRules({ ...tourRules, exceptions_allowed: e.target.value === 'true' })} className={CAMPO}>
                      <option value="true">Sim</option>
                      <option value="false">Não</option>
                    </select>
                  </div>
                  <div>
                    <label className={ETIQUETA}>Máx. Exceções de Idade</label>
                    <input type="number" min="0" value={tourRules.exceptions_count} onChange={e => setTourRules({ ...tourRules, exceptions_count: Number(e.target.value) })} className={CAMPO} disabled={!tourRules.exceptions_allowed} />
                  </div>
                  <div className="grid grid-cols-2 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Idade Mín. da Exceção</label>
                      <input type="number" min="0" value={tourRules.exceptions_min_age} onChange={e => setTourRules({ ...tourRules, exceptions_min_age: Number(e.target.value) })} className={CAMPO} disabled={!tourRules.exceptions_allowed} />
                    </div>
                    <div>
                      <label className={ETIQUETA}>Ano Nasc. Máx. Exceção</label>
                      <input
                        type="number"
                        min="1940"
                        max="2020"
                        value={tourRules.exceptions_max_birth_year ?? ''}
                        onChange={e => setTourRules({
                          ...tourRules,
                          exceptions_max_birth_year: e.target.value === '' ? null : Number(e.target.value),
                        })}
                        placeholder="Ex: 1991"
                        className={CAMPO}
                        disabled={!tourRules.exceptions_allowed}
                      />
                    </div>
                  </div>

                  <h4 className="col-span-1 text-xs font-black text-white/62 uppercase tracking-wider mb-[-5px] mt-2">Plantel & Convocatórias</h4>
                  <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tourRules.unlimited_squad ?? false}
                      onChange={e => setTourRules({
                        ...tourRules,
                        unlimited_squad: e.target.checked,
                        max_squad_size: e.target.checked ? 999 : (tourRules.max_squad_size === 999 ? 25 : tourRules.max_squad_size),
                      })}
                      className="w-4 h-4 text-csc-tinta rounded"
                    />
                    <span>Número ilimitado de jogadores inscritos no plantel da Prova</span>
                  </label>
                  <div>
                    <label className={ETIQUETA}>Máx. Inscritos (Plantel)</label>
                    <input
                      type="number"
                      min="0"
                      value={tourRules.max_squad_size}
                      disabled={tourRules.unlimited_squad}
                      onChange={e => setTourRules({ ...tourRules, max_squad_size: Number(e.target.value) })}
                      className={`${CAMPO} disabled:opacity-50`}
                    />
                  </div>
                  <div>
                    <label className={ETIQUETA}>Máx. Convocados / Jogo</label>
                    <input type="number" min="0" value={tourRules.max_match_players} onChange={e => setTourRules({ ...tourRules, max_match_players: Number(e.target.value) })} className={CAMPO} />
                  </div>
                  <div className="grid grid-cols-1 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Prazo de Atualização da Lista</label>
                      <input
                        type="text"
                        value={tourRules.roster_update_deadline ?? ''}
                        onChange={e => setTourRules({ ...tourRules, roster_update_deadline: e.target.value })}
                        placeholder="Ex: Até às 17h00 da 5ª feira anterior ao jogo"
                        className={CAMPO}
                      />
                    </div>
                    <div>
                      <label className={ETIQUETA}>Exame Médico Válido Até (opcional)</label>
                      <input
                        type="date"
                        value={tourRules.medical_exam_valid_until ?? ''}
                        onChange={e => setTourRules({ ...tourRules, medical_exam_valid_until: e.target.value || null })}
                        className={CAMPO}
                      />
                    </div>
                  </div>
                  <div className="col-span-1 pt-1 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.forbid_fpf_federated ?? false}
                        onChange={e => setTourRules({ ...tourRules, forbid_fpf_federated: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Proibir jogadores federados na FPF (Futebol 11 ou Futsal) com jogos na época atual</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.exclusive_club_representation ?? true}
                        onChange={e => setTourRules({ ...tourRules, exclusive_club_representation: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Um jogador só pode representar um Clube no decorrer da Prova</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.require_id_document ?? true}
                        onChange={e => setTourRules({ ...tourRules, require_id_document: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Obrigatório apresentar documento de identificação em cada jogo</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.require_medical_exam ?? false}
                        onChange={e => setTourRules({ ...tourRules, require_medical_exam: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Obrigatório Exame Médico Desportivo válido</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.require_insurance ?? false}
                        onChange={e => setTourRules({ ...tourRules, require_insurance: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Obrigatório Seguro Desportivo válido</span>
                    </label>
                  </div>

                  <h4 className="col-span-1 text-xs font-black text-white/62 uppercase tracking-wider mb-[-5px] mt-2">Duração do Jogo, Subs & Equipamentos</h4>
                  <div>
                    <label className={ETIQUETA}>Duração Total (mins)</label>
                    <input type="number" min="0" value={tourRules.match_duration_mins} onChange={e => setTourRules({ ...tourRules, match_duration_mins: Number(e.target.value) })} className={CAMPO} />
                  </div>
                  <div className="grid grid-cols-2 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Duração 1ª Parte (mins)</label>
                      <input type="number" min="0" value={tourRules.half_duration_mins} onChange={e => setTourRules({ ...tourRules, half_duration_mins: Number(e.target.value) })} className={CAMPO} />
                    </div>
                    <div>
                      <label className={ETIQUETA}>Intervalo (mins)</label>
                      <input
                        type="number"
                        min="0"
                        value={tourRules.halftime_duration_mins ?? 10}
                        onChange={e => setTourRules({ ...tourRules, halftime_duration_mins: Number(e.target.value) })}
                        className={CAMPO}
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tourRules.rolling_subs ?? true}
                      onChange={e => setTourRules({ ...tourRules, rolling_subs: e.target.checked })}
                      className="w-4 h-4 text-csc-tinta rounded"
                    />
                    <span>Substituições volantes e sem limite</span>
                  </label>
                  <div>
                    <label className={ETIQUETA}>Conflito de Equipamentos (Equipamento Alternativo)</label>
                    <select
                      value={tourRules.kit_conflict_rule || 'away_changes'}
                      onChange={e => setTourRules({ ...tourRules, kit_conflict_rule: e.target.value as any })}
                      className={CAMPO}
                    >
                      <option value="away_changes">Muda a equipa visitante (fora)</option>
                      <option value="home_changes">Muda a equipa visitada / em casa (lado esquerdo do calendário)</option>
                    </select>
                  </div>

                  <h4 className="col-span-1 text-xs font-black text-white/62 uppercase tracking-wider mb-[-5px] mt-2">Disciplina, Sanções & Arbitragem</h4>
                  <div className="space-y-1">
                    <label className={ETIQUETA}>Amarelos para Suspensão</label>
                    <input
                      type="number"
                      min="0"
                      value={tourRules.yellow_cards_to_suspension}
                      onChange={e => setTourRules({
                        ...tourRules,
                        yellow_cards_to_suspension: Number(e.target.value),
                        yellow_cards_suspension_enabled: Number(e.target.value) > 0,
                      })}
                      className={CAMPO}
                    />
                    <p className="text-[10px] text-white/50">0 desativa a suspensão por amarelos acumulados (ex: 2 na Taça de Veteranos).</p>
                  </div>
                  <div>
                    <label className={ETIQUETA}>Resultado p/ Falta Comp.</label>
                    <input type="text" value={tourRules.walkover_score} onChange={e => setTourRules({ ...tourRules, walkover_score: e.target.value })} className={CAMPO} placeholder="Ex: 5-0 ou 3-0" />
                  </div>
                  <div className="grid grid-cols-2 gap-3 col-span-1">
                    <div>
                      <label className={ETIQUETA}>Entidade de Arbitragem</label>
                      <input
                        type="text"
                        value={tourRules.referee_entity ?? ''}
                        onChange={e => setTourRules({ ...tourRules, referee_entity: e.target.value })}
                        placeholder="Ex: NAFLS (AF Lisboa)"
                        className={CAMPO}
                      />
                    </div>
                    <div>
                      <label className={ETIQUETA}>Custo Arbitragem / Jogo (€)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={tourRules.referee_fee_per_match ?? ''}
                        onChange={e => setTourRules({
                          ...tourRules,
                          referee_fee_per_match: e.target.value === '' ? null : Number(e.target.value),
                        })}
                        placeholder="Ex: 50"
                        className={CAMPO}
                      />
                    </div>
                  </div>

                  <div className="col-span-1 sm:col-span-2 pt-2 border-t border-white/10 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.red_card_suspension ?? true}
                        onChange={e => setTourRules({ ...tourRules, red_card_suspension: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Suspensão automática de 1 jogo por Cartão Vermelho direto</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.double_yellow_suspension ?? true}
                        onChange={e => setTourRules({ ...tourRules, double_yellow_suspension: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Suspensão automática de 1 jogo por 2º Cartão Amarelo no mesmo jogo</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.violent_conduct_expulsion ?? false}
                        onChange={e => setTourRules({ ...tourRules, violent_conduct_expulsion: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Agressão violenta penalizada com impedimento de continuar a participar na Prova</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tourRules.suspensions_carry_over ?? false}
                        onChange={e => setTourRules({ ...tourRules, suspensions_carry_over: e.target.checked })}
                        className="w-4 h-4 text-csc-tinta rounded"
                      />
                      <span>Jogos de suspensão não cumpridos transitam para a edição seguinte</span>
                    </label>
                  </div>
                </div>
              </details>

              <details className="mt-4 rounded-xl bg-white/5 overflow-hidden group">
                <summary className="px-4 py-3 text-sm font-bold text-white/80 cursor-pointer flex justify-between items-center hover:bg-white/10 transition-colors">
                  <span>Inscrição na prova (opcional)</span>
                  <ChevronDown size={15} className="text-white/62 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="p-4 border-t border-white/10 space-y-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!tourRules.registration_fee}
                      onChange={e => setTourRules(prev => ({
                        ...prev,
                        registration_fee: e.target.checked
                          ? { total: 0, installments: [{ amount: 0, due_date: '', paid: false }] }
                          : undefined
                      }))}
                      className="w-4 h-4 text-csc-tinta rounded"
                    />
                    Esta prova tem valor de inscrição a pagar
                  </label>

                  {tourRules.registration_fee && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={ETIQUETA}>Valor Total (€)</label>
                          <input
                            key={editingTourId || 'new'}
                            type="number" min="0" step="0.01"
                            defaultValue={tourRules.registration_fee.total}
                            // Não controlado: o valor só é lido e gravado no estado quando se
                            // sai do campo (onBlur), não a cada tecla. Ligar o campo
                            // diretamente a um número controlado ("value={...Number(...)}")
                            // fazia-o "lutar" com o utilizador — apagar para escrever de novo
                            // ficava sempre preso a 0. A key muda por torneio para o campo
                            // reiniciar corretamente ao abrir para editar um torneio diferente.
                            onBlur={e => {
                              const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value))
                              e.target.value = String(val)
                              setTourRules(prev => {
                                const rf = prev.registration_fee!
                                // Só reparte se o total mudou mesmo — sem isto, tocar no campo
                                // sem alterar o valor (ex.: só para confirmar) apagava ajustes
                                // manuais já feitos em tranches individuais.
                                if (val === rf.total) return prev
                                const installments = redistributeInstallments(rf.installments, val, rf.installments.length)
                                return { ...prev, registration_fee: { ...rf, total: val, installments } }
                              })
                            }}
                            className={CAMPO}
                          />
                        </div>
                        <div>
                          <label className={ETIQUETA}>Nº de Tranches</label>
                          <input
                            key={editingTourId || 'new'}
                            type="number" min="1" max="6"
                            defaultValue={tourRules.registration_fee.installments.length}
                            onBlur={e => setTourRules(prev => {
                              const rf = prev.registration_fee!
                              const n = e.target.value === '' ? rf.installments.length : Math.max(1, Math.min(6, Number(e.target.value)))
                              e.target.value = String(n) // corrige visualmente se escreveu fora de 1–6
                              if (n === rf.installments.length) return prev
                              const installments = redistributeInstallments(rf.installments, rf.total, n)
                              return { ...prev, registration_fee: { ...rf, installments } }
                            })}
                            className={CAMPO}
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-white/62 -mt-1">
                        Mudar o Valor Total ou o Nº de Tranches reparte o valor em partes iguais pelas tranches ainda por pagar. Depois disso, cada tranche pode ser ajustada à mão abaixo.
                      </p>

                      <div className="space-y-2">
                        {tourRules.registration_fee.installments.map((inst, idx) => (
                          <div key={idx} className="grid grid-cols-3 gap-2 items-end p-2.5 bg-white/6 rounded-lg">
                            <div>
                              <label className={ETIQUETA}>Tranche {idx + 1} — Valor (€)</label>
                              <input
                                // O valor entra na key: como o campo não é controlado (ver nota
                                // no Valor Total), sem isto o input não mostrava o valor
                                // recalculado quando o Total ou o Nº de Tranches mudavam — só
                                // remonta (e por isso só atualiza o que se vê) quando o valor
                                // desta tranche muda por essa via ou por edição própria.
                                key={`${editingTourId || 'new'}-${idx}-${inst.amount}`}
                                type="number" min="0" step="0.01"
                                defaultValue={inst.amount}
                                disabled={inst.paid}
                                onBlur={e => {
                                  const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value))
                                  e.target.value = String(val)
                                  setTourRules(prev => {
                                    const rf = prev.registration_fee!
                                    const installments = rf.installments.map((it, i) => i === idx ? { ...it, amount: val } : it)
                                    return { ...prev, registration_fee: { ...rf, installments } }
                                  })
                                }}
                                className="w-full px-2.5 py-1.5 border border-white/12 rounded-lg text-xs text-white disabled:bg-white/10"
                              />
                            </div>
                            <div>
                              <label className={ETIQUETA}>Prazo</label>
                              <input
                                type="date"
                                value={inst.due_date}
                                disabled={inst.paid}
                                onChange={e => setTourRules(prev => {
                                  const rf = prev.registration_fee!
                                  const installments = rf.installments.map((it, i) => i === idx ? { ...it, due_date: e.target.value } : it)
                                  return { ...prev, registration_fee: { ...rf, installments } }
                                })}
                                className="w-full px-2.5 py-1.5 border border-white/12 rounded-lg text-xs text-white disabled:bg-white/10"
                              />
                            </div>
                            <div className="text-xs font-bold">
                              {inst.paid ? (
                                <span className="text-csc-verde-texto bg-csc-light/10 px-2 py-1 rounded-lg">✓ Paga</span>
                              ) : (
                                <span className="text-csc-gold bg-csc-gold/10 px-2 py-1 rounded-lg">Por pagar</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="text-[10px] text-white/62">
                        Ao guardar, cria-se automaticamente a categoria de despesa "Inscrição — {tourName.trim() || 'nome do torneio'}". O valor total já entra na previsão financeira antes de ser pago, e cada tranche pode ser paga depois na página Financeiro & Quotas.
                      </p>
                    </>
                  )}
                </div>
              </details>

              {editingTourId ? (
                <div className="mt-4 rounded-xl bg-white/5 overflow-hidden flex flex-col max-h-[350px]">
                  <div className="px-4 py-3 bg-white/10 border-b border-white/10 flex justify-between items-center">
                    <div>
                      <h4 className="text-sm font-bold text-white">Plantel Inscrito</h4>
                      <p className="text-[10px] text-white/70 uppercase font-bold tracking-wider mt-0.5">
                        {tourRules.unlimited_squad
                          ? `${tourPlayers.length} Inscritos (Ilimitado)`
                          : `${tourPlayers.length} / ${tourRules.max_squad_size} Inscritos`}
                      </p>
                    </div>
                  </div>
                  <div className="p-3 overflow-y-auto space-y-2 flex-1">
                    {(() => {
                      const currentExceptionsCount = tourPlayers.filter(pid => {
                        const pData = profiles.find(pr => pr.id === pid)
                        if (!pData) return false
                        const elig = verificarElegibilidadeIdadeTorneio(pData.birth_date, tourRules)
                        return elig.isTooYoung
                      }).length

                      // Só quem tem o papel de Jogador é elegível para inscrição em torneio —
                      // membros só Treinador ou só Direção não entram nesta lista.
                      return profiles.filter(p => extractRolesFromProfile(p).includes('player')).map(p => {
                        const elig = verificarElegibilidadeIdadeTorneio(p.birth_date, tourRules)
                        const { age, birthYear, isTooYoung, isExceptionButValid } = elig

                        // Disable if too young and exceptions not allowed, or too young and under the min exception age
                        let isInvalid = isTooYoung && !isExceptionButValid
                        const isSelected = tourPlayers.includes(p.id)

                        // If not selected, too young (but valid exception), and we already reached the max exceptions limit, block selection
                        if (!isSelected && isExceptionButValid && currentExceptionsCount >= (tourRules.exceptions_count || 0)) {
                          isInvalid = true
                        }
                        const playerPositions = p.position ? p.position.split(',').map((pos: string) => pos.trim()).filter(Boolean) : []

                        return (
                          <label key={p.id} className={`flex items-center justify-between p-2.5 rounded-xl ${isSelected ? ' bg-csc-light/15' : ' bg-white/5'} ${isInvalid ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-white/10'} transition-colors`}>
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-[rgba(11,45,11,.9)] border border-csc-gold/35 overflow-hidden shrink-0 flex items-center justify-center">
                                <span className="font-display text-sm font-black text-csc-gold">{p.jersey_number || '-'}</span>
                              </div>
                              <div>
                                <p className="text-xs font-black text-white">{p.shirt_name || p.name}</p>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  {age !== null && (
                                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isTooYoung ? (isExceptionButValid ? 'bg-csc-gold/15 text-csc-gold' : 'bg-csc-red/15 text-csc-vermelho-texto') : 'bg-csc-light/16 text-csc-verde-texto'}`}>
                                      {age} anos{birthYear && tourRules.max_birth_year ? ` (${birthYear})` : ''}
                                    </span>
                                  )}
                                  {playerPositions.map((pos: string, idx: number) => (
                                    <span key={idx} className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-csc-blue/20 text-csc-azul-texto">
                                      {pos}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                disabled={isInvalid}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    if (!tourRules.unlimited_squad && tourPlayers.length >= tourRules.max_squad_size) {
                                      toast.warning(`Limite de plantel (${tourRules.max_squad_size}) atingido!`)
                                      return
                                    }
                                    if (isExceptionButValid && currentExceptionsCount >= (tourRules.exceptions_count || 0)) {
                                      toast.warning(`Limite de exceções de idade (${tourRules.exceptions_count || 0}) atingido!`)
                                      return
                                    }
                                    setTourPlayers(prev => [...prev, p.id])
                                  } else {
                                    setTourPlayers(prev => prev.filter(id => id !== p.id))
                                  }
                                }}
                                className="w-4 h-4 text-csc-tinta border-white/15 rounded focus:ring-csc-dark"
                              />
                            </div>
                          </label>
                        )
                      })
                    })()}
                  </div>
                </div>
              ) : (
                <div className="mt-4 p-4 bg-csc-blue/10 rounded-xl text-center">
                  <p className="text-xs font-bold text-csc-azul-texto">Guarda o torneio primeiro para poderes inscrever o plantel da tua equipa.</p>
                </div>
              )}

              {/* Sair sem gravar é o "‹ Torneios"; aqui fica só gravar. */}
              <div className="pt-4">
                <Botao type="submit" largo disabled={uploadingTourImage}>
                  <Save size={16} />
                  {uploadingTourImage ? 'A guardar…' : editingTourId ? 'Guardar alterações' : 'Criar torneio'}
                </Botao>
              </div>
            </form>
      </EcraDetalhe>

      {gestorDeLiga && (
        <LeagueManager
          tournamentId={gestorDeLiga}
          onClose={fecharGestorDeLiga}
        />
      )}

      <UnsavedChangesModal {...guarda.props} />

      <ConfirmModal
        isOpen={confirmacao.isOpen}
        title={confirmacao.title}
        description={confirmacao.description}
        confirmText="Sim, eliminar torneio"
        cancelText="Cancelar"
        variant="danger"
        onConfirm={confirmacao.onConfirm}
        onCancel={() => setConfirmacao(prev => ({ ...prev, isOpen: false }))}
      />
    </>
  )
}

export default GestaoTorneios
