import React, { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '../../lib/errors'
import { formatCantidad, formatCOP } from '../../lib/formato'
import { supabase } from '../../lib/supabase'
import type { Insumo } from '../../types/database'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

interface Proveedor { id: number; nombre: string }
interface Compra {
  id: number
  total: number
  metodo_pago: string | null
  nota: string | null
  fecha: string
  proveedores: { nombre: string } | null
  compra_items: Array<{ cantidad: number; costo_total: number; insumos: { nombre: string; unidad: string } | null }>
}
interface Fila { clave: number; insumo_id: string; cantidad: string; costo_total: string }

const METODOS: Array<[string, string]> = [
  ['efectivo', 'Efectivo de la caja'],
  ['nequi', 'Nequi'],
  ['datafono', 'Datáfono'],
  ['', 'No salió de la caja'],
]
let siguiente = 0
const filaVacia = (): Fila => ({ clave: ++siguiente, insumo_id: '', cantidad: '', costo_total: '' })
const campo = 'w-full px-3 min-h-[44px] rounded-xl bg-slate-900 border border-slate-700 text-white text-base'

/** Una compra suma al inventario, actualiza el costo y, si salió de la caja, registra el egreso. */
export const Compras: React.FC<{ insumos: Insumo[]; onCambio: () => void }> = ({ insumos, onCambio }) => {
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [compras, setCompras] = useState<Compra[]>([])
  const [proveedor, setProveedor] = useState('')
  const [filas, setFilas] = useState<Fila[]>(() => [filaVacia()])
  const [metodo, setMetodo] = useState('efectivo')
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  const cargar = useCallback(async () => {
    const [prov, comp] = await Promise.all([
      db.from('proveedores').select('id, nombre').order('nombre'),
      db
        .from('compras')
        .select('id, total, metodo_pago, nota, fecha, proveedores(nombre), compra_items(cantidad, costo_total, insumos(nombre, unidad))')
        .order('id', { ascending: false })
        .limit(50),
    ])
    const err = prov.error ?? comp.error
    if (err) {
      setAviso({ ok: false, texto: mensajeDeError(err, 'No se pudieron cargar las compras') })
      return
    }
    setProveedores(prov.data)
    setCompras(comp.data)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar()
  }, [cargar])

  const cambiar = (clave: number, cambio: Partial<Fila>) =>
    setFilas((prev) => prev.map((f) => (f.clave === clave ? { ...f, ...cambio } : f)))

  const usadas = filas.filter((f) => f.insumo_id || f.cantidad || f.costo_total)
  const total = usadas.reduce((acc, f) => acc + (Number(f.costo_total) || 0), 0)
  const valida =
    usadas.length > 0 && total > 0 && usadas.every((f) => f.insumo_id && Number(f.cantidad) > 0 && f.costo_total !== '' && Number(f.costo_total) >= 0)

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    setAviso(null)
    try {
      let proveedorId: number | null = null
      const nombre = proveedor.trim()
      if (nombre) {
        const existente = proveedores.find((p) => p.nombre.toLowerCase() === nombre.toLowerCase())
        if (existente) {
          proveedorId = existente.id
        } else {
          const { data, error } = await db.from('proveedores').insert({ nombre }).select('id, nombre').single()
          if (error) throw error
          proveedorId = data.id
          setProveedores((prev) => [...prev, data])
        }
      }
      const { data, error } = await db.rpc('registrar_compra', {
        p_proveedor_id: proveedorId,
        p_items: usadas.map((f) => ({
          insumo_id: Number(f.insumo_id),
          cantidad: Number(f.cantidad),
          costo_total: Math.round(Number(f.costo_total)),
        })),
        p_metodo_pago: metodo || null,
        p_nota: nota.trim() || null,
      })
      if (error) throw error
      setAviso({ ok: true, texto: `Compra #${data.compra_id} por ${formatCOP(data.total)} registrada. El inventario ya está actualizado.` })
      setFilas([filaVacia()])
      setProveedor('')
      setNota('')
      onCambio()
      await cargar()
    } catch (err: unknown) {
      setAviso({ ok: false, texto: mensajeDeError(err, 'No se pudo registrar la compra') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form onSubmit={(e) => void guardar(e)} className="self-start p-4 sm:p-5 rounded-2xl bg-slate-800 border border-slate-700 flex flex-col gap-4">
        <h2 className="text-lg font-black text-white">Registrar compra</h2>
        <label className="text-sm font-bold text-slate-300">
          Proveedor (opcional)
          <input list="lista-proveedores" value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Escribe o elige" className={`${campo} mt-1 font-normal`} />
          <datalist id="lista-proveedores">{proveedores.map((p) => <option key={p.id} value={p.nombre} />)}</datalist>
        </label>

        <div className="flex flex-col gap-3">
          {filas.map((f) => {
            const insumo = insumos.find((i) => String(i.id) === f.insumo_id)
            return (
              <div key={f.clave} className="p-3 rounded-xl bg-slate-900/60 border border-slate-700 grid grid-cols-2 gap-2">
                <div className="col-span-2 flex gap-2">
                  <select aria-label="Insumo" value={f.insumo_id} onChange={(e) => cambiar(f.clave, { insumo_id: e.target.value })} className={campo}>
                    <option value="">Elige el insumo</option>
                    {insumos.filter((i) => i.activo).map((i) => <option key={i.id} value={i.id}>{i.nombre} ({i.unidad})</option>)}
                  </select>
                  {filas.length > 1 && (
                    <button type="button" aria-label="Quitar insumo" onClick={() => setFilas((prev) => prev.filter((x) => x.clave !== f.clave))} className="w-11 shrink-0 rounded-xl bg-slate-800 text-slate-300">✕</button>
                  )}
                </div>
                <label className="text-xs text-slate-300">
                  Cantidad{insumo ? ` (${insumo.unidad})` : ''}
                  <input type="number" inputMode="decimal" min="0" step="any" value={f.cantidad} onChange={(e) => cambiar(f.clave, { cantidad: e.target.value })} className={campo} />
                </label>
                <label className="text-xs text-slate-300">
                  Costó en total
                  <input type="number" inputMode="numeric" min="0" step="1" value={f.costo_total} onChange={(e) => cambiar(f.clave, { costo_total: e.target.value })} className={campo} />
                </label>
                {insumo && Number(f.cantidad) > 0 && Number(f.costo_total) > 0 && (
                  <p className="col-span-2 text-xs text-slate-400">
                    {formatCOP(Number(f.costo_total) / Number(f.cantidad))} por {insumo.unidad}. Costo actual: {formatCOP(insumo.costo_unitario)}
                  </p>
                )}
              </div>
            )
          })}
          <button type="button" onClick={() => setFilas((prev) => [...prev, filaVacia()])} className="min-h-[44px] rounded-xl border border-dashed border-slate-600 text-slate-200 text-sm font-bold">
            + Otro insumo
          </button>
        </div>

        <fieldset>
          <legend className="text-sm font-bold text-slate-300 mb-1">¿Cómo se pagó?</legend>
          <div className="grid grid-cols-2 gap-2">
            {METODOS.map(([valor, texto]) => (
              <button key={valor} type="button" aria-pressed={metodo === valor} onClick={() => setMetodo(valor)} className={`min-h-[44px] px-2 rounded-xl border text-sm font-bold ${metodo === valor ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'}`}>
                {texto}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-400 mt-2">
            {metodo ? 'Se registra como egreso del turno de caja abierto.' : 'Solo suma al inventario, sin egreso de caja.'}
          </p>
        </fieldset>

        <input aria-label="Nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (ej. número de factura)" className={campo} />
        {aviso && <p role="alert" className={`text-sm font-semibold ${aviso.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{aviso.texto}</p>}
        <button type="submit" disabled={!valida || guardando} className="min-h-[52px] rounded-xl bg-emerald-600 text-white font-bold disabled:bg-slate-700 disabled:text-slate-400">
          {guardando ? 'Guardando...' : `Registrar compra ${total > 0 ? formatCOP(total) : ''}`}
        </button>
      </form>

      <section>
        <h2 className="text-lg font-black text-white mb-3">Últimas compras</h2>
        {compras.length === 0 && <p className="text-sm text-slate-400">Aún no hay compras registradas.</p>}
        <ul className="flex flex-col gap-2">
          {compras.map((c) => (
            <li key={c.id} className="p-3 rounded-xl bg-slate-800 border border-slate-700 text-sm">
              <div className="flex justify-between gap-3">
                <strong className="text-white">{c.proveedores?.nombre ?? 'Sin proveedor'}</strong>
                <strong className="text-white tabular-nums">{formatCOP(c.total)}</strong>
              </div>
              <p className="text-slate-300">
                {c.compra_items.map((i) => `${formatCantidad(i.cantidad)} ${i.insumos?.unidad ?? ''} ${i.insumos?.nombre ?? ''}`).join(', ')}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                #{c.id} · {new Date(c.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                {METODOS.find(([v]) => v === (c.metodo_pago ?? ''))?.[1]}
                {c.nota ? ` · ${c.nota}` : ''}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export default Compras
