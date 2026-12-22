import React, { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { mensajeDeError } from '../../lib/errors'
import Dialogo from '../ui/Dialogo'
import { avisoError, avisoOk, botonMetodo, botonOpcion, iconoMetodo, marcaNota, botonPeligro, botonPrincipal, botonSecundario, campo } from '../../lib/estilos'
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

  const pie = (
    <>
      {error && <p role="alert" className={avisoError}>{error}</p>}
      {subtotal > 0 && (
        <p className="flex justify-between text-cuerpo">
          <span>Platos {formatCOP(subtotal)}</span>
          <span>Servicio {formatCOP(propina)}</span>
        </p>
      )}
      <button
        type="button"
        disabled={subtotal <= 0 || ocupado || (metodo === 'efectivo' && recibido !== '' && cambio < 0)}
        onClick={() => void cobrar()}
        className={botonPrincipal}
      >
        {ocupado ? 'Cobrando...' : subtotal <= 0 ? 'Elige los platos' : `Cobrar ${formatCOP(total)}${esLaUltima ? ' y liberar mesa' : ''}`}
      </button>
    </>
  )

  return (
    <Dialogo titulo={`Separar cuentas, mesa ${mesa}`} onCerrar={onCerrar} bloqueado={ocupado} pie={pie}>
      <p className="text-cuerpo">Falta por cobrar {formatCOP(falta)} en platos.</p>

      {subcuentas.length > 0 && (
        <ul className="shrink-0 divide-y divide-slate-300 rounded-xl border border-slate-300">
          {subcuentas.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 p-3 text-cuerpo">
              <span>
                ✓ {s.nombre}: <strong>{formatCOP(s.total)}</strong>, {s.pagos.map((p) => METODOS.find(([v]) => v === p.metodo)?.[1]).join(' y ')}
              </span>
              {(role === 'cajero' || role === 'admin') && (
                <button type="button" disabled={ocupado} onClick={() => void deshacer(s)} className={`${botonPeligro} shrink-0`}>
                  Deshacer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {aviso && <p role="status" className={avisoOk}>{aviso}</p>}

      <div className="flex items-center justify-between gap-3">
        <h3 className="text-cuerpo font-bold">¿Qué paga esta persona?</h3>
        <button type="button" onClick={() => setElegidos(Object.fromEntries(pendientes.map((i) => [i.id, i.quedan])))} className={botonSecundario}>
          Todo lo que falta
        </button>
      </div>

      <ul className="flex shrink-0 flex-col gap-2">
        {pendientes.map((i) => (
          <li key={i.id} className={`flex items-center gap-2 rounded-xl border-2 p-2 ${i.van > 0 ? 'border-blue-800 bg-blue-50' : 'border-slate-300'}`}>
            <button type="button" onClick={() => poner(i.id, i.van < i.quedan ? i.van + 1 : 0)} className="min-h-[48px] min-w-0 flex-1 text-left">
              <span className="block text-nombre font-bold break-words">{i.nombre}</span>
              <span className="block text-min">
                {formatCOP(i.precio)}, quedan {i.quedan}
              </span>
              {i.nota && <span className={marcaNota}>{i.nota}</span>}
            </button>
            <button type="button" aria-label={`Quitar ${i.nombre}`} disabled={i.van === 0} onClick={() => poner(i.id, i.van - 1)} className={`${botonSecundario} !w-12 !px-0 !text-titulo`}>
              –
            </button>
            <span className="w-7 text-center text-nombre font-extrabold">{i.van}</span>
            <button type="button" aria-label={`Sumar ${i.nombre}`} disabled={i.van === i.quedan} onClick={() => poner(i.id, i.van + 1)} className={`${botonSecundario} !w-12 !px-0 !text-titulo`}>
              +
            </button>
          </li>
        ))}
      </ul>

      {subtotal > 0 && (
        <>
          <label className="text-cuerpo font-bold">
            Nombre (opcional)
            <input value={nombre} maxLength={40} onChange={(e) => setNombre(e.target.value)} placeholder={`Persona ${subcuentas.length + 1}`} className={`${campo} mt-1 font-normal`} />
          </label>

          <fieldset>
            <legend className="mb-2 text-cuerpo font-bold">Servicio voluntario</legend>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" aria-pressed={servicio === null} onClick={() => setServicio(null)} className={`${botonOpcion(servicio === null)} !px-2`}>
                10%
              </button>
              <button type="button" aria-pressed={servicio === 0} onClick={() => setServicio(0)} className={`${botonOpcion(servicio === 0)} !px-2`}>
                Sin servicio
              </button>
              <input type="number" inputMode="numeric" min="0" step="1" aria-label="Otro valor de servicio" placeholder="Otro" value={servicio ? servicio : ''} onChange={(e) => setServicio(Math.max(0, Math.round(Number(e.target.value) || 0)))} className={campo} />
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-cuerpo font-bold">¿Cómo paga?</legend>
            <div className="grid grid-cols-3 gap-2">
              {METODOS.map(([valor, texto]) => (
                <button key={valor} type="button" aria-pressed={metodo === valor} onClick={() => setMetodo(valor)} className={`${botonMetodo(valor, metodo === valor)} flex-col !gap-0 !px-2 !py-1 !min-h-[64px]`}>
                  <span aria-hidden="true">{metodo === valor ? '✓' : iconoMetodo(valor)}</span>
                  {texto}
                </button>
              ))}
            </div>
            {metodo === 'efectivo' && (
              <div className="mt-2 flex items-center gap-3">
                <input type="number" inputMode="numeric" min="0" aria-label="Efectivo recibido" placeholder="Recibe (opcional)" value={recibido} onChange={(e) => setRecibido(e.target.value)} className={campo} />
                {recibido !== '' && (
                  <span className={`text-nombre font-bold whitespace-nowrap ${cambio < 0 ? 'text-red-800' : 'text-emerald-800'}`}>
                    {cambio < 0 ? `Faltan ${formatCOP(-cambio)}` : `Cambio ${formatCOP(cambio)}`}
                  </span>
                )}
              </div>
            )}
          </fieldset>
        </>
      )}
    </Dialogo>
  )
}

export default CuentasSeparadas
