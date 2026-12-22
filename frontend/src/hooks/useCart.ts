import { useReducer, useMemo, useCallback } from 'react'
import type { Producto } from '../types/database'

export interface CartItem {
  producto_id: number
  cantidad: number
  nota?: string | null
  es_para_llevar?: boolean
}

type CartAction =
  | { type: 'ADD_ITEM'; producto_id: number; es_para_llevar?: boolean }
  | { type: 'REMOVE_ITEM'; producto_id: number; es_para_llevar?: boolean }
  | { type: 'SET_NOTA'; producto_id: number; nota: string; es_para_llevar?: boolean }
  | { type: 'TOGGLE_PARA_LLEVAR'; producto_id: number; current_para_llevar: boolean }
  | { type: 'SPLIT_ONE_PARA_LLEVAR'; producto_id: number; current_para_llevar: boolean }
  | { type: 'SET_ALL_PARA_LLEVAR'; es_para_llevar: boolean }
  | { type: 'CLEAR_CART' }

function isSameLine(item: CartItem, producto_id: number, es_para_llevar?: boolean): boolean {
  return (
    item.producto_id === producto_id &&
    Boolean(item.es_para_llevar) === Boolean(es_para_llevar)
  )
}

function mergeLines(items: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>()
  for (const it of items) {
    if (it.cantidad <= 0) continue
    const paraLlevar = Boolean(it.es_para_llevar)
    const key = `${it.producto_id}:${paraLlevar ? '1' : '0'}`
    const existing = map.get(key)
    if (existing) {
      const mergedNota = [existing.nota?.trim(), it.nota?.trim()]
        .filter(Boolean)
        .join(' | ')
      map.set(key, {
        ...existing,
        cantidad: existing.cantidad + it.cantidad,
        nota: mergedNota || existing.nota || null,
        es_para_llevar: paraLlevar,
      })
    } else {
      map.set(key, {
        ...it,
        es_para_llevar: paraLlevar,
      })
    }
  }
  return Array.from(map.values())
}

function cartReducer(state: CartItem[], action: CartAction): CartItem[] {
  switch (action.type) {
    case 'ADD_ITEM': {
      const paraLlevar = Boolean(action.es_para_llevar)
      const existingIndex = state.findIndex((item) =>
        isSameLine(item, action.producto_id, paraLlevar)
      )
      if (existingIndex > -1) {
        return state.map((item, index) =>
          index === existingIndex ? { ...item, cantidad: item.cantidad + 1 } : item
        )
      }
      return [
        ...state,
        {
          producto_id: action.producto_id,
          cantidad: 1,
          es_para_llevar: paraLlevar,
        },
      ]
    }

    case 'REMOVE_ITEM': {
      const targetParaLlevar =
        action.es_para_llevar !== undefined
          ? Boolean(action.es_para_llevar)
          : Boolean(
              state.find((it) => it.producto_id === action.producto_id)?.es_para_llevar
            )
      return state
        .map((item) =>
          isSameLine(item, action.producto_id, targetParaLlevar)
            ? { ...item, cantidad: item.cantidad - 1 }
            : item
        )
        .filter((item) => item.cantidad > 0)
    }

    case 'SET_NOTA': {
      const targetParaLlevar = Boolean(action.es_para_llevar)
      return state.map((item) =>
        isSameLine(item, action.producto_id, targetParaLlevar)
          ? { ...item, nota: action.nota }
          : item
      )
    }

    case 'TOGGLE_PARA_LLEVAR': {
      const updated = state.map((item) =>
        isSameLine(item, action.producto_id, action.current_para_llevar)
          ? { ...item, es_para_llevar: !action.current_para_llevar }
          : item
      )
      return mergeLines(updated)
    }

    case 'SPLIT_ONE_PARA_LLEVAR': {
      const idx = state.findIndex((item) =>
        isSameLine(item, action.producto_id, action.current_para_llevar)
      )
      if (idx === -1 || state[idx].cantidad <= 1) return state
      const source = state[idx]
      const next: CartItem[] = state.map((item, i) =>
        i === idx ? { ...item, cantidad: item.cantidad - 1 } : item
      )
      next.push({
        producto_id: source.producto_id,
        cantidad: 1,
        nota: source.nota,
        es_para_llevar: !action.current_para_llevar,
      })
      return mergeLines(next)
    }

    case 'SET_ALL_PARA_LLEVAR': {
      const updated = state.map((item) => ({
        ...item,
        es_para_llevar: action.es_para_llevar,
      }))
      return mergeLines(updated)
    }

    case 'CLEAR_CART':
      return []

    default:
      return state
  }
}

