import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError, mensajeDeEdgeFunction } from '../lib/errors'
import { downloadCsvReport, getFechaArchivoStamp } from '../lib/csvExport'

export interface Empleado {
  id: string
  email: string
  nombre?: string
  role?: 'mesero' | 'cajero' | 'admin' | string
  activo?: boolean
  last_sign_in_at?: string | null
  created_at?: string
}

type RolEmpleado = 'mesero' | 'cajero' | 'admin'

const formatFechaCorta = (fechaStr?: string | null): string => {
  if (!fechaStr) return 'Nunca'
  try {
    return new Date(fechaStr).toLocaleString('es-CO', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return fechaStr
  }
}

const Personal: React.FC = () => {
  const { user, role } = useAuth()

  // Estados de lista y filtros
  const [empleados, setEmpleados] = useState<Empleado[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [busqueda, setBusqueda] = useState<string>('')
  const [filtroEstado, setFiltroEstado] = useState<'activos' | 'inactivos' | 'todos'>('todos')
  const [filtroRol, setFiltroRol] = useState<'todos' | RolEmpleado>('todos')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Modal 1: Crear nuevo empleado
  const [modalCrearOpen, setModalCrearOpen] = useState<boolean>(false)
  const [nombre, setNombre] = useState<string>('')
  const [email, setEmail] = useState<string>('')
  const [password, setPassword] = useState<string>('')
  const [empleadoRole, setEmpleadoRole] = useState<RolEmpleado>('mesero')
  const [guardandoCrear, setGuardandoCrear] = useState<boolean>(false)
  const [modalCrearError, setModalCrearError] = useState<string | null>(null)

  // Modal 2: Editar nombre y rol de empleado
  const [modalEditarOpen, setModalEditarOpen] = useState<boolean>(false)
  const [empleadoEditando, setEmpleadoEditando] = useState<Empleado | null>(null)
  const [editNombre, setEditNombre] = useState<string>('')
  const [editRole, setEditRole] = useState<RolEmpleado>('mesero')
  const [guardandoEditar, setGuardandoEditar] = useState<boolean>(false)
  const [modalEditarError, setModalEditarError] = useState<string | null>(null)

  // Modal 3: Restablecer contraseña
  const [modalPasswordOpen, setModalPasswordOpen] = useState<boolean>(false)
  const [empleadoPassword, setEmpleadoPassword] = useState<Empleado | null>(null)
  const [nuevaPassword, setNuevaPassword] = useState<string>('')
  const [confirmarPassword, setConfirmarPassword] = useState<string>('')
  const [guardandoPassword, setGuardandoPassword] = useState<boolean>(false)
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null)

  // Estado para activar/desactivar acceso
  const [procesandoToggleId, setProcesandoToggleId] = useState<string | null>(null)

  // Cargar lista de empleados mediante la RPC segura listar_empleados_admin
  const cargarEmpleados = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('listar_empleados_admin')
      if (error) throw error

      if (Array.isArray(data)) {
        setEmpleados(
          data.map((emp: Empleado) => ({
            ...emp,
            activo: emp.activo !== false,
          }))
        )
      } else {
        setEmpleados([])
      }
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cargar la lista de empleados')
      console.error('Error al cargar personal:', msg)
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (role === 'admin') {
      void cargarEmpleados()
    } else {
      setLoading(false)
    }
  }, [cargarEmpleados, role])

  // Helper centralizado para invocar la Edge Function 'gestionar-empleado'
  const invocarGestionEmpleado = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('gestionar-empleado', {
      body,
    })

    if (error) {
      throw new Error(await mensajeDeEdgeFunction(error, 'No se pudo completar la operación'))
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resData = data as any
    if (resData?.error) {
      throw new Error(resData.error)
    }
    return resData
  }

  // 1. Crear empleado
  const handleAbrirModalCrear = () => {
    setNombre('')
    setEmail('')
    setPassword('')
    setEmpleadoRole('mesero')
    setModalCrearError(null)
    setModalCrearOpen(true)
  }

  const handleGuardarNuevoEmpleado = async (e: React.FormEvent) => {
    e.preventDefault()
    setModalCrearError(null)

    const nombreLimpio = nombre.trim()
    const emailLimpio = email.trim().toLowerCase()

    if (!nombreLimpio) {
      setModalCrearError('El nombre es obligatorio.')
      return
    }
    if (!emailLimpio || !emailLimpio.includes('@')) {
      setModalCrearError('Por favor ingresa un correo electrónico válido.')
      return
    }
    if (!password || password.length < 6) {
      setModalCrearError('La contraseña debe tener mínimo 6 caracteres.')
      return
    }

    setGuardandoCrear(true)
    try {
      await invocarGestionEmpleado({
        action: 'create',
        email: emailLimpio,
        password,
        role: empleadoRole,
        nombre: nombreLimpio,
      })

      setSuccessMsg(`✅ Empleado "${nombreLimpio}" creado exitosamente con rol de ${empleadoRole}.`)
      setModalCrearOpen(false)
      await cargarEmpleados()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al registrar el empleado')
      setModalCrearError(msg)
    } finally {
      setGuardandoCrear(false)
    }
  }

  // 2. Editar nombre y rol
  const handleAbrirModalEditar = (emp: Empleado) => {
    setEmpleadoEditando(emp)
    setEditNombre(emp.nombre || '')
    const rolActual = (emp.role || 'mesero').toLowerCase()
    setEditRole(
      rolActual === 'admin' || rolActual === 'cajero' || rolActual === 'mesero'
        ? rolActual
        : 'mesero'
    )
    setModalEditarError(null)
    setModalEditarOpen(true)
  }

  const handleGuardarEdicion = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!empleadoEditando) return
    setModalEditarError(null)

    const nombreLimpio = editNombre.trim()
    if (!nombreLimpio) {
      setModalEditarError('El nombre no puede quedar vacío.')
      return
    }
    if (empleadoEditando.id === user?.id && editRole !== 'admin') {
      setModalEditarError('No puedes quitarte a ti mismo el rol de administrador.')
      return
    }

    setGuardandoEditar(true)
    try {
      await invocarGestionEmpleado({
        action: 'update',
        user_id: empleadoEditando.id,
        nombre: nombreLimpio,
        role: editRole,
      })

      setSuccessMsg(`✅ Datos y rol de "${nombreLimpio}" actualizados a ${editRole}.`)
      setModalEditarOpen(false)
      setEmpleadoEditando(null)
      await cargarEmpleados()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo actualizar el empleado')
      setModalEditarError(msg)
    } finally {
      setGuardandoEditar(false)
    }
  }

  // 3. Restablecer contraseña
  const handleAbrirModalPassword = (emp: Empleado) => {
    setEmpleadoPassword(emp)
    setNuevaPassword('')
    setConfirmarPassword('')
    setModalPasswordError(null)
    setModalPasswordOpen(true)
  }

  const handleGuardarPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!empleadoPassword) return
    setModalPasswordError(null)

    if (nuevaPassword.length < 6) {
      setModalPasswordError('La nueva contraseña debe tener al menos 6 caracteres.')
      return
    }
    if (nuevaPassword !== confirmarPassword) {
      setModalPasswordError('Las contraseñas ingresadas no coinciden.')
      return
    }

    setGuardandoPassword(true)
    try {
      await invocarGestionEmpleado({
        action: 'reset_password',
        user_id: empleadoPassword.id,
        password: nuevaPassword,
      })

      setSuccessMsg(
        `✅ Contraseña actualizada para "${empleadoPassword.nombre || empleadoPassword.email}".`
      )
      setModalPasswordOpen(false)
      setEmpleadoPassword(null)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo restablecer la contraseña')
      setModalPasswordError(msg)
    } finally {
      setGuardandoPassword(false)
    }
  }

  // 4. Activar / Desactivar (bloquear acceso y revocar sesiones activas)
  const handleToggleActivoEmpleado = async (emp: Empleado) => {
    if (emp.id === user?.id) {
      setErrorMsg('No puedes desactivar tu propia cuenta de administrador.')
      return
    }

    const nuevoEstado = emp.activo === false
    const verbo = nuevoEstado ? 'reactivar' : 'desactivar y bloquear el acceso de'
    if (!confirm(`¿Confirmas que deseas ${verbo} "${emp.nombre || emp.email}"?`)) {
      return
    }

    setProcesandoToggleId(emp.id)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await invocarGestionEmpleado({
        action: 'toggle_active',
        user_id: emp.id,
        activo: nuevoEstado,
      })

      setSuccessMsg(
        nuevoEstado
          ? `✅ Acceso reactivado para "${emp.nombre || emp.email}".`
          : `🚫 Acceso bloqueado y sesiones cerradas para "${emp.nombre || emp.email}".`
      )
      await cargarEmpleados()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cambiar el estado del empleado')
      setErrorMsg(msg)
    } finally {
      setProcesandoToggleId(null)
    }
  }

  // Filtrado en memoria
  const empleadosFiltrados = useMemo(() => {
    return empleados.filter((emp) => {
      const estaActivo = emp.activo !== false
      if (filtroEstado === 'activos' && !estaActivo) return false
      if (filtroEstado === 'inactivos' && estaActivo) return false

      const r = (emp.role || 'mesero').toLowerCase()
      if (filtroRol !== 'todos' && r !== filtroRol) return false

      if (busqueda.trim() !== '') {
        const q = busqueda.toLowerCase().trim()
        const matchNombre = (emp.nombre || '').toLowerCase().includes(q)
        const matchEmail = (emp.email || '').toLowerCase().includes(q)
        if (!matchNombre && !matchEmail) return false
      }
      return true
    })
  }, [empleados, filtroEstado, filtroRol, busqueda])

  const handleExportarPersonalCsv = () => {
    if (empleadosFiltrados.length === 0) return
    downloadCsvReport({
      filename: `personal_restaurante_${getFechaArchivoStamp()}.csv`,
      headers: [
        'Nombre',
        'Correo Electrónico',
        'Rol',
        'Estado',
        'Último Ingreso',
        'Fecha Creación',
      ],
      rows: empleadosFiltrados.map((emp) => [
        emp.nombre || 'Sin nombre',
        emp.email,
        (emp.role || 'mesero').toUpperCase(),
        emp.activo !== false ? 'ACTIVO' : 'BLOQUEADO / BAJA',
        formatFechaCorta(emp.last_sign_in_at),
        formatFechaCorta(emp.created_at),
      ]),
    })
  }

  // Control de acceso: solo visible para rol admin
  if (role && role !== 'admin') {
    return (
      <div className="w-full max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-6 sm:p-8 shadow-xl">
          <span className="text-4xl block mb-3">🚫</span>
          <h2 className="text-xl font-black text-white">Acceso Restringido</h2>
          <p className="text-sm text-slate-400 mt-2">
            El módulo de Gestión de Personal solo está disponible para usuarios con rol de administrador.
          </p>
        </div>
      </div>
    )
  }

  const totalActivos = empleados.filter((e) => e.activo !== false).length
  const totalInactivos = empleados.length - totalActivos

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-6 text-left flex flex-col gap-6">
      {/* Mensajes de alerta generales */}
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-950/90 border border-red-600/60 text-red-100 text-sm font-semibold flex items-start justify-between shadow-lg"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl">🚨</span>
            <p>{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-300 hover:text-white text-lg font-bold ml-4"
          >
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-950/90 border border-emerald-600/60 text-emerald-100 text-sm font-semibold flex items-center justify-between shadow-lg animate-in fade-in"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl">✅</span>
            <p>{successMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-300 hover:text-white text-lg font-bold ml-4"
          >
            ✕
          </button>
        </div>
      )}

      {/* Encabezado y Acciones */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2">
            <span>👥</span> Gestión de Personal
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Altas, cambio de rol, restablecimiento de contraseñas y bloqueo inmediato de acceso
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => void cargarEmpleados()}
            disabled={loading}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition-all cursor-pointer"
          >
            🔄 Actualizar
          </button>

          {empleadosFiltrados.length > 0 && (
            <button
              type="button"
              onClick={handleExportarPersonalCsv}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-bold border border-slate-700 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>📥</span>
              <span>Exportar CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleAbrirModalCrear}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-sm shadow-lg shadow-blue-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>➕</span>
            <span>Nuevo Empleado</span>
          </button>
        </div>
      </div>

      {/* Filtros y Buscador */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-slate-800/60 p-3.5 rounded-2xl border border-slate-700/80">
        <div className="relative flex-1">
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 text-sm">
            🔍
          </span>
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar empleado por nombre o correo..."
            className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filtroRol}
            onChange={(e) => setFiltroRol(e.target.value as 'todos' | RolEmpleado)}
            className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="todos">Todos los roles</option>
            <option value="admin">👑 Administradores</option>
            <option value="cajero">💰 Cajeros</option>
            <option value="mesero">🍽️ Meseros</option>
          </select>

          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-700">
            <button
              type="button"
              onClick={() => setFiltroEstado('todos')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                filtroEstado === 'todos' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Todos ({empleados.length})
            </button>
            <button
              type="button"
              onClick={() => setFiltroEstado('activos')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                filtroEstado === 'activos'
                  ? 'bg-emerald-600 text-white'
                  : 'text-emerald-400 hover:text-white'
              }`}
            >
              Activos ({totalActivos})
            </button>
            <button
              type="button"
              onClick={() => setFiltroEstado('inactivos')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                filtroEstado === 'inactivos'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Bajas ({totalInactivos})
            </button>
          </div>
        </div>
      </div>

      {/* Tabla de Empleados */}
      {loading ? (
        <div className="py-20 text-center">
          <div className="w-10 h-10 border-4 border-slate-700 border-t-blue-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-slate-400 text-sm">Cargando personal registrado...</p>
        </div>
      ) : empleadosFiltrados.length === 0 ? (
        <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-10 text-center shadow-xl">
          <span className="text-5xl block mb-3">🧑‍🍳</span>
          <h3 className="text-lg font-black text-white">No se encontraron empleados</h3>
          <p className="text-slate-400 text-sm max-w-md mx-auto mt-1 mb-6">
            No hay empleados que coincidan con el filtro seleccionado o aún no has creado cuentas adicionales.
          </p>
          <button
            type="button"
            onClick={handleAbrirModalCrear}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-sm shadow-md transition-all inline-flex items-center gap-2"
          >
            <span>➕</span>
            <span>Registrar empleado</span>
          </button>
        </div>
      ) : (
        <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-200">
              <thead className="bg-slate-900/60 text-xs uppercase tracking-wider text-slate-400 font-bold border-b border-slate-700">
                <tr>
                  <th scope="col" className="px-5 py-3.5">Empleado</th>
                  <th scope="col" className="px-5 py-3.5">Rol de Sistema</th>
                  <th scope="col" className="px-5 py-3.5">Último Ingreso</th>
                  <th scope="col" className="px-5 py-3.5 text-center">Estado</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/50">
                {empleadosFiltrados.map((emp) => {
                  const empRole = (emp.role || 'mesero').toLowerCase()
                  const estaActivo = emp.activo !== false
                  const esUsuarioActual = emp.id === user?.id
                  const procesandoEste = procesandoToggleId === emp.id

                  const badgeStyles =
                    empRole === 'admin'
                      ? 'bg-purple-950 text-purple-300 border-purple-700/50'
                      : empRole === 'cajero'
                        ? 'bg-amber-950 text-amber-300 border-amber-700/50'
                        : 'bg-sky-950 text-sky-300 border-sky-700/50'

                  return (
                    <tr
                      key={emp.id}
                      className={`hover:bg-slate-700/30 transition-colors ${
                        !estaActivo ? 'opacity-60 bg-slate-950/30' : ''
                      }`}
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-xs font-black text-slate-200 shrink-0">
                            {(emp.nombre || emp.email || 'U')[0].toUpperCase()}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white">
                                {emp.nombre || 'Sin nombre'}
                              </span>
                              {esUsuarioActual && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-600/20 border border-blue-500/40 text-blue-300 text-[10px] font-black uppercase">
                                  Tú
                                </span>
                              )}
                            </div>
                            <span className="text-slate-400 font-mono text-xs block">
                              {emp.email}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold uppercase tracking-wider border ${badgeStyles}`}
                        >
                          {empRole === 'admin'
                            ? '👑 Administrador'
                            : empRole === 'cajero'
                              ? '💰 Cajero'
                              : '🍽️ Mesero'}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-xs text-slate-400 whitespace-nowrap">
                        {formatFechaCorta(emp.last_sign_in_at)}
                      </td>

                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        {estaActivo ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-950/80 text-emerald-400 border border-emerald-800/50">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            Activo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-950/80 text-rose-300 border border-rose-800/50">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                            Bloqueado / Baja
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => handleAbrirModalEditar(emp)}
                            title="Editar nombre o rol"
                            className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                          >
                            ✏️ Rol / Datos
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAbrirModalPassword(emp)}
                            title="Restablecer contraseña"
                            className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                          >
                            🔑 Contraseña
                          </button>

                          {!esUsuarioActual && (
                            <button
                              type="button"
                              disabled={procesandoEste}
                              onClick={() => void handleToggleActivoEmpleado(emp)}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                                estaActivo
                                  ? 'bg-slate-900 hover:bg-rose-950/80 text-slate-300 hover:text-rose-300 border-slate-700 hover:border-rose-700/60'
                                  : 'bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border-emerald-700/60'
                              }`}
                            >
                              {procesandoEste
                                ? '...'
                                : estaActivo
                                  ? '🚫 Dar de baja'
                                  : '✅ Reactivar'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: CREAR NUEVO EMPLEADO */}
      {/* ========================================================================= */}
      {modalCrearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-3xl p-6 shadow-2xl relative text-left">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <span>➕</span>
                <span>Registrar Nuevo Empleado</span>
              </h3>
              <button
                type="button"
                onClick={() => !guardandoCrear && setModalCrearOpen(false)}
                disabled={guardandoCrear}
                className="text-slate-400 hover:text-white text-xl leading-none font-bold p-1"
              >
                ✕
              </button>
            </div>

            {modalCrearError && (
              <div className="mt-4 p-3 rounded-xl bg-red-950/80 border border-red-600/60 text-red-200 text-xs font-semibold flex items-center gap-2">
                <span>⚠️</span>
                <span>{modalCrearError}</span>
              </div>
            )}

            <form onSubmit={handleGuardarNuevoEmpleado} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Carlos Mendoza"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  disabled={guardandoCrear}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Correo Electrónico *
                </label>
                <input
                  type="email"
                  required
                  placeholder="carlos@restaurante.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={guardandoCrear}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Contraseña (mínimo 6 caracteres) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={guardandoCrear}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Rol del Empleado *
                </label>
                <select
                  value={empleadoRole}
                  onChange={(e) => setEmpleadoRole(e.target.value as RolEmpleado)}
                  disabled={guardandoCrear}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-medium text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="mesero">Mesero (Toma de pedidos y comandas)</option>
                  <option value="cajero">Cajero (Cobro de mesas, venta rápida y caja)</option>
                  <option value="admin">Administrador (Acceso total, inventario y personal)</option>
                </select>
              </div>

              <div className="flex gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalCrearOpen(false)}
                  disabled={guardandoCrear}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoCrear}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-lg"
                >
                  {guardandoCrear ? 'Guardando...' : 'Guardar Empleado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: EDITAR NOMBRE Y ROL DE EMPLEADO */}
      {/* ========================================================================= */}
      {modalEditarOpen && empleadoEditando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-3xl p-6 shadow-2xl relative text-left">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700">
              <div>
                <h3 className="text-lg font-black text-white">✏️ Editar Empleado</h3>
                <p className="text-xs text-slate-400 font-mono">{empleadoEditando.email}</p>
              </div>
              <button
                type="button"
                onClick={() => !guardandoEditar && setModalEditarOpen(false)}
                disabled={guardandoEditar}
                className="text-slate-400 hover:text-white text-xl leading-none font-bold p-1"
              >
                ✕
              </button>
            </div>

            {modalEditarError && (
              <div className="mt-4 p-3 rounded-xl bg-red-950/80 border border-red-600/60 text-red-200 text-xs font-semibold">
                ⚠️ {modalEditarError}
              </div>
            )}

            <form onSubmit={handleGuardarEdicion} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  value={editNombre}
                  onChange={(e) => setEditNombre(e.target.value)}
                  disabled={guardandoEditar}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Rol Asignado *
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as RolEmpleado)}
                  disabled={guardandoEditar || empleadoEditando.id === user?.id}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-medium text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                >
                  <option value="mesero">Mesero</option>
                  <option value="cajero">Cajero</option>
                  <option value="admin">Administrador</option>
                </select>
                {empleadoEditando.id === user?.id && (
                  <span className="text-[11px] text-amber-300 mt-1 block">
                    Por seguridad no puedes degradar tu propio rol de administrador.
                  </span>
                )}
              </div>

              <div className="flex gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalEditarOpen(false)}
                  disabled={guardandoEditar}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoEditar}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-lg"
                >
                  {guardandoEditar ? 'Actualizando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: RESTABLECER CONTRASEÑA */}
      {/* ========================================================================= */}
      {modalPasswordOpen && empleadoPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-3xl p-6 shadow-2xl relative text-left">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700">
              <div>
                <h3 className="text-lg font-black text-white">🔑 Restablecer Contraseña</h3>
                <p className="text-xs text-slate-400">
                  {empleadoPassword.nombre || empleadoPassword.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !guardandoPassword && setModalPasswordOpen(false)}
                disabled={guardandoPassword}
                className="text-slate-400 hover:text-white text-xl leading-none font-bold p-1"
              >
                ✕
              </button>
            </div>

            {modalPasswordError && (
              <div className="mt-4 p-3 rounded-xl bg-red-950/80 border border-red-600/60 text-red-200 text-xs font-semibold">
                ⚠️ {modalPasswordError}
              </div>
            )}

            <form onSubmit={handleGuardarPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Nueva Contraseña (mínimo 6 caracteres) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={nuevaPassword}
                  onChange={(e) => setNuevaPassword(e.target.value)}
                  disabled={guardandoPassword}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Confirmar Nueva Contraseña *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={confirmarPassword}
                  onChange={(e) => setConfirmarPassword(e.target.value)}
                  disabled={guardandoPassword}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalPasswordOpen(false)}
                  disabled={guardandoPassword}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoPassword}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-extrabold text-sm shadow-lg"
                >
                  {guardandoPassword ? 'Guardando...' : 'Cambiar Contraseña'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default Personal
