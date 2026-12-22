import React, { useState } from 'react'
import { getRecargoEnvaseProducto, type CartItem } from '../../hooks/useCart'
import {
  botonOpcion, botonPrincipal, botonSecundario, campo, cantidadPlato, dinero, marcaNota, marcaParaLlevar, panel,
} from '../../lib/estilos'
import { formatCOP } from '../../lib/formato'
import type { Producto } from '../../types/database'

interface CartBarProps {
  mesa: string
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

/** Comanda: columna fija a la derecha en el computador y barra inferior en el celular. */
export const CartBar: React.FC<CartBarProps> = (props) => {
  const { items, total, onSubmitOrder, submitting = false } = props
  const [isExpanded, setIsExpanded] = useState(false)
  const unidades = items.reduce((sum, item) => sum + item.cantidad, 0)

  // Al quedar vacío (pedido enviado) el panel se cierra solo
  const abierto = isExpanded && items.length > 0

  return (
    <>
      <aside className={`${panel} hidden lg:flex flex-col gap-3 sticky top-[84px] self-start h-[calc(100dvh-96px)] p-4`}>
        <DetalleCarrito {...props} />
      </aside>

      <div className="lg:hidden">
        {abierto && <div onClick={() => setIsExpanded(false)} className="fixed inset-0 bg-slate-900/70 z-40" />}
        {items.length > 0 && (
          <div
            className={`fixed bottom-0 inset-x-0 z-50 bg-white border-t-2 border-slate-500 pb-[env(safe-area-inset-bottom)] ${
              abierto ? 'h-[90dvh] rounded-t-3xl flex flex-col' : ''
            }`}
          >
            <div className="p-3 flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                aria-expanded={abierto}
                className={`${botonSecundario} flex-1 flex-col !gap-0 !min-h-[64px]`}
              >
                <span className={`text-nombre font-extrabold ${dinero}`}>{formatCOP(total)}</span>
                <span className="text-min">
                  {abierto ? 'Cerrar pedido' : `Ver ${unidades} ${unidades === 1 ? 'producto' : 'productos'}`}
                </span>
              </button>
              {!abierto && (
                <button type="button" onClick={onSubmitOrder} disabled={submitting} className={`${botonPrincipal} !w-auto`}>
                  {submitting ? 'Enviando...' : 'Enviar a cocina'}
                </button>
              )}
            </div>
            {abierto && (
              <div className="flex-1 min-h-0 px-3 pb-3 flex flex-col gap-3">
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
  mesa,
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
        <h2 className="text-nombre font-extrabold text-slate-900">Mesa {mesa}</h2>
        {items.length > 0 && (
          <button type="button" aria-pressed={todosParaLlevar} onClick={() => onSetAllParaLlevar(!todosParaLlevar)} className={botonOpcion(todosParaLlevar)}>
            {todosParaLlevar ? '✓ Todo para llevar' : 'Todo para llevar'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="flex-1 pt-10 text-center text-cuerpo text-slate-700">Toca un plato para agregarlo</p>
      ) : (
        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-300 border-t border-slate-300">
          {items.map((item) => {
            const prod = productMap.get(item.producto_id)
            const nombre = prod?.nombre || 'Plato'
            const recargo = getRecargoEnvaseProducto(prod)
            const unitario = (prod?.precio || 0) + (item.es_para_llevar ? recargo : 0)

            return (
              <li key={item.clave} className="py-3 flex flex-col gap-2 text-slate-900">
                <div className="flex items-start gap-3">
                  <span className={cantidadPlato}>{item.cantidad}</span>
                  <div className="flex flex-1 min-w-0 flex-col items-start gap-1">
                    <p className="text-nombre font-bold break-words">{nombre}</p>
                    {item.opciones.map((o) => (
                      <p key={o} className={marcaNota}>{o}</p>
                    ))}
                    {item.es_para_llevar && <p className={marcaParaLlevar}>🥡 Para llevar</p>}
                  </div>
                  <p className={`text-nombre font-bold whitespace-nowrap ${dinero}`}>{formatCOP(unitario * item.cantidad)}</p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button type="button" onClick={() => onCambiarCantidad(item.clave, -1)} aria-label={`Quitar uno de ${nombre}`} className={`${botonSecundario} !w-14 !text-titulo`}>
                    –
                  </button>
                  <button type="button" onClick={() => onCambiarCantidad(item.clave, 1)} aria-label={`Agregar uno de ${nombre}`} className={`${botonSecundario} !w-14 !text-titulo`}>
                    +
                  </button>
                  <button type="button" aria-pressed={item.es_para_llevar} onClick={() => onToggleParaLlevarItem(item.clave)} className={botonOpcion(item.es_para_llevar)}>
                    {item.es_para_llevar ? '✓ Para llevar' : 'Para llevar'}
                    {recargo > 0 ? ` (+${formatCOP(recargo)})` : ''}
                  </button>
                  {item.cantidad > 1 && (
                    <button type="button" onClick={() => onSplitOneParaLlevar(item.clave)} className={botonSecundario}>
                      {item.es_para_llevar ? 'Solo 1 en la mesa' : 'Solo 1 para llevar'}
                    </button>
                  )}
                  {!item.nota && notaAbierta !== item.clave && (
                    <button type="button" onClick={() => setNotaAbierta(item.clave)} className={botonSecundario}>
                      Nota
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
                    className={campo}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Como en una comanda de papel: el total va debajo de la línea punteada */}
      <div className="border-t-2 border-dashed border-slate-500 pt-3 flex flex-col gap-2 text-slate-900">
        {totalEnvases > 0 && (
          <p className="text-min flex justify-between">
            <span>Platos {formatCOP(subtotalProductos)}</span>
            <span>Envases {formatCOP(totalEnvases)}</span>
          </p>
        )}
        <p className="flex justify-between items-baseline gap-2">
          <span className="text-nombre font-bold">Total</span>
          <span className={`text-total font-extrabold ${dinero}`}>{formatCOP(total)}</span>
        </p>
        <button type="button" onClick={onSubmitOrder} disabled={items.length === 0 || submitting} className={botonPrincipal}>
          {submitting ? 'Enviando...' : 'Enviar a cocina'}
        </button>
      </div>
    </>
  )
}

export default CartBar