export function getRecargoEnvaseProducto(prod?: Producto | null): number {
  if (!prod || !prod.envases || prod.envases.activo === false) return 0
  return Math.max(0, Number(prod.envases.precio_adicional) || 0)
}

export interface UseCartResult {
  items: CartItem[]
  addItem: (producto_id: number, es_para_llevar?: boolean) => void
  removeItem: (producto_id: number, es_para_llevar?: boolean) => void
  setNota: (producto_id: number, texto: string, es_para_llevar?: boolean) => void
  toggleParaLlevarItem: (producto_id: number, current_para_llevar: boolean) => void
  splitOneParaLlevar: (producto_id: number, current_para_llevar: boolean) => void
  setAllParaLlevar: (es_para_llevar: boolean) => void
  clearCart: () => void
  subtotalProductos: number
  totalEnvases: number
  total: number
}

export function useCart(productos?: Producto[]): UseCartResult {
  const [items, dispatch] = useReducer(cartReducer, [])

  const addItem = useCallback((producto_id: number, es_para_llevar = false) => {
    dispatch({ type: 'ADD_ITEM', producto_id, es_para_llevar })
  }, [])

  const removeItem = useCallback((producto_id: number, es_para_llevar?: boolean) => {
    dispatch({ type: 'REMOVE_ITEM', producto_id, es_para_llevar })
  }, [])

  const setNota = useCallback(
    (producto_id: number, texto: string, es_para_llevar = false) => {
      dispatch({ type: 'SET_NOTA', producto_id, nota: texto, es_para_llevar })
    },
    []
  )

  const toggleParaLlevarItem = useCallback(
    (producto_id: number, current_para_llevar: boolean) => {
      dispatch({ type: 'TOGGLE_PARA_LLEVAR', producto_id, current_para_llevar })
    },
    []
  )

  const splitOneParaLlevar = useCallback(
    (producto_id: number, current_para_llevar: boolean) => {
      dispatch({ type: 'SPLIT_ONE_PARA_LLEVAR', producto_id, current_para_llevar })
    },
    []
  )

  const setAllParaLlevar = useCallback((es_para_llevar: boolean) => {
    dispatch({ type: 'SET_ALL_PARA_LLEVAR', es_para_llevar })
  }, [])

  const clearCart = useCallback(() => {
    dispatch({ type: 'CLEAR_CART' })
  }, [])

  const { subtotalProductos, totalEnvases, total } = useMemo(() => {
    if (!productos || productos.length === 0) {
      return { subtotalProductos: 0, totalEnvases: 0, total: 0 }
    }
    const prodMap = new Map<number, Producto>()
    productos.forEach((p) => prodMap.set(p.id, p))

    let sub = 0
    let env = 0
    for (const item of items) {
      const prod = prodMap.get(item.producto_id)
      const unitPrice = prod?.precio || 0
      const recargo = item.es_para_llevar ? getRecargoEnvaseProducto(prod) : 0
      sub += unitPrice * item.cantidad
      env += recargo * item.cantidad
    }

    return {
      subtotalProductos: sub,
      totalEnvases: env,
      total: sub + env,
    }
  }, [items, productos])

  return {
    items,
    addItem,
    removeItem,
    setNota,
    toggleParaLlevarItem,
    splitOneParaLlevar,
    setAllParaLlevar,
    clearCart,
    subtotalProductos,
    totalEnvases,
    total,
  }
}
