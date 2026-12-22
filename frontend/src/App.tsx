import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { cargarMarca, useMarca } from './lib/marca'
import { initSyncEngine } from './lib/syncEngine'
import { AuthProvider, useAuth } from './context/AuthContext'
import Login from './components/Login'
import MapaMesas from './screens/MapaMesas'
import ResumenMesa from './screens/ResumenMesa'
import TomaPedido from './screens/TomaPedido'
import Caja from './screens/Caja'
import ControlCaja from './screens/ControlCaja'
import Inventario from './screens/Inventario'
import Personal from './screens/Personal'
import PanelDueno from './screens/PanelDueno'
import Ajustes from './screens/Ajustes'

const SECCIONES = {
  panel: { icono: '📊', texto: 'Panel' },
  mapa: { icono: '🍽️', texto: 'Mesas' },
  'control-caja': { icono: '💰', texto: 'Caja' },
  inventario: { icono: '📦', texto: 'Inventario' },
  caja: { icono: '🖨️', texto: 'Impresión' },
  personal: { icono: '👥', texto: 'Personal' },
  ajustes: { icono: '🎨', texto: 'Tu negocio' },
} as const
type Seccion = keyof typeof SECCIONES
type Vista = Seccion | 'tomar-pedido' | 'resumen'

// Qué ve cada rol. La primera sección que aparece aquí es la de inicio, salvo el cajero.
const SECCIONES_POR_ROL: Record<string, Seccion[]> = {
  mesero: ['mapa'],
  cajero: ['mapa', 'control-caja', 'inventario', 'caja'],
  admin: ['panel', 'mapa', 'control-caja', 'inventario', 'caja', 'personal', 'ajustes'],
}

const CLAVE_IMPRIME = 'este_equipo_imprime'

