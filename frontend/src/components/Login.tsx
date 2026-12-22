import React, { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useMarca } from '../lib/marca'
import { avisoError, botonPrincipal, campo, panel } from '../lib/estilos'

/** Supabase responde en inglés: se le dice a la persona qué pasó y qué hacer */
const errorEnEspanol = (mensaje: string) => {
  if (/invalid login credentials/i.test(mensaje)) return 'El correo o la contraseña no son correctos. Revísalos.'
  if (/banned/i.test(mensaje)) return 'Esta cuenta está bloqueada. Habla con el administrador.'
  if (/failed to fetch|networkerror|load failed/i.test(mensaje)) return 'No hay internet. Revisa la señal e intenta de nuevo.'
  return mensaje
}

export const Login: React.FC = () => {
  const marca = useMarca()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setErrorMessage(null)
    setLoading(true)

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        setErrorMessage(error.message)
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error inesperado al iniciar sesión'
      setErrorMessage(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900">
      <div className={`${panel} flex w-full max-w-md flex-col gap-4 p-5 sm:p-6`}>
        <div className="flex flex-col items-center gap-2">
          {marca.logo && <img src={marca.logo} alt="" className="h-20 max-w-full object-contain" />}
          <h1 className="text-center text-titulo font-extrabold break-words">{marca.nombre}</h1>
        </div>

        {errorMessage && (
          <p role="alert" className={avisoError}>
            ⚠ {errorEnEspanol(errorMessage)}
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label htmlFor="email" className="flex flex-col gap-1 text-cuerpo font-bold">
            Correo
            <input
              id="email"
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              className={`${campo} !min-h-[56px]`}
            />
          </label>

          <label htmlFor="password" className="flex flex-col gap-1 text-cuerpo font-bold">
            Contraseña
            <input
              id="password"
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              className={`${campo} !min-h-[56px]`}
            />
          </label>

          <button type="submit" disabled={loading} className={botonPrincipal}>
            {loading ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  )
}

export default Login
