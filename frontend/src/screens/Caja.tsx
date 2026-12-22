import React, { useState } from 'react'
import { useCajaRealtime, type PedidoCaja } from '../hooks/useCajaRealtime'
import {
  avisoAtencion, avisoError, avisoOk, botonElegido, botonSecundario, cantidadPlato,
  marcaNota, marcaParaLlevar, panel,
} from '../lib/estilos'

/** Platos de una comanda, con cómo se preparan */
const Platos: React.FC<{ items: PedidoCaja['items'] }> = ({ items }) => (
  <ul className="flex flex-col gap-2">
    {items.map((item, idx) => (
      <li key={idx} className="flex items-start gap-2">
        <span className={cantidadPlato}>{item.cantidad}</span>
        <div className="min-w-0 flex flex-col items-start gap-1">
          <span className="flex min-h-[40px] items-center break-words text-nombre font-bold leading-tight">
            {item.productos?.nombre || 'Plato sin nombre'}
          </span>
          {item.es_para_llevar && (
            <span className={marcaParaLlevar}>
              🥡 Para llevar{item.envase_nombre ? ` (${item.envase_nombre})` : ''}
            </span>
          )}
          {item.nota && <span className={marcaNota}>{item.nota}</span>}
        </div>
      </li>
    ))}
  </ul>
)

export const Caja: React.FC = () => {
  const { pendientesImprimir, pedidosRecientes, reintentar, reimprimir, loading } =
    useCajaRealtime()

  const [processingId, setProcessingId] = useState<number | null>(null)
  const [notification, setNotification] = useState<{
    tipo: 'success' | 'error'
    texto: string
  } | null>(null)

  const printerIp = import.meta.env.VITE_PRINTER_IP || ''

  const formatNumeroPedido = (pedido: {
    id: number
    pedido_id?: number
    ronda_numero?: number
    numero_ronda?: number
  }) => {
    const pId = pedido.pedido_id ?? pedido.id
    const rNum = pedido.ronda_numero ?? pedido.numero_ronda
    if (rNum !== undefined && rNum !== null && Number(rNum) > 0) {
      return `${pId}.${rNum}`
    }
    return `${pId}`
  }

  const handleAction = async (pedido: PedidoCaja, isReprint: boolean) => {
    const targetId = pedido.ronda_id ?? pedido.id
    const mesa = `mesa ${pedido.mesa_numero ?? pedido.mesa_id}`
    setProcessingId(targetId)
    setNotification(null)

    try {
      const exito = isReprint ? await reimprimir(targetId) : await reintentar(targetId)
      if (exito) {
        setNotification({
          tipo: 'success',
          texto: `✓ Se envió a la impresora: ${mesa}.`,
        })
      } else {
        setNotification({
          tipo: 'error',
          texto: `No se pudo imprimir la ${mesa}. Revisa que la impresora esté encendida y con papel, y vuelve a intentar.`,
        })
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo hablar con la impresora.'
      setNotification({
        tipo: 'error',
        texto: msg,
      })
    } finally {
      setProcessingId(null)
    }
  }

  const formatHora = (fechaStr?: string) => {
    if (!fechaStr) return ''
    try {
      const d = new Date(fechaStr)
      return d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true })
    } catch {
      return fechaStr
    }
  }

  const imprimiendo = (pedido: PedidoCaja) => processingId === (pedido.ronda_id ?? pedido.id)

  // Varias comandas pueden ser del mismo pedido: la llave usa la ronda o la cuenta
  const llave = (pedido: PedidoCaja) =>
    pedido.tipo === 'cuenta' ? `c${pedido.solicitud_id}` : `r${pedido.ronda_id ?? `p${pedido.id}`}`

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-4 text-left flex flex-col gap-4 text-slate-900">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h1 className="text-titulo font-extrabold">Impresión</h1>
        {printerIp && <p className="text-min">Impresora: {printerIp}</p>}
      </div>

      {!printerIp && (
        <p role="alert" className={avisoAtencion}>
          ⚠ La impresora no está configurada. Avisa al administrador.
        </p>
      )}

      {/* Flota abajo para que se vea aunque se haya tocado un pedido del final de la lista */}
      {notification && (
        <div
          role="alert"
          className={`${notification.tipo === 'success' ? avisoOk : avisoError} fixed bottom-24 lg:bottom-6 inset-x-3 z-50 mx-auto max-w-lg flex items-center justify-between gap-3`}
        >
          <span>{notification.texto}</span>
          <button type="button" onClick={() => setNotification(null)} className={`${botonSecundario} shrink-0`}>
            ✕ Cerrar
          </button>
        </div>
      )}

      {pendientesImprimir.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border-2 border-amber-700 bg-amber-100 p-3">
          <div>
            <h2 className="text-nombre font-extrabold">⚠ Sin imprimir ({pendientesImprimir.length})</h2>
            <p className="text-cuerpo">Revisa que la impresora esté encendida y con papel.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {pendientesImprimir.map((pedido) => (
              <article key={llave(pedido)} className={`${panel} flex flex-col gap-3 p-3`}>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <h3 className="text-titulo font-extrabold">Mesa {pedido.mesa_numero ?? pedido.mesa_id}</h3>
                  <span className="text-min">
                    {pedido.tipo === 'cuenta' ? '🧾 Cuenta' : `Pedido #${formatNumeroPedido(pedido)}`}
                  </span>
                </div>

                <Platos items={pedido.items} />

                <button
                  type="button"
                  onClick={() => handleAction(pedido, false)}
                  disabled={imprimiendo(pedido)}
                  className={`${botonElegido} mt-auto w-full !min-h-[64px]`}
                >
                  {imprimiendo(pedido) ? 'Imprimiendo...' : '🖨️ Imprimir de nuevo'}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-nombre font-extrabold">Últimos pedidos</h2>

        {loading ? (
          <p className="py-16 text-center text-nombre font-bold">Cargando pedidos...</p>
        ) : pedidosRecientes.length === 0 ? (
          <p className={`${panel} p-6 text-center text-nombre font-bold`}>Todavía no hay pedidos.</p>
        ) : (
          pedidosRecientes.map((pedido) => (
            <article key={llave(pedido)} className={`${panel} flex flex-col gap-3 p-3 md:flex-row md:items-center md:justify-between`}>
              <div className="min-w-0 flex-1 flex flex-col gap-2">
                <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
                  <h3 className="text-titulo font-extrabold">Mesa {pedido.mesa_numero ?? pedido.mesa_id}</h3>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-cuerpo font-bold ${
                      pedido.impreso ? 'bg-emerald-200 text-emerald-950' : 'bg-amber-300 text-slate-900'
                    }`}
                  >
                    {pedido.impreso ? '✓ Impreso' : '⚠ Sin imprimir'}
                  </span>
                  <span className="text-min">
                    {pedido.fecha_apertura ? `${formatHora(pedido.fecha_apertura)} · ` : ''}
                    Pedido #{formatNumeroPedido(pedido)}
                  </span>
                </div>
                <Platos items={pedido.items} />
              </div>

              <button
                type="button"
                onClick={() => handleAction(pedido, pedido.impreso)}
                disabled={imprimiendo(pedido)}
                className={`${pedido.impreso ? botonSecundario : botonElegido} shrink-0 md:w-56`}
              >
                {imprimiendo(pedido)
                  ? 'Imprimiendo...'
                  : pedido.impreso
                    ? '🖨️ Reimprimir'
                    : '🖨️ Imprimir de nuevo'}
              </button>
            </article>
          ))
        )}
      </section>
    </div>
  )
}

export default Caja
