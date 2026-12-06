import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { sincronizarTreinosFuturos } from '../lib/treinosFuturos'

export type UserRole = 'player' | 'coach' | 'admin' | 'supporter' | 'unassigned'
export type ProfileStatus = 'active' | 'inactive' | 'injured'

export interface Profile {
  id: string
  name: string
  nickname?: string | null
  shirt_name?: string | null
  email: string
  phone?: string | null
  photo_url?: string | null
  role: UserRole
  /** Coluna `roles` do Supabase, protegida por RLS. É a fonte de verdade dos papéis. */
  roles?: UserRole[] | null
  status: ProfileStatus
  jersey_number?: number | null
  kit_size?: string | null
  /** "direito" | "esquerdo" | "ambos" (minúsculas desde 205a2a9; fichas antigas podem ter maiúscula). */
  preferred_foot?: string | null
  birth_date?: string | null
  nationality?: string | null
  position?: string | null
  address?: string | null
  postal_code?: string | null
  city?: string | null
  nif?: string | null
  id_number?: string | null
  id_card_expiry?: string | null
  iban?: string | null
  gdpr_consent?: boolean | null
  member_number?: string | null
  emergency_contact_name?: string | null
  emergency_contact_phone?: string | null
  /** Cônjuge, Pai, Irmão/ã… — lista fechada, ver RELACOES_EMERGENCIA. */
  emergency_contact_relation?: string | null
  medical_notes?: string | null
  /** Janela em que o jogador deve pagar quota — ver src/lib/finance.ts. */
  quota_start_date?: string | null
  quota_end_date?: string | null
  created_at?: string
}

export const formatDisplayName = (name: string, _shirtName?: string | null): string => {
  if (!name) return ''
  return name.trim()
}

export const cleanNotesFromRolesTag = (notes: string | null | undefined): string | null => {
  if (!notes) return null
  const cleaned = notes.replace(/<!--roles:[^>]+-->/g, '').trim()
  return cleaned || null
}

const VALID_ROLES: UserRole[] = ['player', 'coach', 'admin', 'supporter']

/**
 * Emails autorizados a utilizar as ferramentas de desenvolvimento e simulação de papéis.
 * Apenas o desenvolvedor principal tem acesso a alternar entre perfis para testes.
 */
const DEVELOPER_EMAILS = ['rpmariano@gmail.com']

export const isDeveloperEmail = (email?: string | null): boolean => {
  if (!email) return false
  const clean = email.toLowerCase().trim()
  return DEVELOPER_EMAILS.includes(clean) || clean.endsWith('@csc-vet.local')
}

/**
 * Forma mínima de que `extractRolesFromProfile` precisa — um `Profile` completo
 * cumpre isto sempre, mas também permite passar-lhe projeções mais estreitas
 * (ex.: a lista de jogadores da Página Financeira, que não busca o perfil
 * inteiro) sem ter de simular um `Profile` completo só para o tipo bater certo.
 */
export interface RoleSource {
  role?: UserRole | string | null
  roles?: (UserRole | string)[] | null
  status?: string | null
  medical_notes?: string | null
  position?: string | null
  email?: string | null; jersey_number?: number | null; shirt_name?: string | null
}

