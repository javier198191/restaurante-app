import React, { useState } from 'react'
import { getRecargoEnvaseProducto, type CartItem } from '../../hooks/useCart'
import { formatCOP } from '../../lib/formato'
import type { Producto } from '../../types/database'

interface CartBarProps {
  items: CartItem[]
  productos: Producto[]
  subtotalProductos: number
  totalEnvases: number
  total: number
  onCambiarCantidad: (clave: string, delta: number) => void
  onSetNota: (clave: string, texto: string) => void
  onToggleParaLlevarItem: (clave: string) => void
  onSplitOneParaLlevar: (clave: string) => void
  onSetAllParaLlevar: (es_para_llevar: boolean) => void
  onSubmitOrder: () => void
  submitting?: boolean
}

/** Carrito: barra inferior en celular y columna fija a la derecha en el computador de caja. */
export const CartBar: React.FC<CartBarProps> = (props) => {
  const { items, total, onSubmitOrder, submitting = false } = props
  const [isExpanded, setIsExpanded] = useState(false)
  const unidades = items.reduce((sum, item) => sum + item.cantidad, 0)
  const paraLlevar = items.reduce((sum, i) => sum + (i.es_para_llevar ? i.cantidad : 0), 0)

  // Al quedar vacío (pedido enviado) el panel se cierra solo
  const abierto = isExpanded && items.length > 0

  return (
    <>
      <aside className="hidden lg:flex flex-col gap-3 sticky top-20 self-start max-h-[calc(100vh-6rem)] p-4 rounded-2xl bg-slate-900 border border-slate-700">
        <DetalleCarrito {...props} />
      </aside>

      <div className="lg:hidden">
        {abierto && <div onClick={() => setIsExpanded(false)} className="fixed inset-0 bg-black/60 z-40" />}
        {items.length > 0 && (
          <div
            className={`fixed bottom-0 inset-x-0 z-50 bg-slate-900 border-t border-slate-700 shadow-2xl pb-[env(safe-area-inset-bottom)] ${
              abierto ? 'max-h-[88vh] rounded-t-3xl flex flex-col' : ''
            }`}
          >
            <div className="p-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                aria-expanded={abierto}
                className="flex-1 flex items-center justify-between min-h-[52px] px-3 rounded-xl bg-slate-800 border border-slate-700"
              >
                <span className="text-left leading-tight">
                  <span className="block font-extrabold text-emerald-400">{formatCOP(total)}</span>
                  <span className="block text-xs text-slate-300">
                    {unidades} {unidades === 1 ? 'producto' : 'productos'}
                    {paraLlevar > 0 ? ` · 🥡 ${paraLlevar}` : ''}
                  </span>
                </span>
                <span className="text-xs font-semibold text-blue-300">{abierto ? 'Ocultar ▼' : 'Revisar ▲'}</span>
              </button>
              {!abierto && (
                <button
                  type="button"
                  onClick={onSubmitOrder}
                  disabled={submitting}
                  className="min-h-[52px] px-5 rounded-xl font-bold bg-emerald-600 active:scale-95 text-white disabled:bg-slate-700 whitespace-nowrap"
                >
                  {submitting ? 'Enviando...' : 'Enviar'}
                </button>
              )}
            </div>
            {abierto && (
              <div className="flex-1 min-h-0 px-3 pb-4 flex flex-col gap-3">
                <DetalleCarrito {...props} />
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}

const DetalleCarrito: React.FC<CartBarProps> = ({
  items,
  productos,
  subtotalProductos,
  totalEnvases,
  total,
  onCambiarCantidad,
  onSetNota,
  onToggleParaLlevarItem,
  onSplitOneParaLlevar,
  onSetAllParaLlevar,
  onSubmitOrder,
  submitting = false,
}) => {
  const [notaAbierta, setNotaAbierta] = useState<string | null>(null)
  const productMap = new Map(productos.map((p) => [p.id, p]))
  const todosParaLlevar = items.length > 0 && items.every((i) => i.es_para_llevar)

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-100">Pedido</h2>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => onSetAllParaLlevar(!todosParaLlevar)}
            className="px-3 min-h-[40px] rounded-xl text-xs font-bold border bg-slate-800 border-slate-700 text-amber-300"
          >
            🥡 {todosParaLlevar ? 'Pasar todo a mesa' : 'Todo para llevar'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-center py-10 text-sm text-slate-400">Toca un plato para agregarlo</p>
      ) : (
        <ul className="flex-1 min-h-0 overflow-y-auto space-y-2">
          {items.map((item) => {
            const prod = productMap.get(item.producto_id)
            const nombre = prod?.nombre || `Producto #${item.producto_id}`
            const recargo = getRecargoEnvaseProducto(prod)
            const unitario = (prod?.precio || 0) + (item.es_para_llevar ? recargo : 0)

            return (
              <li
                key={item.clave}
                className={`p-3 rounded-2xl border flex flex-col gap-2 ${
                  item.es_para_llevar ? 'bg-amber-950/25 border-amber-500/50' : 'bg-slate-800 border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <h4 className="font-semibold text-slate-100 leading-snug">{nombre}</h4>
                    {item.opciones.map((o) => (
                      <span key={o} className="block text-sm font-bold text-blue-300">{o}</span>
                    ))}
                    <span className="text-xs text-slate-400">{formatCOP(unitario * item.cantidad)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onCambiarCantidad(item.clave, -1)}
                      className="w-11 h-11 rounded-xl bg-slate-700 active:scale-95 text-white font-bold text-lg"
                      aria-label={`Quitar uno de ${nombre}`}
                    >
                      –
                    </button>
                    <span className="font-bold text-slate-100 min-w-[24px] text-center">{item.cantidad}</span>
                    <button
                      type="button"
                      onClick={() => onCambiarCantidad(item.clave, 1)}
                      className="w-11 h-11 rounded-xl bg-blue-600 active:scale-95 text-white font-bold text-lg"
                      aria-label={`Agregar uno de ${nombre}`}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    aria-pressed={item.es_para_llevar}
                    onClick={() => onToggleParaLlevarItem(item.clave)}
                    className={`px-3 min-h-[40px] rounded-xl text-xs font-bold border ${
                      item.es_para_llevar
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                    }`}
                  >
                    🥡 Para llevar{recargo > 0 ? ` (+${formatCOP(recargo)})` : ''}
                  </button>
                  {item.cantidad > 1 && (
                    <button
                      type="button"
                      onClick={() => onSplitOneParaLlevar(item.clave)}
                      className="px-3 min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-300"
                    >
                      {item.es_para_llevar ? 'Solo 1 en mesa' : 'Solo 1 para llevar'}
                    </button>
                  )}
                  {!item.nota && notaAbierta !== item.clave && (
                    <button
                      type="button"
                      onClick={() => setNotaAbierta(item.clave)}
                      className="px-3 min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-300"
                    >
                      ✏️ Nota
                    </button>
                  )}
                </div>

                {(item.nota || notaAbierta === item.clave) && (
                  <input
                    type="text"
                    autoFocus={notaAbierta === item.clave}
                    value={item.nota || ''}
                    onChange={(e) => {
                      setNotaAbierta(item.clave)
                      onSetNota(item.clave, e.target.value)
                    }}
                    aria-label={`Nota para ${nombre}`}
                    placeholder="Ej: sin cebolla"
                    className="w-full text-base bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="pt-3 border-t border-slate-800 space-y-2">
        {totalEnvases > 0 && (
          <div className="text-xs text-slate-300 flex justify-between">
            <span>Platos {formatCOP(subtotalProductos)}</span>
            <span className="text-amber-300">Envases +{formatCOP(totalEnvases)}</span>
          </div>
        )}
        <div className="flex justify-between items-center text-slate-200">
          <span>Total</span>
          <span className="text-xl font-extrabold text-emerald-400">{formatCOP(total)}</span>
        </div>
        <button
          type="button"
          onClick={onSubmitOrder}
          disabled={items.length === 0 || submitting}
          className="w-full min-h-[52px] rounded-2xl font-bold bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white disabled:bg-slate-700 disabled:text-slate-400"
        >
          {submitting ? 'Enviando...' : 'Enviar a cocina'}
        </button>
      </div>
    </>
  )
}

export default CartBar
