import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { useMenu } from '../hooks/useMenu'
import { useMasPedidos } from '../hooks/useMasPedidos'
import { useCart } from '../hooks/useCart'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import { submitOrder, isCajaCerradaError } from '../lib/orders'
import { usePedidosGuardados } from '../lib/offlineQueue'

import CategoryTabs from '../components/pedido/CategoryTabs'
import SearchBar from '../components/pedido/SearchBar'
import ProductGrid from '../components/pedido/ProductGrid'
import CartBar from '../components/pedido/CartBar'
import OpcionesModal from '../components/pedido/OpcionesModal'
import Dialogo from '../components/ui/Dialogo'
import { avisoAtencion, avisoError, botonOpcion, botonSecundario } from '../lib/estilos'
import type { Producto } from '../types/database'

interface TomaPedidoProps {
  mesaIdInicial?: number | string
  mesaId?: number | string
  mesaNumero?: string | number
  onVolver?: () => void
  /** El pedido quedó enviado (o guardado sin señal): se vuelve a las mesas con este aviso */
  onEnviado?: (mensaje: string, tipo: 'success' | 'pending') => void
}

interface NotificationState {
  type: 'error'
  message: string
}

export const TomaPedido: React.FC<TomaPedidoProps> = ({
  mesaIdInicial,
  mesaId: propMesaId,
  mesaNumero,
  onVolver,
  onEnviado,
}) => {
  // Si ya se salió de la pantalla, la respuesta no debe mover a la persona de donde esté
  const enPantalla = useRef(true)
  useEffect(() => {
    enPantalla.current = true
    return () => {
      enPantalla.current = false
    }
  }, [])
  const { user } = useAuth()
  const { productos, categorias, loading, error, refetch } = useMenu()
  const masPedidos = useMasPedidos()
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
  } = useCart(productos, Number(propMesaId ?? mesaIdInicial))
  const pendingCount = usePedidosGuardados().enEspera.length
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

  const numeroMesa = String(mesaNumero ?? mesaId).replace(/^mesa\s*/i, '')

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

      const res = await submitOrder(mesaId, user.id, orderItems, {
        mesa: numeroMesa,
        platos: items.map((item) => {
          const nombre = productos.find((p) => p.id === item.producto_id)?.nombre ?? 'Producto'
          return `${item.cantidad} ${nombre}${item.es_para_llevar ? ' (para llevar)' : ''}`
        }),
      })

      if (res.success) {
        clearCart()
        setModoParaLlevarDefault(false)
        setAlertaCajaCerrada(false)
        if (enPantalla.current) onEnviado?.(`Pedido de la mesa ${numeroMesa} enviado a cocina.`, 'success')
      } else if ('cajaCerrada' in res && res.cajaCerrada) {
        // Caja cerrada detectada por la regla de negocio de la RPC
        setModalCajaCerrada(true)
        setAlertaCajaCerrada(true)
      } else if (res.pending) {
        clearCart()
        if (enPantalla.current) {
          onEnviado?.(`No hay internet. El pedido de la mesa ${numeroMesa} quedó guardado y se enviará solo.`, 'pending')
        }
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

  const textoCajaCerrada = 'La caja está cerrada. Pide al cajero o al administrador que abra el turno para enviar pedidos.'

  if (loading && productos.length === 0) {
    return <p className="py-24 text-center text-nombre font-bold text-slate-900">Cargando la carta...</p>
  }

  if (error && productos.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4 p-6 text-center">
        <p className={avisoError}>{error} Revisa el internet para descargar la carta.</p>
        <button type="button" onClick={() => refetch()} className={botonSecundario}>
          Volver a intentar
        </button>
      </div>
    )
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-col gap-3 text-left">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_420px] lg:gap-4">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            {onVolver && (
              <button type="button" onClick={onVolver} className={botonSecundario}>
                ← Volver
              </button>
            )}
            <h1 className="flex-1 whitespace-nowrap text-nombre sm:text-titulo font-extrabold text-slate-900">Mesa {numeroMesa}</h1>
            <button type="button" aria-pressed={modoParaLlevarDefault} onClick={handleToggleModoPedidoParaLlevar} className={botonOpcion(modoParaLlevarDefault)}>
              {modoParaLlevarDefault ? '✓ Para llevar' : 'Para llevar'}
            </button>
          </div>

          {pendingCount > 0 && (
            <p className={avisoAtencion}>
              Enviando {pendingCount} pedido{pendingCount > 1 ? 's' : ''} guardado{pendingCount > 1 ? 's' : ''}...
            </p>
          )}

          {alertaCajaCerrada && (
            <p role="alert" className={avisoError}>⛔ {textoCajaCerrada}</p>
          )}

          {modalCajaCerrada && (
            <Dialogo titulo="La caja está cerrada" onCerrar={() => setModalCajaCerrada(false)}>
              <p className="text-cuerpo">{textoCajaCerrada} Lo que escogiste sigue guardado.</p>
            </Dialogo>
          )}

          {notification && (
            <div
              role="alert"
              className={`fixed top-3 inset-x-3 z-[60] mx-auto max-w-xl flex items-center justify-between gap-3 ${
                avisoError
              }`}
            >
              <span>{notification.message}</span>
              <button type="button" onClick={() => setNotification(null)} className={botonSecundario}>
                Cerrar
              </button>
            </div>
          )}

          <div className="sticky top-0 lg:top-[72px] z-20 bg-slate-100 pt-2">
            <SearchBar searchQuery={searchQuery} onSearchChange={setSearchQuery} />
            <CategoryTabs categorias={categorias} selectedCategoriaId={selectedCategoriaId} onSelectCategoria={setSelectedCategoriaId} />
          </div>

          <ProductGrid productos={productosFiltrados} onAddToCart={handleAddToCart} cartItems={items} destacados={selectedCategoriaId === null && !searchQuery.trim() ? masPedidos : []} />
        </div>

        <CartBar
          mesa={numeroMesa}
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
