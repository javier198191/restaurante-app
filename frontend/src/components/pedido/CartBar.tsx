import React, { useState } from 'react'
import { getRecargoEnvaseProducto, type CartItem } from '../../hooks/useCart'
import type { Producto } from '../../types/database'

interface CartBarProps {
  items: CartItem[]
  productos: Producto[]
  subtotalProductos?: number
  totalEnvases?: number
  total: number
  onAddItem: (producto_id: number, es_para_llevar?: boolean) => void
  onRemoveItem: (producto_id: number, es_para_llevar?: boolean) => void
  onSetNota: (producto_id: number, texto: string, es_para_llevar?: boolean) => void
  onToggleParaLlevarItem?: (producto_id: number, current_para_llevar: boolean) => void
  onSplitOneParaLlevar?: (producto_id: number, current_para_llevar: boolean) => void
  onSetAllParaLlevar?: (es_para_llevar: boolean) => void
  onSubmitOrder: () => void
  submitting?: boolean
}

function formatPrice(precio: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(precio)
}

export const CartBar: React.FC<CartBarProps> = ({
  items,
  productos,
  subtotalProductos = 0,
  totalEnvases = 0,
  total,
  onAddItem,
  onRemoveItem,
  onSetNota,
  onToggleParaLlevarItem,
  onSplitOneParaLlevar,
  onSetAllParaLlevar,
  onSubmitOrder,
  submitting = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(false)

  const totalItemsCount = items.reduce((sum, item) => sum + item.cantidad, 0)
  const itemsParaLlevarCount = items
    .filter((i) => i.es_para_llevar)
    .reduce((sum, i) => sum + i.cantidad, 0)
  const todosSonParaLlevar = items.length > 0 && items.every((i) => Boolean(i.es_para_llevar))

  const productMap = new Map<number, Producto>()
  productos.forEach((p) => productMap.set(p.id, p))

  if (items.length === 0 && !isExpanded) {
    return null
  }

  return (
    <>
      {/* Fondo semitransparente al expandir */}
      {isExpanded && (
        <div
          onClick={() => setIsExpanded(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity"
        />
      )}

      {/* Contenedor principal de la barra/modal del carrito */}
      <div
        className={`fixed bottom-0 inset-x-0 z-50 bg-slate-900 border-t border-slate-700 shadow-2xl transition-all duration-300 ease-in-out ${
          isExpanded ? 'max-h-[85vh] rounded-t-3xl flex flex-col' : 'rounded-none'
        }`}
      >
        {/* Cabecera / Barra colapsada */}
        <div className="p-3 sm:p-4 flex items-center justify-between gap-3 max-w-4xl mx-auto w-full">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex-1 flex items-center justify-between text-left min-h-[44px] px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-blue-600 text-white font-bold text-sm">
                🛒
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-slate-100 text-sm sm:text-base">
                  {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
                </span>
                {itemsParaLlevarCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-extrabold">
                    🥡 {itemsParaLlevarCount} llevar
                  </span>
                )}
                <span className="text-slate-400 mx-1">—</span>
                <span className="font-extrabold text-emerald-400 text-sm sm:text-base">
                  {formatPrice(total)}
                </span>
              </div>
            </div>

            <span className="text-xs font-semibold text-blue-400 flex items-center gap-1 shrink-0 ml-2">
              {isExpanded ? 'Ocultar ▲' : 'Ver detalle ▼'}
            </span>
          </button>

          {!isExpanded && (
            <button
              type="button"
              onClick={onSubmitOrder}
              disabled={items.length === 0 || submitting}
              className="min-h-[44px] px-5 py-2.5 rounded-xl font-bold text-sm bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed transition-all shadow-md shadow-emerald-600/20 whitespace-nowrap"
            >
              {submitting ? 'Enviando...' : 'Enviar a cocina'}
            </button>
          )}
        </div>

        {/* Detalle expandido */}
        {isExpanded && (
          <div className="flex-1 overflow-y-auto px-4 pb-4 pt-1 max-w-4xl mx-auto w-full flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 flex-wrap">
              <h2 className="text-lg font-bold text-slate-100">Detalle del Pedido</h2>

              <div className="flex items-center gap-2">
                {onSetAllParaLlevar && items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetAllParaLlevar(!todosSonParaLlevar)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                      todosSonParaLlevar
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-amber-300 hover:border-amber-500/50'
                    }`}
                  >
                    <span>🥡</span>
                    <span>
                      {todosSonParaLlevar ? 'Pasar todo a mesa' : 'Todo para llevar'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-slate-400 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            {items.length === 0 ? (
              <p className="text-center py-8 text-slate-400">El carrito está vacío</p>
            ) : (
              <div className="space-y-3">
                {items.map((item) => {
                  const prod = productMap.get(item.producto_id)
                  const nombre = prod?.nombre || `Producto #${item.producto_id}`
                  const precioBase = prod?.precio || 0
                  const paraLlevar = Boolean(item.es_para_llevar)
                  const recargoUnit = getRecargoEnvaseProducto(prod)
                  const envaseNombre =
                    prod?.envases && prod.envases.activo !== false ? prod.envases.nombre : null
                  const precioEfectivo = precioBase + (paraLlevar ? recargoUnit : 0)
                  const subtotalLinea = precioEfectivo * item.cantidad
                  const lineKey = `${item.producto_id}-${paraLlevar ? 'llevar' : 'mesa'}`

                  return (
                    <div
                      key={lineKey}
                      className={`p-3 rounded-2xl border flex flex-col gap-2.5 transition-all ${
                        paraLlevar
                          ? 'bg-amber-950/25 border-amber-500/50'
                          : 'bg-slate-800/90 border-slate-700/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-semibold text-slate-100 text-base leading-snug">
                              {nombre}
                            </h4>
                            {paraLlevar && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-black">
                                🥡 PARA LLEVAR
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400 block mt-0.5">
                            {formatPrice(precioBase)} c/u
                            {paraLlevar && recargoUnit > 0
                              ? ` + ${formatPrice(recargoUnit)} (${envaseNombre || 'Envase'})`
                              : ''}{' '}
                            — Subtotal:{' '}
                            <strong className="text-slate-200">{formatPrice(subtotalLinea)}</strong>
                          </span>
                        </div>

                        {/* Botones táctiles de +/- */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.producto_id, paraLlevar)}
                            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-xl bg-slate-700 hover:bg-slate-600 active:scale-95 text-white font-bold text-lg flex items-center justify-center border border-slate-600"
                            aria-label={`Reducir cantidad de ${nombre}`}
                          >
                            –
                          </button>

                          <span className="font-bold text-slate-100 text-base min-w-[28px] text-center">
                            {item.cantidad}
                          </span>

                          <button
                            type="button"
                            onClick={() => onAddItem(item.producto_id, paraLlevar)}
                            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-lg flex items-center justify-center border border-blue-500"
                            aria-label={`Aumentar cantidad de ${nombre}`}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Controles por plato: Para llevar / Separar 1 unidad */}
                      {onToggleParaLlevarItem && (
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onToggleParaLlevarItem(item.producto_id, paraLlevar)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                              paraLlevar
                                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-500/50 hover:text-amber-300'
                            }`}
                          >
                            <span>{paraLlevar ? '🥡 Para llevar activo' : '🥡 Marcar para llevar'}</span>
                            {recargoUnit > 0 && (
                              <span className={paraLlevar ? 'font-black' : 'text-amber-400 font-extrabold'}>
                                (+{formatPrice(recargoUnit)}
                                {envaseNombre ? ` • ${envaseNombre}` : ''})
                              </span>
                            )}
                          </button>

                          {onSplitOneParaLlevar && item.cantidad > 1 && (
                            <button
                              type="button"
                              onClick={() => onSplitOneParaLlevar(item.producto_id, paraLlevar)}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-sky-300 transition-all"
                            >
                              {paraLlevar
                                ? 'Separar 1 para comer en mesa'
                                : 'Separar solo 1 para llevar'}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Campo de notas por item */}
                      <div>
                        <input
                          type="text"
                          value={item.nota || ''}
                          onChange={(e) =>
                            onSetNota(item.producto_id, e.target.value, paraLlevar)
                          }
                          placeholder="Nota (ej: sin cebolla, término medio...)"
                          className="w-full text-xs sm:text-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Resumen final y botón de envío */}
            <div className="pt-3 border-t border-slate-800 space-y-2.5 mt-auto">
              {totalEnvases > 0 && (
                <div className="space-y-1 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Subtotal platos:</span>
                    <span className="font-mono font-semibold">{formatPrice(subtotalProductos)}</span>
                  </div>
                  <div className="flex justify-between text-amber-300 font-bold">
                    <span>🥡 Adicional envases para llevar:</span>
                    <span className="font-mono">+{formatPrice(totalEnvases)}</span>
                  </div>
                </div>
              )}

              <div className="flex justify-between items-center text-slate-200">
                <span className="text-base font-medium">Total general:</span>
                <span className="text-xl font-extrabold text-emerald-400">
                  {formatPrice(total)}
                </span>
              </div>

              <button
                type="button"
                onClick={onSubmitOrder}
                disabled={items.length === 0 || submitting}
                className="w-full min-h-[52px] rounded-2xl font-bold text-base bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed transition-all shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <span>Enviando pedido a cocina...</span>
                ) : (
                  <span>🍽️ Enviar a cocina ({totalItemsCount} items)</span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export default CartBar
