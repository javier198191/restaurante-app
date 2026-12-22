import React, { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '../../lib/errors'
import { formatCantidad, formatCOP } from '../../lib/formato'
import { supabase } from '../../lib/supabase'
import { avisoError, avisoOk, botonPrincipal, botonSecundario, campo, dinero, panel } from '../../lib/estilos'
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
      const { error } = await db.rpc('registrar_conteo_inventario', {
        p_items: filas.map((f) => ({ insumo_id: f.insumo.id, contado: f.contado })),
      })
      if (error) throw error
      setAviso({ ok: true, texto: 'Conteo guardado. El inventario quedó con lo que contaste.' })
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
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={`${panel} self-start p-4 flex flex-col gap-3`}>
        <h2 className="text-nombre font-extrabold">{revisando ? 'Revisa las diferencias' : 'Contar inventario'}</h2>
        {aviso && <p role="alert" className={aviso.ok ? avisoOk : avisoError}>{aviso.ok ? '✓ ' : '⚠ '}{aviso.texto}</p>}

        {!revisando ? (
          <>
            <p>Deja en blanco lo que no contaste. Mejor con la cocina cerrada.</p>
            <ul className="divide-y divide-slate-300">
              {activos.map((i) => (
                <li key={i.id}>
                  <label className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 break-words text-nombre font-bold">{i.nombre} <span className="text-min font-normal">({i.unidad})</span></span>
                    <input type="number" inputMode="decimal" min="0" step="any" value={contados[i.id] ?? ''} onChange={(e) => setContados((prev) => ({ ...prev, [i.id]: e.target.value }))} className={`${campo} !w-28 shrink-0 text-right`} />
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" disabled={filas.length === 0} onClick={() => { setAviso(null); setRevisando(true) }} className={botonPrincipal}>
              Comparar ({filas.length} contados)
            </button>
          </>
        ) : (
          <>
            <ul className="divide-y divide-slate-300 tabular-nums">
              {filas.map((f) => (
                <li key={f.insumo.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="break-words text-nombre font-bold">{f.insumo.nombre}</p>
                    <p className="text-min">Había {formatCantidad(f.insumo.stock_actual)} · Contaste {formatCantidad(f.contado)} {f.insumo.unidad}</p>
                  </div>
                  <span className={`rounded-lg px-2 py-1 font-extrabold ${f.dif < 0 ? 'bg-red-800 text-white' : f.dif > 0 ? 'bg-amber-200' : 'bg-emerald-100 text-emerald-900'}`}>
                    {f.dif < 0 ? `Faltan ${formatCantidad(-f.dif)}` : f.dif > 0 ? `Sobran ${formatCantidad(f.dif)}` : '✓ Cuadra'}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-nombre">
              {diferencia < 0 ? 'Falta en inventario: ' : 'Diferencia a favor: '}
              <strong className={diferencia < 0 ? 'text-red-800' : dinero}>{formatCOP(Math.abs(diferencia))}</strong> a costo
            </p>
            <button type="button" disabled={guardando} onClick={() => void guardar()} className={botonPrincipal}>{guardando ? 'Guardando...' : 'Guardar conteo'}</button>
            <button type="button" disabled={guardando} onClick={() => setRevisando(false)} className={botonSecundario}>Corregir</button>
          </>
        )}
      </section>

      <section>
        <h2 className="text-nombre font-extrabold mb-3">Conteos anteriores</h2>
        {conteos.length === 0 && <p>Aún no hay conteos.</p>}
        <div className="flex flex-col gap-2">
          {conteos.map((c) => {
            const difs = c.conteo_items.filter((i) => Number(i.contado) !== Number(i.esperado))
            const valor = difs.reduce((acc, i) => acc + (Number(i.contado) - Number(i.esperado)) * Number(i.costo_unitario), 0)
            return (
              <details key={c.id} className={`${panel} px-3`}>
                <summary className="cursor-pointer min-h-[48px] py-3">
                  {new Date(c.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}:{' '}
                  <strong className={difs.length > 0 && valor < 0 ? 'text-red-800' : dinero}>{difs.length === 0 ? 'todo cuadró' : `${valor < 0 ? 'faltaron' : 'sobraron'} ${formatCOP(Math.abs(valor))}`}</strong>
                </summary>
                {difs.map((i) => (
                  <p key={i.insumo_id} className="pb-2 text-min">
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
