import { useReducer, useMemo, useCallback, useEffect } from 'react'
import type { Producto } from '../types/database'

export interface CartItem {
  /** Identifica la línea: mismo plato, misma modalidad y mismas opciones */
  clave: string
  producto_id: number
  cantidad: number
  nota?: string | null
  es_para_llevar: boolean
  /** Ej. ["Término: 3/4"] */
  opciones: string[]
}

type CartAction =
  | { type: 'ADD_ITEM'; producto_id: number; es_para_llevar: boolean; opciones: string[] }
  | { type: 'CAMBIAR_CANTIDAD'; clave: string; delta: number }
  | { type: 'SET_NOTA'; clave: string; nota: string }
  | { type: 'TOGGLE_PARA_LLEVAR'; clave: string }
  | { type: 'SPLIT_ONE_PARA_LLEVAR'; clave: string }
  | { type: 'SET_ALL_PARA_LLEVAR'; es_para_llevar: boolean }
  | { type: 'CLEAR_CART' }

const crearLinea = (linea: Omit<CartItem, 'clave'>): CartItem => ({
  ...linea,
  clave: [linea.producto_id, linea.es_para_llevar ? 'llevar' : 'mesa', ...linea.opciones].join('|'),
})

function mergeLines(items: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>()
  for (const it of items) {
    if (it.cantidad <= 0) continue
    const existing = map.get(it.clave)
    if (existing) {
      const notas = new Set([existing.nota?.trim(), it.nota?.trim()].filter(Boolean))
      map.set(it.clave, {
        ...existing,
        cantidad: existing.cantidad + it.cantidad,
        nota: [...notas].join(' | ') || null,
      })
    } else {
      map.set(it.clave, it)
    }
  }
  return Array.from(map.values())
}

function cartReducer(state: CartItem[], action: CartAction): CartItem[] {
  switch (action.type) {
    case 'ADD_ITEM':
      return mergeLines([
        ...state,
        crearLinea({
          producto_id: action.producto_id,
          cantidad: 1,
          es_para_llevar: action.es_para_llevar,
          opciones: action.opciones,
        }),
      ])

    case 'CAMBIAR_CANTIDAD':
      return state
        .map((it) => (it.clave === action.clave ? { ...it, cantidad: it.cantidad + action.delta } : it))
        .filter((it) => it.cantidad > 0)

    case 'SET_NOTA':
      return state.map((it) => (it.clave === action.clave ? { ...it, nota: action.nota } : it))

    case 'TOGGLE_PARA_LLEVAR':
      return mergeLines(
        state.map((it) =>
          it.clave === action.clave ? crearLinea({ ...it, es_para_llevar: !it.es_para_llevar }) : it
        )
      )

    case 'SPLIT_ONE_PARA_LLEVAR': {
      const origen = state.find((it) => it.clave === action.clave)
      if (!origen || origen.cantidad <= 1) return state
      return mergeLines([
        ...state.map((it) => (it === origen ? { ...it, cantidad: it.cantidad - 1 } : it)),
        crearLinea({ ...origen, cantidad: 1, es_para_llevar: !origen.es_para_llevar }),
      ])
    }

    case 'SET_ALL_PARA_LLEVAR':
      return mergeLines(state.map((it) => crearLinea({ ...it, es_para_llevar: action.es_para_llevar })))

    case 'CLEAR_CART':
      return []

    default:
      return state
  }
}

/** El pedido sin enviar de cada mesa se guarda en el equipo para no perderlo al salir de la pantalla. */
const claveCarrito = (mesaId: number) => `carrito:${mesaId}`

function leerCarrito(mesaId?: number): CartItem[] {
  if (mesaId === undefined) return []
  try {
    const guardado = JSON.parse(sessionStorage.getItem(claveCarrito(mesaId)) ?? '[]')
    return Array.isArray(guardado) ? guardado : []
  } catch {
    return []
  }
}

export const hayPedidoSinEnviar = (mesaId: number): boolean => leerCarrito(mesaId).length > 0

export function getRecargoEnvaseProducto(prod?: Producto | null): number {
  if (!prod || !prod.envases || prod.envases.activo === false) return 0
  return Math.max(0, Number(prod.envases.precio_adicional) || 0)
}

export interface UseCartResult {
  items: CartItem[]
  addItem: (producto_id: number, es_para_llevar?: boolean, opciones?: string[]) => void
  cambiarCantidad: (clave: string, delta: number) => void
  setNota: (clave: string, texto: string) => void
  toggleParaLlevarItem: (clave: string) => void
  splitOneParaLlevar: (clave: string) => void
  setAllParaLlevar: (es_para_llevar: boolean) => void
  clearCart: () => void
  subtotalProductos: number
  totalEnvases: number
  total: number
}

export function useCart(productos?: Producto[], mesaId?: number): UseCartResult {
  const [items, dispatch] = useReducer(cartReducer, mesaId, leerCarrito)

  useEffect(() => {
    if (mesaId === undefined) return
    try {
      if (items.length > 0) sessionStorage.setItem(claveCarrito(mesaId), JSON.stringify(items))
      else sessionStorage.removeItem(claveCarrito(mesaId))
    } catch {
      // Sin espacio: el pedido queda solo en memoria
    }
  }, [items, mesaId])

  const addItem = useCallback((producto_id: number, es_para_llevar = false, opciones: string[] = []) => {
    dispatch({ type: 'ADD_ITEM', producto_id, es_para_llevar, opciones })
  }, [])
  const cambiarCantidad = useCallback((clave: string, delta: number) => {
    dispatch({ type: 'CAMBIAR_CANTIDAD', clave, delta })
  }, [])
  const setNota = useCallback((clave: string, nota: string) => {
    dispatch({ type: 'SET_NOTA', clave, nota })
  }, [])
  const toggleParaLlevarItem = useCallback((clave: string) => {
    dispatch({ type: 'TOGGLE_PARA_LLEVAR', clave })
  }, [])
  const splitOneParaLlevar = useCallback((clave: string) => {
    dispatch({ type: 'SPLIT_ONE_PARA_LLEVAR', clave })
  }, [])
  const setAllParaLlevar = useCallback((es_para_llevar: boolean) => {
    dispatch({ type: 'SET_ALL_PARA_LLEVAR', es_para_llevar })
  }, [])
  const clearCart = useCallback(() => {
    // Se borra ya: al enviar se sale de la pantalla antes de que corra el efecto que guarda
    if (mesaId !== undefined) sessionStorage.removeItem(claveCarrito(mesaId))
    dispatch({ type: 'CLEAR_CART' })
  }, [mesaId])

  const { subtotalProductos, totalEnvases } = useMemo(() => {
    const prodMap = new Map((productos ?? []).map((p) => [p.id, p]))
    let sub = 0
    let env = 0
    for (const item of items) {
      const prod = prodMap.get(item.producto_id)
      sub += (prod?.precio || 0) * item.cantidad
      env += (item.es_para_llevar ? getRecargoEnvaseProducto(prod) : 0) * item.cantidad
    }
    return { subtotalProductos: sub, totalEnvases: env }
  }, [items, productos])

  return {
    items,
    addItem,
    cambiarCantidad,
    setNota,
    toggleParaLlevarItem,
    splitOneParaLlevar,
    setAllParaLlevar,
    clearCart,
    subtotalProductos,
    totalEnvases,
    total: subtotalProductos + totalEnvases,
  }
}
