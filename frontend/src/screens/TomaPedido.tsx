import React, { useState, useMemo, useCallback } from 'react'
import { useMenu } from '../hooks/useMenu'
import { useCart } from '../hooks/useCart'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import { submitOrder, isCajaCerradaError } from '../lib/orders'
import { usePendingCount } from '../lib/offlineQueue'

import CategoryTabs from '../components/pedido/CategoryTabs'
import SearchBar from '../components/pedido/SearchBar'
import ProductGrid from '../components/pedido/ProductGrid'
import CartBar from '../components/pedido/CartBar'
import OpcionesModal from '../components/pedido/OpcionesModal'
import type { Producto } from '../types/database'

interface TomaPedidoProps {
  mesaIdInicial?: number | string
  mesaId?: number | string
  mesaNumero?: string | number
  onVolver?: () => void
}

interface NotificationState {
  type: 'success' | 'pending' | 'error'
  message: string
}

export const TomaPedido: React.FC<TomaPedidoProps> = ({
  mesaIdInicial,
  mesaId: propMesaId,
  mesaNumero,
  onVolver,
}) => {
  const { user } = useAuth()
  const { productos, categorias, loading, error, refetch } = useMenu()
  const {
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
    total,
  } = useCart(productos)
  const pendingCount = usePendingCount()
  const [modoParaLlevarDefault, setModoParaLlevarDefault] = useState<boolean>(false)

  // 100% dependiente de la ruta o navegación (useParams / pathname / hash / props)
  const mesaId = useMemo<number>(() => {
    if (propMesaId !== undefined && propMesaId !== null) {
      return Number(propMesaId)
    }
    if (mesaIdInicial !== undefined && mesaIdInicial !== null) {
      return Number(mesaIdInicial)
    }
    if (typeof window !== 'undefined') {
      const pathMatch = window.location.pathname.match(/(?:tomar-pedido|mesa)\/(\w+)/)
      if (pathMatch) return Number(pathMatch[1])

      const hashMatch = window.location.hash.match(/(?:tomar-pedido|mesa)\/(\w+)/)
      if (hashMatch) return Number(hashMatch[1])

      const urlParams = new URLSearchParams(window.location.search)
      const queryId = urlParams.get('mesa_id') || urlParams.get('id')
      if (queryId) return Number(queryId)
    }
    return 1
  }, [propMesaId, mesaIdInicial])
  const [selectedCategoriaId, setSelectedCategoriaId] = useState<number | null>(null)
  const [productoConOpciones, setProductoConOpciones] = useState<Producto | null>(null)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [notification, setNotification] = useState<NotificationState | null>(null)
  const [modalCajaCerrada, setModalCajaCerrada] = useState<boolean>(false)
  const [alertaCajaCerrada, setAlertaCajaCerrada] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && sessionStorage.getItem('aviso_caja_cerrada') === '1') {
      sessionStorage.removeItem('aviso_caja_cerrada')
      return true
    }
    return false
  })

  // Filtrado 100% en memoria
  const productosFiltrados = useMemo(() => {
    return productos.filter((p) => {
      // Filtrar por categoría activa (si no es null/"Todos")
      if (selectedCategoriaId !== null && p.categoria_id !== selectedCategoriaId) {
        return false
      }
      // Filtrar por texto de búsqueda case-insensitive
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase().trim()
        return p.nombre.toLowerCase().includes(query)
      }
      return true
    })
  }, [productos, selectedCategoriaId, searchQuery])

  // Validación estricta para evitar agregar platos agotados
  const handleAddToCart = useCallback(
    (producto_id: number) => {
      const prod = productos.find((p) => p.id === producto_id)
      if (prod && prod.disponible === false) {
        setNotification({
          type: 'error',
          message: `⚠️ El plato "${prod.nombre}" está agotado y no se puede agregar.`,
        })
        return
      }
      if (prod?.grupos_opciones?.length) {
        setProductoConOpciones(prod)
        return
      }
      addItem(producto_id, modoParaLlevarDefault)
    },
    [productos, addItem, modoParaLlevarDefault]
  )

  const handleToggleModoPedidoParaLlevar = () => {
    const nuevoValor = !modoParaLlevarDefault
    setModoParaLlevarDefault(nuevoValor)
    if (items.length > 0) {
      setAllParaLlevar(nuevoValor)
    }
  }

  // Manejo de envío a cocina
  const handleEnviarCocina = async () => {
    if (items.length === 0) return

    if (!user?.id) {
      setNotification({
        type: 'error',
        message: 'No hay un usuario autenticado para registrar el pedido.',
      })
      return
    }

    setSubmitting(true)
    setNotification(null)

    try {
      const orderItems = items.map((item) => {
        // Las opciones (término, etc.) viajan en la nota para que salgan impresas en la comanda
        const notaBase = [...item.opciones, item.nota?.trim()].filter(Boolean).join(' | ')
        // El trigger trg_detalle_pedido_calcular_envase intercepta '[PARA LLEVAR]',
        // asigna el envase del plato y suma el adicional en precio_unitario en la misma transacción.
        const notaConMarcador = item.es_para_llevar
          ? notaBase
            ? `[PARA LLEVAR] ${notaBase}`
            : '[PARA LLEVAR]'
          : notaBase || null

        return {
          producto_id: item.producto_id,
          cantidad: item.cantidad,
          nota: notaConMarcador,
          es_para_llevar: item.es_para_llevar,
        }
      })

      const res = await submitOrder(mesaId, user.id, orderItems)

      if (res.success) {
        clearCart()
        setModoParaLlevarDefault(false)
        setAlertaCajaCerrada(false)
        setNotification({
          type: 'success',
          message: `✅ Pedido #${res.pedidoId} enviado a cocina.`,
        })
      } else if ('cajaCerrada' in res && res.cajaCerrada) {
        // Caja cerrada detectada por la regla de negocio de la RPC
        setModalCajaCerrada(true)
        setAlertaCajaCerrada(true)
      } else if (res.pending) {
        clearCart()
        setNotification({
          type: 'pending',
          message: '📦 Guardado, se enviará cuando haya señal.',
        })
      } else {
        setNotification({
          type: 'error',
          message: `❌ ${res.error || 'Error al enviar el pedido'}`,
        })
      }
    } catch (err: unknown) {
      if (isCajaCerradaError(err)) {
        setModalCajaCerrada(true)
        setAlertaCajaCerrada(true)
      } else {
        const message = mensajeDeError(err, 'Error inesperado al enviar el pedido')
        setNotification({
          type: 'error',
          message: `❌ ${message}`,
        })
      }
    } finally {
      // Siempre desbloquea el botón para evitar congelamiento de la interfaz
      setSubmitting(false)
    }
  }

  // Indicador de carga simple
  if (loading && productos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center text-slate-100">
        <div className="w-12 h-12 border-4 border-slate-700 border-t-blue-500 rounded-full animate-spin mb-4" />
        <h3 className="text-xl font-bold">Cargando menú del restaurante...</h3>
        <p className="text-sm text-slate-400 mt-1">Preparando productos y categorías</p>
      </div>
    )
  }

  // Estado de error si no hay nada en cache
  if (error && productos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center max-w-md mx-auto">
        <div className="w-16 h-16 rounded-full bg-red-900/40 text-red-400 flex items-center justify-center text-3xl mb-4 border border-red-800">
          ⚠️
        </div>
        <h3 className="text-xl font-bold text-white mb-2">No se pudo cargar el menú</h3>
        <p className="text-sm text-slate-400 mb-6 leading-relaxed">
          {error}. Verifica la conexión a internet para descargar el menú por primera vez.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="min-h-[44px] px-6 py-2.5 rounded-xl font-bold text-sm bg-blue-600 hover:bg-blue-500 active:scale-95 text-white transition-all shadow-md shadow-blue-600/20"
        >
          🔄 Reintentar conexión
        </button>
      </div>
    )
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-col gap-3 text-left">
      {/* Barra superior con identificación fija de la mesa, opción Para llevar y avisos offline */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap">
          {onVolver && (
            <button
              type="button"
              onClick={onVolver}
              className="px-3 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-400 text-xs font-bold transition-all active:scale-95"
            >
              ← Volver
            </button>
          )}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-extrabold text-base shadow-sm">
            <span className="text-blue-400">🍽️</span>
            <span>Mesa {String(mesaNumero ?? mesaId).replace(/^mesa\s*/i, '')}</span>
          </div>

          {/* Botón rápido: marcar que el pedido es Para llevar (también editable por plato en el carrito) */}
          <button
            type="button"
            onClick={handleToggleModoPedidoParaLlevar}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold border transition-all flex items-center gap-2 cursor-pointer active:scale-95 ${
              modoParaLlevarDefault
                ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700 hover:border-amber-500/50'
            }`}
          >
            <span>🥡</span>
            <span>
              {modoParaLlevarDefault ? 'Para llevar: SÍ' : 'Para llevar'}
            </span>
          </button>
        </div>

        {/* Indicador visible de pedidos pendientes de sincronizar */}
        {pendingCount > 0 && (
          <div className="flex items-center gap-2 bg-amber-500/20 border border-amber-500/40 text-amber-300 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-bold animate-pulse">
            <span>📦</span>
            <span>{pendingCount} pedido{pendingCount > 1 ? 's' : ''} sincronizando...</span>
          </div>
        )}
      </div>

      {/* Alerta destacada si la caja está cerrada */}
      {alertaCajaCerrada && (
        <div
          role="alert"
          className="p-4 rounded-2xl text-sm font-semibold flex items-center justify-between gap-3 shadow-xl bg-red-950/90 border-2 border-red-500 text-red-200 animate-in fade-in duration-200"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl flex-shrink-0">⛔</span>
            <span className="leading-snug">
              ⛔ Caja cerrada: No puedes tomar pedidos porque no hay un turno de caja abierto. Pide al cajero o administrador que abra el turno en Control de Caja.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAlertaCajaCerrada(false)}
            title="Cerrar aviso"
            className="text-xs px-2.5 py-1.5 rounded-xl bg-red-900/60 hover:bg-red-900 text-red-200 font-bold border border-red-700/80 transition-all flex-shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Modal destacado cuando se rechaza el envío por caja cerrada */}
      {modalCajaCerrada && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div className="bg-slate-900 border-2 border-red-500 rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl text-slate-100 flex flex-col gap-5">
            <div className="flex items-start gap-4">
              <span className="text-3xl p-3 bg-red-500/20 border border-red-500/40 rounded-2xl flex-shrink-0">
                ⛔
              </span>
              <div className="flex-1">
                <h3 className="text-xl sm:text-2xl font-black text-red-400 tracking-tight">
                  Caja Cerrada
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Regla de negocio: se requiere turno de caja activo
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-red-950/60 border border-red-800/80 text-sm sm:text-base font-semibold text-red-200 leading-relaxed">
              ⛔ Caja cerrada: No puedes tomar pedidos porque no hay un turno de caja abierto. Pide al cajero o administrador que abra el turno en Control de Caja.
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setModalCajaCerrada(false)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl font-bold text-sm bg-red-600 hover:bg-red-500 active:scale-95 text-white transition-all shadow-lg shadow-red-600/30"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notificación de envío */}
      {notification && (
        <div
          role="alert"
          className={`fixed top-3 inset-x-3 z-[60] lg:static p-4 rounded-xl text-sm font-bold flex items-center justify-between gap-2 shadow-lg ${
            notification.type === 'success'
              ? 'bg-emerald-950 border border-emerald-500 text-emerald-200'
              : notification.type === 'pending'
                ? 'bg-amber-950 border border-amber-500 text-amber-200'
                : 'bg-red-950 border border-red-500 text-red-200'
          }`}
        >
          <span>{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-xs px-2 py-1 rounded bg-black/30 hover:bg-black/50 text-white"
          >
            ✕
          </button>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-5">
        <div className="flex flex-col gap-3 min-w-0">
          {/* Buscador y categorías siempre a la mano al bajar por la carta */}
          <div className="sticky top-0 lg:top-16 z-20 bg-slate-900 -mx-3 px-3 pt-2 sm:mx-0 sm:px-0">
            <SearchBar searchQuery={searchQuery} onSearchChange={setSearchQuery} placeholder="Buscar plato..." />
            <CategoryTabs
              categorias={categorias}
              selectedCategoriaId={selectedCategoriaId}
              onSelectCategoria={setSelectedCategoriaId}
            />
          </div>

          <ProductGrid productos={productosFiltrados} onAddToCart={handleAddToCart} cartItems={items} />
        </div>

        <CartBar
          items={items}
          productos={productos}
          subtotalProductos={subtotalProductos}
          totalEnvases={totalEnvases}
          total={total}
          onCambiarCantidad={cambiarCantidad}
          onSetNota={setNota}
          onToggleParaLlevarItem={toggleParaLlevarItem}
          onSplitOneParaLlevar={splitOneParaLlevar}
          onSetAllParaLlevar={(val) => {
            setModoParaLlevarDefault(val)
            setAllParaLlevar(val)
          }}
          onSubmitOrder={handleEnviarCocina}
          submitting={submitting}
        />
      </div>

      {productoConOpciones && (
        <OpcionesModal
          producto={productoConOpciones}
          grupos={productoConOpciones.grupos_opciones ?? []}
          onCancelar={() => setProductoConOpciones(null)}
          onConfirmar={(opciones) => {
            addItem(productoConOpciones.id, modoParaLlevarDefault, opciones)
            setProductoConOpciones(null)
          }}
        />
      )}
    </div>
  )
}

export default TomaPedido
