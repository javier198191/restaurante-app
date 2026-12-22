import React, { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '../../lib/errors'
import { formatCantidad, formatCOP } from '../../lib/formato'
import { supabase } from '../../lib/supabase'
import type { Insumo } from '../../types/database'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

interface Conteo {
  id: number
  fecha: string
  conteo_items: Array<{
    insumo_id: number
    esperado: number
    contado: number
    costo_unitario: number
    insumos: { nombre: string; unidad: string } | null
  }>
}

/** Contar lo que hay de verdad, compararlo con el sistema y dejar el inventario al día. */
export const ConteoFisico: React.FC<{ insumos: Insumo[]; onCambio: () => void }> = ({ insumos, onCambio }) => {
  const [contados, setContados] = useState<Record<number, string>>({})
  const [revisando, setRevisando] = useState(false)
  const [conteos, setConteos] = useState<Conteo[]>([])
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  const cargar = useCallback(async () => {
    const { data, error } = await db
      .from('conteos_inventario')
      .select('id, fecha, conteo_items(insumo_id, esperado, contado, costo_unitario, insumos(nombre, unidad))')
      .order('id', { ascending: false })
      .limit(20)
    if (error) setAviso({ ok: false, texto: mensajeDeError(error, 'No se pudieron cargar los conteos') })
    else setConteos(data)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar()
  }, [cargar])

  const activos = insumos.filter((i) => i.activo)
  const filas = activos.flatMap((i) => {
    const texto = contados[i.id]
    if (texto === undefined || texto === '' || !(Number(texto) >= 0)) return []
    const dif = Math.round((Number(texto) - Number(i.stock_actual)) * 1000) / 1000
    return [{ insumo: i, contado: Number(texto), dif, valor: dif * Number(i.costo_unitario || 0) }]
  })
  const diferencia = filas.reduce((acc, f) => acc + f.valor, 0)

  const guardar = async () => {
    setGuardando(true)
    setAviso(null)
    try {
      const { data, error } = await db.rpc('registrar_conteo_inventario', {
        p_items: filas.map((f) => ({ insumo_id: f.insumo.id, contado: f.contado })),
      })
      if (error) throw error
      setAviso({ ok: true, texto: `Conteo #${data.conteo_id} guardado. El inventario quedó con las cantidades contadas.` })
      setContados({})
      setRevisando(false)
      onCambio()
      await cargar()
    } catch (err: unknown) {
      setAviso({ ok: false, texto: mensajeDeError(err, 'No se pudo guardar el conteo') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="self-start p-4 sm:p-5 rounded-2xl bg-slate-800 border border-slate-700 flex flex-col gap-3">
        <h2 className="text-lg font-black text-white">{revisando ? 'Revisa las diferencias' : 'Contar inventario'}</h2>
        {aviso && <p role="alert" className={`text-sm font-semibold ${aviso.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{aviso.texto}</p>}

        {!revisando ? (
          <>
            <p className="text-sm text-slate-300">
              Escribe lo que hay físicamente. Deja en blanco lo que no contaste. Mejor con la cocina cerrada, para que no cambie mientras cuentas.
            </p>
            <ul className="divide-y divide-slate-700">
              {activos.map((i) => (
                <li key={i.id}>
                  <label className="flex items-center justify-between gap-3 py-2 text-slate-100">
                    <span>{i.nombre} <span className="text-xs text-slate-400">({i.unidad})</span></span>
                    <input type="number" inputMode="decimal" min="0" step="any" value={contados[i.id] ?? ''} onChange={(e) => setContados((prev) => ({ ...prev, [i.id]: e.target.value }))} className="w-28 min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white text-right text-base" />
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" disabled={filas.length === 0} onClick={() => { setAviso(null); setRevisando(true) }} className="min-h-[52px] rounded-xl bg-blue-600 text-white font-bold disabled:bg-slate-700 disabled:text-slate-400">
              Comparar ({filas.length} contados)
            </button>
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-slate-200 tabular-nums">
                <thead className="text-xs text-slate-400">
                  <tr><th className="text-left py-2">Insumo</th><th className="text-right">Sistema</th><th className="text-right">Contado</th><th className="text-right">Diferencia</th></tr>
                </thead>
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.insumo.id} className="border-t border-slate-700">
                      <td className="py-2">{f.insumo.nombre}</td>
                      <td className="text-right">{formatCantidad(f.insumo.stock_actual)}</td>
                      <td className="text-right">{formatCantidad(f.contado)}</td>
                      <td className={`text-right font-bold ${f.dif < 0 ? 'text-rose-300' : f.dif > 0 ? 'text-emerald-300' : ''}`}>{f.dif > 0 ? '+' : ''}{formatCantidad(f.dif)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-slate-200">
              {diferencia < 0 ? 'Falta en inventario: ' : 'Diferencia a favor: '}
              <strong>{formatCOP(Math.abs(diferencia))}</strong> a costo.
            </p>
            <div className="flex gap-3">
              <button type="button" disabled={guardando} onClick={() => setRevisando(false)} className="flex-1 min-h-[48px] rounded-xl bg-slate-700 text-white font-bold">Corregir</button>
              <button type="button" disabled={guardando} onClick={() => void guardar()} className="flex-1 min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50">{guardando ? 'Guardando...' : 'Guardar conteo'}</button>
            </div>
          </>
        )}
      </section>

      <section>
        <h2 className="text-lg font-black text-white mb-3">Conteos anteriores</h2>
        {conteos.length === 0 && <p className="text-sm text-slate-400">Aún no hay conteos.</p>}
        <div className="flex flex-col gap-2">
          {conteos.map((c) => {
            const difs = c.conteo_items.filter((i) => Number(i.contado) !== Number(i.esperado))
            const valor = difs.reduce((acc, i) => acc + (Number(i.contado) - Number(i.esperado)) * Number(i.costo_unitario), 0)
            return (
              <details key={c.id} className="p-3 rounded-xl bg-slate-800 border border-slate-700 text-sm text-slate-200">
                <summary className="cursor-pointer min-h-[32px]">
                  {new Date(c.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}:{' '}
                  <strong>{difs.length === 0 ? 'todo cuadró' : `${valor < 0 ? 'faltaron' : 'sobraron'} ${formatCOP(Math.abs(valor))}`}</strong>
                </summary>
                {difs.map((i) => (
                  <p key={i.insumo_id} className="text-slate-300 mt-1">
                    {i.insumos?.nombre}: había {formatCantidad(i.esperado)}, se contaron {formatCantidad(i.contado)} {i.insumos?.unidad}
                  </p>
                ))}
              </details>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export default ConteoFisico
