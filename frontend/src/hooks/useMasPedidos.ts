import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { traerTodasLasFilas } from '../lib/paginacion'

const CLAVE = 'mas_pedidos'
const DIAS = 30
const CUANTOS = 6

interface Guardado {
  dia: string
  ids: number[]
}

function leer(): Guardado | null {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null')
    return g && Array.isArray(g.ids) ? g : null
  } catch {
    return null
  }
}

/**
 * Los platos más pedidos en las mesas en los últimos 30 días, del más al menos pedido.
 * Se calcula una vez al día por equipo para que los botones no cambien de lugar durante el turno.
 * Sin señal se usa la última lista guardada.
 */
export function useMasPedidos(): number[] {
  const [ids, setIds] = useState<number[]>(() => leer()?.ids ?? [])

  useEffect(() => {
    const hoy = new Date().toDateString()
    if (leer()?.dia === hoy) return
    let activo = true
    const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString()

    void traerTodasLasFilas<{ producto_id: number; cantidad: number }>((ini, fin) =>
      supabase
        .from('detalle_pedido')
        .select('id, producto_id, cantidad, pedidos!inner(fecha_apertura)')
        .gte('pedidos.fecha_apertura', desde)
        .order('id')
        .range(ini, fin)
    )
      .then((filas) => {
        const total = new Map<number, number>()
        filas.forEach((f) => total.set(f.producto_id, (total.get(f.producto_id) ?? 0) + Number(f.cantidad || 0)))
        const nuevos = [...total.entries()]
          .sort((a, b) => b[1] - a[1] || a[0] - b[0])
          .slice(0, CUANTOS)
          .map(([id]) => id)
        if (!nuevos.length) return
        localStorage.setItem(CLAVE, JSON.stringify({ dia: hoy, ids: nuevos }))
        if (activo) setIds(nuevos)
      })
      .catch((err: unknown) => console.warn('No se pudieron calcular los platos más pedidos:', err))

    return () => {
      activo = false
    }
  }, [])

  return ids
}
