import { openDB } from 'idb'
import { useState, useEffect } from 'react'

export interface OrderItem {
  producto_id: number
  cantidad: number
  nota?: string | null
  es_para_llevar?: boolean
}

export interface PedidoPendiente {
  cliente_uuid: string
  mesa_id: number
  usuario_id: string
  items: OrderItem[]
  mesero_nombre?: string | null
  createdAt?: string
  /** Para mostrarlo en pantalla sin tener que consultar la carta */
  resumen?: { mesa: string; platos: string[] }
  /** Por qué no se envía solo. Si existe, espera a que una persona decida. */
  problema?: string
}

const DB_NAME = 'restaurante_offline_db'
const DB_VERSION = 1
const STORE_NAME = 'pedidos_pendientes'

let dbPromise: Promise<any> | null = null

function getDB(): Promise<any> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'cliente_uuid' })
        }
      },
    })
  }
  return dbPromise
}

type QueueListener = () => void
const listeners = new Set<QueueListener>()

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

/**
 * Guarda el objeto completo del pedido en el object store 'pedidos_pendientes' usando cliente_uuid como key.
 */
export async function addToQueue(pedido: PedidoPendiente): Promise<void> {
  const db = await getDB()
  await db.put(STORE_NAME, {
    ...pedido,
    createdAt: pedido.createdAt || new Date().toISOString(),
  })
  notifyListeners()
}

/**
 * Devuelve todos los pedidos pendientes almacenados en IndexedDB.
 */
export async function getQueue(): Promise<PedidoPendiente[]> {
  const db = await getDB()
  return db.getAll(STORE_NAME)
}

/**
 * Borra de IndexedDB un pedido ya sincronizado con Supabase.
 */
export async function removeFromQueue(cliente_uuid: string): Promise<void> {
  const db = await getDB()
  await db.delete(STORE_NAME, cliente_uuid)
  notifyListeners()
}

/**
 * Pedidos guardados en este equipo, separados en los que se enviarán solos
 * y los que necesitan que una persona decida. Se actualiza con cada cambio.
 */
export function usePedidosGuardados(): { enEspera: PedidoPendiente[]; conProblema: PedidoPendiente[] } {
  const [pedidos, setPedidos] = useState<PedidoPendiente[]>([])

  useEffect(() => {
    let montado = true
    const leer = () => {
      getQueue()
        .then((cola) => {
          if (montado) setPedidos(cola)
        })
        .catch((err) => console.error('Error al leer los pedidos guardados:', err))
    }
    leer()
    listeners.add(leer)
    return () => {
      montado = false
      listeners.delete(leer)
    }
  }, [])

  return {
    enEspera: pedidos.filter((p) => !p.problema),
    conProblema: pedidos.filter((p) => p.problema),
  }
}