function MainContent() {
  const { user, role, loading } = useAuth()
  const marca = useMarca()
  const [vistaElegida, setVista] = useState<Vista | null>(null)
  const [mesa, setMesa] = useState<{ id: number; numero?: string | number }>({ id: 1 })
  const [masAbierto, setMasAbierto] = useState(false)
  // Equipo de caja: sigue imprimiendo comandas aunque se cambie de pantalla
  const [imprimeSiempre, setImprimeSiempre] = useState(() => localStorage.getItem(CLAVE_IMPRIME) === '1')

  useEffect(() => {
    void cargarMarca()
    return initSyncEngine()
  }, [])

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-slate-900 text-slate-100">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-slate-700 border-t-blue-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-lg font-medium">Cargando...</p>
        </div>
      </div>
    )
  }

  if (!user) return <Login />

  const secciones = SECCIONES_POR_ROL[role ?? ''] ?? SECCIONES_POR_ROL.mesero
  const puedeImprimir = secciones.includes('caja')
  const vista: Vista = vistaElegida ?? (role === 'cajero' ? 'caja' : secciones[0])
  const seccionActual: Seccion = vista === 'tomar-pedido' || vista === 'resumen' ? 'mapa' : vista
  // Al tomar un pedido en el celular se quita todo lo demás de la pantalla
  const enfocado = vista === 'tomar-pedido'

  const enBarra = secciones.length > 5 ? secciones.slice(0, 4) : secciones
  const enMas = secciones.slice(enBarra.length)

  const ir = (s: Vista) => {
    setVista(s)
    setMasAbierto(false)
    window.scrollTo(0, 0)
  }

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans flex flex-col">
      <header className={`${enfocado ? 'hidden lg:flex' : 'flex'} items-center justify-between gap-3 bg-slate-800 border-b border-slate-700 px-3 sm:px-4 h-16 lg:sticky lg:top-0 z-30`}>
        <div className="flex items-center gap-2 min-w-0">
          {marca.logo && <img src={marca.logo} alt="" className="h-10 max-w-[90px] object-contain" />}
          <div className="min-w-0 text-left leading-tight">
            <strong className="block text-white truncate">{marca.nombre}</strong>
            <span className="block text-xs text-slate-300 truncate max-w-[45vw] lg:max-w-[180px]">
              {(user.user_metadata?.nombre as string) || user.email} · {role || 'mesero'}
            </span>
          </div>
        </div>

        {secciones.length > 1 && (
          <nav aria-label="Secciones" className="hidden lg:flex items-center gap-1">
            {secciones.map((s) => (
              <button
                key={s}
                type="button"
                aria-current={seccionActual === s ? 'page' : undefined}
                onClick={() => ir(s)}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-bold ${seccionActual === s ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
              >
                <span aria-hidden="true">{SECCIONES[s].icono}</span> {SECCIONES[s].texto}
              </button>
            ))}
          </nav>
        )}

        <button type="button" onClick={() => void supabase.auth.signOut()} className="min-h-[44px] px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-sm">
          Salir
        </button>
      </header>

      <main className={`flex-1 ${enfocado || secciones.length === 1 ? 'pb-6' : 'pb-24 lg:pb-8'}`}>
        {vista === 'mapa' && (
          <MapaMesas
            onSelectMesa={(id, estado, numero) => {
              setMesa({ id, numero })
              ir(estado === 'libre' ? 'tomar-pedido' : 'resumen')
            }}
          />
        )}
        {vista === 'resumen' && (
          <ResumenMesa
            mesaId={mesa.id}
            mesaNumero={mesa.numero}
            onVolver={() => ir('mapa')}
            onCobroExitoso={() => ir('mapa')}
            onAgregarProductos={(id) => {
              if (id !== undefined && id !== mesa.id) setMesa({ id })
              ir('tomar-pedido')
            }}
          />
        )}
        {vista === 'tomar-pedido' && <TomaPedido mesaIdInicial={mesa.id} mesaNumero={mesa.numero} onVolver={() => ir('mapa')} />}
        {vista === 'control-caja' && <ControlCaja />}
        {vista === 'inventario' && <Inventario />}
        {vista === 'personal' && <Personal />}
        {vista === 'panel' && <PanelDueno />}
        {vista === 'ajustes' && <Ajustes />}

        {puedeImprimir && (vista === 'caja' || imprimeSiempre) && (
          <div hidden={vista !== 'caja'}>
            <label className="max-w-5xl mx-auto mt-4 px-4 flex items-center gap-3 text-left text-sm text-slate-200">
              <input
                type="checkbox"
                checked={imprimeSiempre}
                onChange={(e) => {
                  setImprimeSiempre(e.target.checked)
                  localStorage.setItem(CLAVE_IMPRIME, e.target.checked ? '1' : '0')
                }}
                className="w-6 h-6 shrink-0"
              />
              <span>
                <strong>Este es el equipo de la impresora.</strong> Sigue imprimiendo comandas aunque pases a otra pantalla. Actívalo solo en el computador de caja.
              </span>
            </label>
            <Caja />
          </div>
        )}
      </main>

      {secciones.length > 1 && !enfocado && (
        <nav aria-label="Secciones" className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-800 border-t border-slate-700 pb-[env(safe-area-inset-bottom)]">
          {masAbierto && (
            <div className="p-3 grid grid-cols-3 gap-2 border-b border-slate-700">
              {enMas.map((s) => (
                <button key={s} type="button" onClick={() => ir(s)} className={`min-h-[64px] rounded-xl text-sm font-bold ${seccionActual === s ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-100'}`}>
                  <span aria-hidden="true" className="block text-xl">{SECCIONES[s].icono}</span>
                  {SECCIONES[s].texto}
                </button>
              ))}
            </div>
          )}
          <div className="flex">
            {enBarra.map((s) => (
              <button
                key={s}
                type="button"
                aria-current={seccionActual === s ? 'page' : undefined}
                onClick={() => ir(s)}
                className={`flex-1 min-h-[60px] text-xs font-bold ${seccionActual === s ? 'text-white bg-blue-600' : 'text-slate-300'}`}
              >
                <span aria-hidden="true" className="block text-xl leading-6">{SECCIONES[s].icono}</span>
                {SECCIONES[s].texto}
              </button>
            ))}
            {enMas.length > 0 && (
              <button
                type="button"
                aria-expanded={masAbierto}
                onClick={() => setMasAbierto(!masAbierto)}
                className={`flex-1 min-h-[60px] text-xs font-bold ${enMas.includes(seccionActual) ? 'text-white bg-blue-600' : 'text-slate-300'}`}
              >
                <span aria-hidden="true" className="block text-xl leading-6">☰</span>
                Más
              </button>
            )}
          </div>
        </nav>
      )}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <MainContent />
    </AuthProvider>
  )
}
