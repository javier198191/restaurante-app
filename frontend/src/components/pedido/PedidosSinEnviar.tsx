import React, { useState } from 'react'
import { removeFromQueue, usePedidosGuardados, type PedidoPendiente } from '../../lib/offlineQueue'
import { enviarPedidoGuardado } from '../../lib/syncEngine'
import { avisoAtencion, avisoError, botonPeligro, botonPeligroLleno, botonPrincipal, botonSecundario } from '../../lib/estilos'
import Dialogo from '../ui/Dialogo'

const hora = (fecha?: string) =>
  fecha
    ? new Date(fecha).toLocaleString('es-CO', { weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true })
    : ''

const nombreMesa = (p: PedidoPendiente) => p.resumen?.mesa ?? 'sin número'

/** Pedidos que no llegaron a cocina y que ya no se envían solos: alguien tiene que decidir. */
export const PedidosSinEnviar: React.FC = () => {
  const { conProblema } = usePedidosGuardados()
  const [enviando, setEnviando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [porDescartar, setPorDescartar] = useState<PedidoPendiente | null>(null)

  if (conProblema.length === 0) return null

  const enviar = async (pedido: PedidoPendiente) => {
    setEnviando(pedido.cliente_uuid)
    setError(null)
    try {
      const res = await enviarPedidoGuardado(pedido)
      if (res === 'sin-senal') setError('No hay internet. Vuelve a intentar cuando regrese la señal.')
      if (res === 'rechazado') setError(`El pedido de la mesa ${nombreMesa(pedido)} no se pudo enviar.`)
    } catch {
      setError('No hay internet. Vuelve a intentar cuando regrese la señal.')
    } finally {
      setEnviando(null)
    }
  }

  return (
    <section aria-label="Pedidos sin enviar" className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-3 pt-3 text-left sm:px-6">
      {error && <p role="alert" className={avisoError}>⚠ {error}</p>}
      {conProblema.map((p) => (
        <div key={p.cliente_uuid} role="alert" className={`${avisoAtencion} flex flex-col gap-3`}>
          <p className="text-nombre font-extrabold">⚠ El pedido de la mesa {nombreMesa(p)} no llegó a cocina</p>
          <p className="font-normal">
            {p.problema} Pedido tomado: {hora(p.createdAt)}
          </p>
          <ul className="font-bold">
            {(p.resumen?.platos ?? [`${p.items.length} productos`]).map((plato, i) => (
              <li key={i}>{plato}</li>
            ))}
          </ul>
          <div className="flex flex-col gap-4 sm:flex-row">
            <button type="button" onClick={() => void enviar(p)} disabled={enviando !== null} className={botonPrincipal}>
              {enviando === p.cliente_uuid ? 'Enviando...' : 'Enviar a cocina'}
            </button>
            <button type="button" onClick={() => setPorDescartar(p)} disabled={enviando !== null} className={botonPeligro}>
              Descartar
            </button>
          </div>
        </div>
      ))}

      {porDescartar && (
        <Dialogo
          titulo={`¿Descartar el pedido de la mesa ${nombreMesa(porDescartar)}?`}
          peligro
          onCerrar={() => setPorDescartar(null)}
          pie={
            <>
              <button
                type="button"
                onClick={() => {
                  void removeFromQueue(porDescartar.cliente_uuid)
                  setPorDescartar(null)
                }}
                className={botonPeligroLleno}
              >
                Sí, descartar
              </button>
              <button type="button" onClick={() => setPorDescartar(null)} className={botonSecundario}>
                No, volver
              </button>
            </>
          }
        >
          <p className="text-cuerpo">El pedido se borra de este equipo y no llegará a cocina.</p>
        </Dialogo>
      )}
    </section>
  )
}

export default PedidosSinEnviar