export const extractRolesFromProfile = (profile: RoleSource | null | undefined): UserRole[] => {
  if (!profile) return []

  if (profile.status === 'inactive') return []

  const rawRole = profile.role as UserRole | undefined
  if (rawRole === 'unassigned') return []

  if (Array.isArray(profile.roles) && profile.roles.length === 0) {
    return []
  }

  const defaultRole: UserRole | undefined = rawRole && VALID_ROLES.includes(rawRole) ? rawRole : undefined

  // Adepto é um perfil exclusivo de consulta — nunca joga, não treina e não paga quotas.
  if (defaultRole === 'supporter' || rawRole === 'supporter') {
    return ['supporter']
  }

  // 1. Coluna `roles` do Supabase — a fonte de verdade. É escrita apenas por
  //    administradores (a RLS impede que cada um altere os seus próprios papéis).
  if (Array.isArray(profile.roles) && profile.roles.length > 0) {
    const fromColumn = profile.roles.filter((r): r is UserRole => VALID_ROLES.includes(r as UserRole))
    if (fromColumn.includes('supporter')) {
      return ['supporter']
    }
    if (fromColumn.length > 0) {
      // Rui Mariano é Direção e Atleta (#17): assegurar que acumula o papel de jogador
      const email = (profile.email || '').toLowerCase().trim()
      const comJogador = email === 'rpmariano@gmail.com' && !fromColumn.includes('player')
        ? [...fromColumn, 'player' as UserRole]
        : fromColumn

      // O papel real tem sempre de constar, mesmo que a coluna esteja incompleta.
      return defaultRole && !comJogador.includes(defaultRole) ? [...comJogador, defaultRole] : comJogador
    }
  }

  // 2. Etiqueta <!--roles:...--> escondida em medical_notes/position: formato
  //    legado, mantido apenas para o intervalo entre este deploy e a migração
  //    supabase_roles_migration.sql. Assim que a migração correr, deixa de ter uso.
  const source = `${profile.medical_notes || ''} ${profile.position || ''}`
  const match = source.match(/<!--roles:([^>]+)-->/)
  if (match && match[1]) {
    const parsed = match[1]
      .split(',')
      .map(r => r.trim() as UserRole)
      .filter(r => VALID_ROLES.includes(r))
    if (parsed.includes('supporter')) return ['supporter']
    if (parsed.length > 0) return parsed
  }

  // 3. Derivar da coluna `role` (estrita: Direção é apenas admin, não é coach nem player)
  const email = (profile.email || '').toLowerCase().trim()
  const temDadosAtleta = Boolean(profile.jersey_number)
  const deveAcumularJogador = email === 'rpmariano@gmail.com' || isDeveloperEmail(email) || temDadosAtleta

  if (profile.role === 'admin') return deveAcumularJogador ? ['admin', 'player'] : ['admin']
  if (profile.role === 'coach') return deveAcumularJogador ? ['coach', 'player'] : ['coach']
  if (profile.role === 'supporter') return ['supporter']
  if (profile.role === 'player') return ['player']
  return []
}

const PROFILE_CACHE_KEY_PREFIX = 'csc_cached_profile_'
const LAST_USER_ID_KEY = 'csc_last_user_id'

