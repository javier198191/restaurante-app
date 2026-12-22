/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export interface AuthContextType {
  session: Session | null
  user: User | null
  role: string | null
  loading: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(true)

  useEffect(() => {
    // Inicializar sesión actual
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        const currentUser = session?.user ?? null
        if (currentUser?.app_metadata?.activo === false) {
          void supabase.auth.signOut()
          setSession(null)
          setUser(null)
          setRole(null)
          setLoading(false)
          return
        }
        setSession(session)
        setUser(currentUser)
        setRole((currentUser?.app_metadata?.role as string) ?? null)
        setLoading(false)
      })
      .catch((error) => {
        console.error('Error al obtener la sesión:', error)
        setLoading(false)
      })

    // Escuchar eventos de autenticación
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null
      if (currentUser?.app_metadata?.activo === false) {
        void supabase.auth.signOut()
        setSession(null)
        setUser(null)
        setRole(null)
        setLoading(false)
        return
      }
      setSession(session)
      setUser(currentUser)
      setRole((currentUser?.app_metadata?.role as string) ?? null)
      setLoading(false)
    })

    // CRÍTICO: Retornar la función de limpieza para evitar listeners duplicados
    return () => {
      subscription.unsubscribe()
    }
  }, [])

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ session, user, role, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe ser utilizado dentro de un AuthProvider')
  }
  return context
}
