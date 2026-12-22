import React, { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { mensajeDeError } from '../../lib/errors'
import { formatCOP } from '../../lib/formato'
import { supabase } from '../../lib/supabase'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export interface Subcuenta {
  id: number
  nombre: string
  propina: number
  total: number
  pagos: Array<{ metodo: string; monto: number }>
  subcuenta_items: Array<{ detalle_id: number; cantidad: number }>
}

interface ItemCuenta { id: number; nombre: string; nota?: string | null; cantidad: number; precio: number }

interface CuentasSeparadasProps {
  pedidoId: number
  mesa: string
  items: ItemCuenta[]
  subcuentas: Subcuenta[]
  /** Se cobró o deshizo una cuenta: hay que volver a leer la mesa */
  onCambio: () => Promise<void>
  onMesaCerrada: (total: number, metodo: string) => void
  onCerrar: () => void
}

const METODOS = [
  ['efectivo', 'Efectivo'],
  ['nequi', 'Nequi'],
  ['datafono', 'Datáfono'],
] as const

/** Cada persona paga lo suyo. La mesa se libera sola cuando se cobra el último producto. */
export const CuentasSeparadas: React.FC<CuentasSeparadasProps> = ({ pedidoId, mesa, items, subcuentas, onCambio, onMesaCerrada, onCerrar }) => {
  const { role } = useAuth()
  const [elegidos, setElegidos] = useState<Record<number, number>>({})
  const [nombre, setNombre] = useState('')
  const [servicio, setServicio] = useState<number | null>(null) // null = 10% sugerido
  const [metodo, setMetodo] = useState<string>('efectivo')
  const [recibido, setRecibido] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const pagadas = new Map<number, number>()
  subcuentas.forEach((s) => s.subcuenta_items.forEach((i) => pagadas.set(i.detalle_id, (pagadas.get(i.detalle_id) ?? 0) + i.cantidad)))
  const pendientes = items
    .map((i) => ({ ...i, quedan: i.cantidad - (pagadas.get(i.id) ?? 0) }))
    .filter((i) => i.quedan > 0)
    .map((i) => ({ ...i, van: Math.min(elegidos[i.id] ?? 0, i.quedan) }))

  const subtotal = pendientes.reduce((acc, i) => acc + i.van * i.precio, 0)
  const falta = pendientes.reduce((acc, i) => acc + i.quedan * i.precio, 0)
  const propina = Math.min(servicio ?? Math.round(subtotal * 0.1), subtotal)
  const total = subtotal + propina
  const esLaUltima = subtotal > 0 && pendientes.every((i) => i.van === i.quedan)
  const cambio = Number(recibido) - total
  const nombreFinal = nombre.trim() || `Persona ${subcuentas.length + 1}`

  const poner = (id: number, van: number) => setElegidos((prev) => ({ ...prev, [id]: van }))

  const cobrar = async () => {
    if (!navigator.onLine) {
      setError('Sin conexión: el cobro necesita internet.')
      return
    }
    setOcupado(true)
    setError(null)
    setAviso(null)
    try {
      const { data, error: err } = await db.rpc('cobrar_subcuenta', {
        p_pedido_id: pedidoId,
        p_nombre: nombreFinal,
        p_items: pendientes.filter((i) => i.van > 0).map((i) => ({ detalle_id: i.id, cantidad: i.van })),
        p_pagos: [{ metodo, monto: total }],
        p_propina: propina,
      })
      if (err) throw err
      if (data.mesa_cerrada) {
        onMesaCerrada(total, metodo)
        return
      }
      setAviso(`${nombreFinal} pagó ${formatCOP(total)}.${metodo === 'efectivo' && cambio > 0 ? ` Cambio: ${formatCOP(cambio)}.` : ''}`)
      setElegidos({})
      setNombre('')
      setServicio(null)
      setRecibido('')
      await onCambio()
    } catch (err: unknown) {
      setError(mensajeDeError(err, 'No se pudo cobrar esta cuenta'))
      await onCambio()
    } finally {
      setOcupado(false)
    }
  }

  const deshacer = async (s: Subcuenta) => {
    if (!confirm(`¿Deshacer el cobro de ${s.nombre} por ${formatCOP(s.total)}? Sus productos vuelven a quedar por cobrar.`)) return
    setOcupado(true)
    setError(null)
    setAviso(null)
    try {
      const { error: err } = await db.rpc('anular_subcuenta', { p_subcuenta_id: s.id })
      if (err) throw err
      await onCambio()
    } catch (err: unknown) {
      setError(mensajeDeError(err, 'No se pudo deshacer el cobro'))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Separar cuentas" className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[96vh] bg-slate-900 border border-slate-700 rounded-t-3xl sm:rounded-3xl flex flex-col text-left">
        <div className="p-4 flex items-center justify-between gap-3 border-b border-slate-700">
          <div>
            <h3 className="text-lg font-black text-white">Separar cuentas · Mesa {mesa}</h3>
            <p className="text-sm text-slate-300">Falta por cobrar {formatCOP(falta)} en productos</p>
          </div>
          <button type="button" onClick={onCerrar} disabled={ocupado} aria-label="Cerrar" className="w-11 h-11 rounded-full bg-slate-800 text-slate-300">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          {subcuentas.length > 0 && (
            <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-700">
              {subcuentas.map((s) => (
                <li key={s.id} className="px-3 py-2 flex items-center justify-between gap-2 text-sm text-slate-200">
                  <span>✅ {s.nombre} · {s.pagos.map((p) => METODOS.find(([v]) => v === p.metodo)?.[1]).join(' + ')}</span>
                  <span className="flex items-center gap-2">
                    <strong className="tabular-nums">{formatCOP(s.total)}</strong>
                    {(role === 'cajero' || role === 'admin') && (
                      <button type="button" disabled={ocupado} onClick={() => void deshacer(s)} className="px-3 min-h-[40px] rounded-lg bg-slate-800 text-rose-300 font-bold">Deshacer</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {aviso && <p role="status" className="p-3 rounded-xl bg-emerald-950 border border-emerald-600 text-emerald-200 text-sm font-bold">{aviso}</p>}

          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold text-slate-200">¿Qué paga esta persona?</p>
            <button type="button" onClick={() => setElegidos(Object.fromEntries(pendientes.map((i) => [i.id, i.quedan])))} className="px-3 min-h-[40px] rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200">
              Todo lo que falta
            </button>
          </div>

          <ul className="flex flex-col gap-2">
            {pendientes.map((i) => (
              <li key={i.id} className={`p-2 pl-3 rounded-2xl border flex items-center gap-2 ${i.van > 0 ? 'bg-blue-950/60 border-blue-500' : 'bg-slate-800 border-slate-700'}`}>
                <button type="button" onClick={() => poner(i.id, i.van < i.quedan ? i.van + 1 : 0)} className="flex-1 min-w-0 min-h-[44px] text-left">
                  <span className="block font-semibold text-white">{i.nombre}</span>
                  <span className="block text-xs text-slate-300">
                    {formatCOP(i.precio)} · quedan {i.quedan}{i.nota ? ` · ${i.nota}` : ''}
                  </span>
                </button>
                <button type="button" aria-label={`Quitar ${i.nombre}`} disabled={i.van === 0} onClick={() => poner(i.id, i.van - 1)} className="w-11 h-11 rounded-xl bg-slate-700 text-white font-bold disabled:opacity-30">–</button>
                <span className="w-6 text-center font-black text-white">{i.van}</span>
                <button type="button" aria-label={`Sumar ${i.nombre}`} disabled={i.van === i.quedan} onClick={() => poner(i.id, i.van + 1)} className="w-11 h-11 rounded-xl bg-blue-600 text-white font-bold disabled:opacity-30">+</button>
              </li>
            ))}
          </ul>

          {subtotal > 0 && (
            <>
              <label className="text-sm font-bold text-slate-200">
                Nombre (opcional)
                <input value={nombre} maxLength={40} onChange={(e) => setNombre(e.target.value)} placeholder={`Persona ${subcuentas.length + 1}`} className="mt-1 w-full min-h-[44px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-white text-base font-normal" />
              </label>

              <fieldset>
                <legend className="text-sm font-bold text-slate-200 mb-1">Servicio voluntario</legend>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" aria-pressed={servicio === null} onClick={() => setServicio(null)} className={`min-h-[48px] rounded-xl border text-sm font-bold ${servicio === null ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200'}`}>
                    10%
                  </button>
                  <button type="button" aria-pressed={servicio === 0} onClick={() => setServicio(0)} className={`min-h-[48px] rounded-xl border text-sm font-bold ${servicio === 0 ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200'}`}>
                    Sin servicio
                  </button>
                  <input type="number" inputMode="numeric" min="0" step="1" aria-label="Otro valor de servicio" placeholder="Otro valor" value={servicio ? servicio : ''} onChange={(e) => setServicio(Math.max(0, Math.round(Number(e.target.value) || 0)))} className="min-h-[48px] w-full px-3 rounded-xl bg-slate-800 border border-slate-700 text-white text-base" />
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-slate-200 mb-1">Paga con</legend>
                <div className="grid grid-cols-3 gap-2">
                  {METODOS.map(([valor, texto]) => (
                    <button key={valor} type="button" aria-pressed={metodo === valor} onClick={() => setMetodo(valor)} className={`min-h-[48px] rounded-xl border text-sm font-bold ${metodo === valor ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200'}`}>
                      {texto}
                    </button>
                  ))}
                </div>
                {metodo === 'efectivo' && (
                  <div className="mt-2 flex items-center gap-3">
                    <input type="number" inputMode="numeric" min="0" aria-label="Efectivo recibido" placeholder="Recibe (opcional)" value={recibido} onChange={(e) => setRecibido(e.target.value)} className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-white text-base" />
                    {recibido !== '' && (
                      <span className={`text-sm font-bold ${cambio < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                        {cambio < 0 ? `Faltan ${formatCOP(-cambio)}` : `Cambio ${formatCOP(cambio)}`}
                      </span>
                    )}
                  </div>
                )}
              </fieldset>
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-700 flex flex-col gap-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error && <p role="alert" className="text-sm font-bold text-rose-300">{error}</p>}
          {subtotal > 0 && (
            <p className="flex justify-between text-sm text-slate-300">
              <span>Productos {formatCOP(subtotal)}</span>
              <span>Servicio {formatCOP(propina)}</span>
            </p>
          )}
          <button
            type="button"
            disabled={subtotal <= 0 || ocupado || (metodo === 'efectivo' && recibido !== '' && cambio < 0)}
            onClick={() => void cobrar()}
            className="min-h-[56px] rounded-2xl bg-emerald-600 text-white text-base font-black disabled:bg-slate-700 disabled:text-slate-400"
          >
            {ocupado ? 'Procesando...' : subtotal <= 0 ? 'Elige los productos' : `Cobrar ${formatCOP(total)}${esLaUltima ? ' y liberar mesa' : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}

export default CuentasSeparadas