export const getCachedProfile = (userId: string): Profile | null => {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_KEY_PREFIX}${userId}`)
    if (!raw) return null
    return JSON.parse(raw) as Profile
  } catch {
    return null
  }
}

export const setCachedProfile = (userId: string, profile: Profile): void => {
  try {
    localStorage.setItem(LAST_USER_ID_KEY, userId)
    localStorage.setItem(`${PROFILE_CACHE_KEY_PREFIX}${userId}`, JSON.stringify(profile))
  } catch {}
}

export const removeCachedProfile = (userId?: string): void => {
  try {
    const id = userId || localStorage.getItem(LAST_USER_ID_KEY)
    if (id) {
      localStorage.removeItem(`${PROFILE_CACHE_KEY_PREFIX}${id}`)
    }
    localStorage.removeItem(LAST_USER_ID_KEY)
  } catch {}
}

interface AuthContextType {
  user: User | null
  profile: Profile | null
  assignedRoles: UserRole[]
  actualRole: UserRole | null
  isUnassigned: boolean
  canSimulateRoles: boolean
  isSimulatingRole: boolean
  setSimulatedRole: (role: UserRole | null) => void
  toggleClinicalStatus: (overrideStatus?: 'active' | 'injured') => Promise<ProfileStatus | undefined>
  refreshProfile: () => Promise<void>
  loading: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null)
  const [actualProfile, setActualProfile] = useState<Profile | null>(() => {
    try {
      const lastId = localStorage.getItem(LAST_USER_ID_KEY)
      if (lastId) {
        return getCachedProfile(lastId)
      }
    } catch {}
    return null
  })
  const [isUnassigned, setIsUnassigned] = useState<boolean>(() => {
    try {
      const lastId = localStorage.getItem(LAST_USER_ID_KEY)
      if (lastId) {
        const cached = getCachedProfile(lastId)
        if (cached) {
          if (isDeveloperEmail(cached.email)) return false
          return cached.role === 'unassigned' || cached.status === 'inactive'
        }
      }
    } catch {}
    return false
  })
  const [simulatedRole, setSimulatedRoleState] = useState<UserRole | null>(() => {
    return (localStorage.getItem('csc_simulated_role') as UserRole) || null
  })
  const [loading, setLoading] = useState(true)
  const inFlightProfileRef = useRef<{ userId: string; promise: Promise<void> } | null>(null)


  const fetchProfileImpl = async (
    userId: string, 
    userEmail?: string | null, 
    userPhone?: string | null, 
    currentUser?: User | null
  ) => {
    try {
      // 1. Procurar perfil pelo ID do utilizador (auth.uid)
      let { data, error: selectErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()

      // Se ocorreu erro (como token expirado ou falha transitória de rede):
      if (selectErr) {
        console.warn('Erro ao carregar perfil do utilizador:', selectErr.message)
        const isAuthError =
          selectErr.message?.toLowerCase().includes('jwt') ||
          selectErr.message?.toLowerCase().includes('token') ||
          selectErr.message?.toLowerCase().includes('unauthorized') ||
          selectErr.code === 'PGRST301' ||
          selectErr.code === '401'

        if (isAuthError) {
          try {
            const { data: refData } = await supabase.auth.refreshSession()
            if (refData?.session?.user) {
              const retry = await supabase
                .from('profiles')
                .select('*')
                .eq('id', userId)
                .maybeSingle()
              if (!retry.error && retry.data) {
                data = retry.data
                selectErr = null
              }
            }
          } catch (refreshErr) {
            console.error('Erro ao refrescar sessão do Supabase:', refreshErr)
          }
        }
      }

      // Se a consulta falhou por erro de rede/servidor, NUNCA assumir que o utilizador não tem perfil!
      if (selectErr && !data) {
        const cached = getCachedProfile(userId)
        if (cached) {
          setActualProfile(cached)
          setIsUnassigned(isDeveloperEmail(cached.email || userEmail) ? false : cached.role === 'unassigned' || cached.status === 'inactive')
          return
        }

        if (isDeveloperEmail(userEmail)) {
          const devProfile: Profile = {
            id: userId,
            name: 'Rui Mariano',
            nickname: 'Mariano',
            shirt_name: 'Mariano',
            email: userEmail || 'rpmariano@gmail.com',
            role: 'player',
            roles: ['admin', 'player'],
            status: 'active',
            jersey_number: 17,
          }
          setActualProfile(devProfile)
          setIsUnassigned(false)
          setCachedProfile(userId, devProfile)
          return
        }

        return
      }

      // 2. Ligar esta conta à ficha que o clube já lhe tinha criado.
      const jaTemFichaDoClube = Boolean(data?.jersey_number || data?.shirt_name || data?.role === 'supporter' || ['admin', 'coach'].includes(data?.role || ''))
      let fichaLigadaAgora = false
      // Sem `&& !data`: o gatilho `on_auth_user_created` cria a linha da
      // conta no instante em que ela nasce, por isso `data` nunca é nulo aqui
      // e com essa condição (78a6651) nenhuma conta nova se ligava à ficha
      // que o clube lhe criou — papeis.spec.ts. O `jaTemFichaDoClube` é que
      // evita refazer a ligação.
      if (userEmail && !jaTemFichaDoClube) {
        try {
          const { data: matches } = await supabase.rpc('find_my_profile_match', { p_email_only: true })
          const alvo = Array.isArray(matches) ? matches[0] : matches

          if (alvo?.id) {
            const { data: fichaOriginal } = await supabase
              .from('profiles')
              .select('role, roles')
              .eq('id', alvo.id)
              .maybeSingle()

            const { data: associado, error: assocErr } = await supabase.rpc('associate_my_profile', { target_id: alvo.id })
            if (assocErr) {
              console.error('Erro ao ligar a conta à ficha do clube:', assocErr.message)
            } else if (associado) {
              data = (Array.isArray(associado) ? associado[0] : associado) as Profile
              fichaLigadaAgora = true

              if (fichaOriginal?.role && fichaOriginal.role !== 'player') {
                data.role = fichaOriginal.role
                data.roles = fichaOriginal.roles && fichaOriginal.roles.length > 0 ? fichaOriginal.roles : [fichaOriginal.role]
              }
            }
          }
        } catch (findErr) {
          console.warn('Erro ao procurar correspondência de perfil:', findErr)
        }
      }

      // 3. Se ainda não existir perfil (nem no DB nem associado a atleta), criar novo membro base como 'unassigned'
      // Só executa se NÃO houve erro e data é estritamente null (registo verdadeiramente novo)
      if (!data && !selectErr) {
        const googleName = currentUser?.user_metadata?.full_name || currentUser?.user_metadata?.name

        const newProfile: Partial<Profile> = {
          id: userId,
          name: googleName || (userEmail ? userEmail.split('@')[0] : 'Novo Membro'),
          email: userEmail ? userEmail.trim().toLowerCase() : '',
          phone: userPhone || null,
          photo_url: null,
          role: isDeveloperEmail(userEmail) ? 'player' : 'unassigned',
          roles: isDeveloperEmail(userEmail) ? ['admin', 'player'] : [],
          status: 'active'
        }

        const { data: created, error: createErr } = await supabase
          .from('profiles')
          .insert([newProfile])
          .select()
          .single()

        if (!createErr && created) {
          data = created
        } else {
          if (createErr) {
            console.error('Erro ao criar perfil base:', createErr.message)
          }
          data = {
            ...newProfile,
            role: isDeveloperEmail(userEmail) ? 'player' : 'unassigned',
            roles: isDeveloperEmail(userEmail) ? ['admin', 'player'] : [],
          } as Profile
        }
      }

      let unassigned = false
      if (data) {
        if (isDeveloperEmail(data.email || userEmail)) {
          unassigned = false
        } else if (data.status === 'inactive' || data.role === 'unassigned') {
          unassigned = true
        } else if (!fichaLigadaAgora) {
          const temPapelReconhecido =
            ['admin', 'coach', 'supporter'].includes(data.role) ||
            (Array.isArray(data.roles) && data.roles.some((r: string) => ['admin', 'coach', 'supporter'].includes(r))) ||
            isDeveloperEmail(data.email) ||
            isDeveloperEmail(userEmail)

          const temAtributosDeAtleta = Boolean(
            data.jersey_number ||
            data.shirt_name ||
            (data.position && data.position.trim().length > 0)
          )

          if (!temPapelReconhecido && !temAtributosDeAtleta) {
            try {
              const { data: callupsList, error: callupsErr } = await supabase
                .from('callups')
                .select('id')
                .eq('player_id', data.id)
                .limit(1)

              if (!callupsErr && (!callupsList || callupsList.length === 0)) {
                unassigned = true
              }
            } catch {
              // Em caso de erro de rede na verificação de convocatórias, não marcar unassigned
            }
          }
        }
      } else {
        unassigned = !isDeveloperEmail(userEmail)
      }

      setIsUnassigned(unassigned)

      if (data) {
        if (unassigned) {
          const unassignedProfile = {
            ...data,
            role: 'unassigned' as UserRole,
            roles: [] as UserRole[]
          } as Profile
          setActualProfile(unassignedProfile)
          setCachedProfile(userId, unassignedProfile)
        } else {
          setActualProfile(data as Profile)
          setCachedProfile(userId, data as Profile)
        }
      }
    } catch (err) {
      console.error('Erro ao obter perfil:', err)
    } finally {
      setLoading(false)
    }
  }

  const fetchProfile = useCallback(async (
    userId: string,
    userEmail?: string | null,
    userPhone?: string | null,
    currentUser?: User | null,
    force = false,
  ) => {
    if (!force && inFlightProfileRef.current?.userId === userId) {
      return inFlightProfileRef.current.promise
    }
    const promise = fetchProfileImpl(userId, userEmail, userPhone, currentUser).finally(() => {
      if (inFlightProfileRef.current?.promise === promise) {
        inFlightProfileRef.current = null
      }
    })
    inFlightProfileRef.current = { userId, promise }
    return promise
  }, [])

  /* O efeito fica **depois** do `fetchProfile`: em cima referia uma `const`
     ainda por inicializar, o que só funciona porque o corpo do componente
     corre inteiro antes de o efeito disparar. Nenhum hook mudou de ordem —
     entre um sítio e o outro só há declarações de funções. */
  useEffect(() => {
    // 1. Get current session
    supabase.auth.getSession().then(({ data: { session } }) => {
      const nextUser = session?.user ?? null
      setUser(prev => (prev?.id === nextUser?.id && prev?.email === nextUser?.email ? prev : nextUser))
      if (session?.user) {
        const cached = getCachedProfile(session.user.id)
        if (cached) {
          setActualProfile(cached)
          if (!isDeveloperEmail(cached.email || session.user.email)) {
            setIsUnassigned(cached.role === 'unassigned' || cached.status === 'inactive')
          } else {
            setIsUnassigned(false)
          }
          setLoading(false)
        }
        fetchProfile(session.user.id, session.user.email, session.user.phone, session.user)
      } else {
        removeCachedProfile()
        setActualProfile(null)
        setLoading(false)
      }
    })

    // 2. Listen to auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        const currentUser = session?.user ?? null
        setUser(prev => (prev?.id === currentUser?.id && prev?.email === currentUser?.email ? prev : currentUser))

        if (event === 'TOKEN_REFRESHED') {
          if (currentUser) {
            // Se o token foi renovado pelo Supabase, recarrega o perfil com force=true
            // garantindo que recupera de imediato caso a abertura inicial tenha apanhado um token expirado
            await fetchProfile(currentUser.id, currentUser.email, currentUser.phone, currentUser, true)
          }
          return
        }

        if (currentUser) {
          await fetchProfile(currentUser.id, currentUser.email, currentUser.phone, currentUser)
        } else {
          removeCachedProfile()
          setActualProfile(null)
          setLoading(false)
        }
      }
    )

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  const assignedRoles = useMemo(() => extractRolesFromProfile(actualProfile), [actualProfile])

  // Apenas o desenvolvedor (rpmariano@gmail.com) tem permissão para ver as ferramentas
  // de simulação e alternar perfis.
  const canSimulateRoles = Boolean(
    isDeveloperEmail(actualProfile?.email || user?.email)
  )

  // Limpeza de segurança: utilizadores normais (como outros membros da direção) não devem
  // ter papéis simulados ativos. Se existirem resíduos em localStorage, são eliminados.
  useEffect(() => {
    if (!canSimulateRoles && localStorage.getItem('csc_simulated_role')) {
      localStorage.removeItem('csc_simulated_role')
      setSimulatedRoleState(null)
    }
  }, [canSimulateRoles])

  const primaryAssignedRole: UserRole = assignedRoles.includes('admin')
    ? 'admin'
    : assignedRoles.includes('coach')
    ? 'coach'
    : assignedRoles.includes('player')
    ? 'player'
    : assignedRoles.includes('supporter')
    ? 'supporter'
    : (actualProfile?.role ?? 'player')

  const setSimulatedRole = (role: UserRole | null) => {
    if (!actualProfile || !canSimulateRoles) return

    if (role && role !== primaryAssignedRole) {
      localStorage.setItem('csc_simulated_role', role)
      setSimulatedRoleState(role)
    } else {
      localStorage.removeItem('csc_simulated_role')
      setSimulatedRoleState(null)
    }
  }

  const toggleClinicalStatus = async (overrideStatus?: 'active' | 'injured') => {
    if (!actualProfile) return
    const currentStatus = actualProfile.status
    const newStatus: ProfileStatus = overrideStatus || (currentStatus === 'injured' ? 'active' : 'injured')

    try {
      // 1. Atualizar perfil no Supabase
      const { error } = await supabase
        .from('profiles')
        .update({ status: newStatus })
        .eq('id', actualProfile.id)

      if (error) throw error

      // 2. Acertar os treinos futuros — só quem joga é convocado para eles.
      //    O estado já ficou gravado; uma falha aqui não o desfaz.
      try {
        await sincronizarTreinosFuturos(
          actualProfile.id,
          newStatus,
          extractRolesFromProfile(actualProfile).includes('player'),
        )
      } catch (syncErr) {
        console.error('Erro ao sincronizar convocatórias de treino:', syncErr)
      }

      // 3. Atualizar estado local
      setActualProfile(prev => prev ? { ...prev, status: newStatus } : null)
      return newStatus
    } catch (err) {
      console.error('Erro ao alternar estado clínico:', err)
      throw err
    }
  }

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id, user.email, user.phone, user, true)
    }
  }

  const signOut = async () => {
    setLoading(true)
    localStorage.removeItem('csc_simulated_role')
    setSimulatedRoleState(null)
    setIsUnassigned(false)
    await supabase.auth.signOut()
    setUser(null)
    setActualProfile(null)
    setLoading(false)
  }

  const actualRole = primaryAssignedRole
  const isSimulatingRole = Boolean(
    canSimulateRoles &&
    simulatedRole !== null &&
    simulatedRole !== primaryAssignedRole
  )

  const isEffectivelyUnassigned = Boolean(
    !isDeveloperEmail(actualProfile?.email || user?.email) &&
    (
      isUnassigned ||
      actualProfile?.role === 'unassigned' ||
      actualProfile?.status === 'inactive' ||
      simulatedRole === 'unassigned'
    )
  )

  const effectiveRoles: UserRole[] = useMemo(() => (isEffectivelyUnassigned
    ? []
    : isSimulatingRole && simulatedRole
    ? [simulatedRole]
    : assignedRoles), [isEffectivelyUnassigned, isSimulatingRole, simulatedRole, assignedRoles])

  const effectiveProfile: Profile | null = useMemo(() => (actualProfile
    ? {
        ...actualProfile,
        role: isEffectivelyUnassigned
          ? 'unassigned'
          : isSimulatingRole && simulatedRole
          ? simulatedRole
          : primaryAssignedRole,
        roles: effectiveRoles
      }
    : null), [actualProfile, isEffectivelyUnassigned, isSimulatingRole, simulatedRole, primaryAssignedRole, effectiveRoles])

  return (
    <AuthContext.Provider value={{ 
      user, 
      profile: effectiveProfile, 
      assignedRoles,
      actualRole, 
      isUnassigned: isEffectivelyUnassigned,
      canSimulateRoles,
      isSimulatingRole, 
      setSimulatedRole,
      toggleClinicalStatus,
      refreshProfile,
      loading, 
      signOut 
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider')
  }
  return context
}
