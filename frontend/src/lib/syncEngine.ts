import { addToQueue, getQueue, removeFromQueue, type PedidoPendiente } from './offlineQueue'
import { callCrearPedido, esRechazo, isCajaCerradaError } from './orders'
import { supabase } from './supabase'

/** Después de este tiempo ya no se manda a cocina sin preguntar: pudo pedirse de palabra. */
const MINUTOS_ENVIO_AUTOMATICO = 30

let isSyncing = false

/**
 * Envía un pedido guardado. Si el servidor lo rechaza, queda marcado para que una
 * persona decida; si no hay señal, queda igual para el siguiente intento.
 * Es seguro repetirlo: el servidor reconoce el cliente_uuid y no lo duplica.
 */
export async function enviarPedidoGuardado(pedido: PedidoPendiente): Promise<'enviado' | 'rechazado' | 'sin-senal'> {
  const { data, error, status } = await callCrearPedido(pedido)
  if (!error) {
    if (data === undefined || data === null) return 'sin-senal'
    await removeFromQueue(pedido.cliente_uuid)
    return 'enviado'
  }
  if (!esRechazo(status)) return 'sin-senal'
  await addToQueue({ ...pedido, problema: isCajaCerradaError(error) ? 'La caja está cerrada.' : error.message })
  return 'rechazado'
}

/** Recorre los pedidos guardados sin señal e intenta enviarlos. */
export async function syncPendingOrders(): Promise<void> {
  if (isSyncing) return
  isSyncing = true

  try {
    const cola = (await getQueue()).filter((p) => !p.problema)
    if (cola.length === 0) return

    for (const pedido of cola) {
      try {
        const minutos = (Date.now() - new Date(pedido.createdAt ?? 0).getTime()) / 60000
        if (minutos > MINUTOS_ENVIO_AUTOMATICO) {
          await addToQueue({ ...pedido, problema: 'Pasó mucho tiempo sin internet.' })
          continue
        }
        const { data } = await supabase.auth.getSession()
        if (data.session) await enviarPedidoGuardado(pedido)
      } catch (err) {
        console.warn(`No se pudo enviar el pedido guardado ${pedido.cliente_uuid}. Se reintentará:`, err)
      }
    }
  } catch (err) {
    console.error('Error general en el motor de sincronización offline:', err)
  } finally {
    isSyncing = false
  }
}

/**
 * Intenta enviar al arrancar, al volver la señal y cada 30 segundos.
 * Devuelve un callback de limpieza para useEffect.
 */
export function initSyncEngine(): () => void {
  const sincronizar = () => void syncPendingOrders()
  sincronizar()
  window.addEventListener('online', sincronizar)
  const intervalId = window.setInterval(sincronizar, 30000)

  return () => {
    window.removeEventListener('online', sincronizar)
    window.clearInterval(intervalId)
  }
}
