import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError, mensajeDeEdgeFunction } from '../lib/errors'
import { downloadCsvReport, getFechaArchivoStamp } from '../lib/csvExport'
import {
  avisoAtencion, avisoError, avisoOk, botonElegido, botonOpcion, botonPeligro, botonPeligroLleno,
  botonPrincipal, botonSecundario, campo, panel,
} from '../lib/estilos'
import Dialogo from '../components/ui/Dialogo'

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

const CARGOS: Record<string, string> = { mesero: 'Mesero', cajero: 'Cajero', admin: 'Administrador' }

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

  // Empleado al que se va a dar de baja o reactivar, pendiente de confirmar
  const [porConfirmar, setPorConfirmar] = useState<Empleado | null>(null)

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
      setModalCrearError('Escribe un correo válido.')
      return
    }
    if (!password || password.length < 6) {
      setModalCrearError('La contraseña debe tener mínimo 6 letras o números.')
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

      setSuccessMsg(`${nombreLimpio} quedó como ${CARGOS[empleadoRole].toLowerCase()}.`)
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
      setModalEditarError('No puedes quitarte el cargo de administrador.')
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

      setSuccessMsg(`Guardado: ${nombreLimpio}, ${CARGOS[editRole].toLowerCase()}.`)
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
      setModalPasswordError('La contraseña debe tener mínimo 6 letras o números.')
      return
    }
    if (nuevaPassword !== confirmarPassword) {
      setModalPasswordError('Las dos contraseñas no son iguales.')
      return
    }

    setGuardandoPassword(true)
    try {
      await invocarGestionEmpleado({
        action: 'reset_password',
        user_id: empleadoPassword.id,
        password: nuevaPassword,
      })

      setSuccessMsg(`Contraseña cambiada: ${empleadoPassword.nombre || empleadoPassword.email}.`)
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
          ? `${emp.nombre || emp.email} puede volver a entrar.`
          : `${emp.nombre || emp.email} quedó de baja.`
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
        <p className={avisoAtencion}>Solo el administrador puede ver el personal.</p>
      </div>
    )
  }

  const totalActivos = empleados.filter((e) => e.activo !== false).length
  const totalInactivos = empleados.length - totalActivos

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 text-left flex flex-col gap-4 text-slate-900">
      {(errorMsg || successMsg) && (
        <div className="fixed inset-x-3 top-3 lg:top-[84px] z-50 mx-auto flex max-w-xl flex-col gap-2">
          {errorMsg && (
            <div role="alert" className={`${avisoError} flex items-center justify-between gap-3 shadow-lg`}>
              <span>⚠ {errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className={botonSecundario}>
                Cerrar
              </button>
            </div>
          )}
          {successMsg && (
            <div role="status" className={`${avisoOk} flex items-center justify-between gap-3 shadow-lg`}>
              <span>✓ {successMsg}</span>
              <button type="button" onClick={() => setSuccessMsg(null)} className={botonSecundario}>
                Cerrar
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-titulo font-extrabold">Personal</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void cargarEmpleados()} disabled={loading} className={botonSecundario}>
            Actualizar
          </button>
          {empleadosFiltrados.length > 0 && (
            <button type="button" onClick={handleExportarPersonalCsv} className={botonSecundario}>
              Descargar en Excel
            </button>
          )}
        </div>
        <button type="button" onClick={handleAbrirModalCrear} className={`${botonElegido} w-full sm:w-auto`}>
          + Nuevo empleado
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar por nombre o correo" placeholder="Buscar por nombre o correo" className={campo} />
          <select aria-label="Cargo" value={filtroRol} onChange={(e) => setFiltroRol(e.target.value as 'todos' | RolEmpleado)} className={`${campo} sm:!w-64`}>
            <option value="todos">Todos los cargos</option>
            <option value="admin">Administradores</option>
            <option value="cajero">Cajeros</option>
            <option value="mesero">Meseros</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['todos', 'Todos', empleados.length],
              ['activos', 'Activos', totalActivos],
              ['inactivos', 'De baja', totalInactivos],
            ] as const
          ).map(([valor, texto, cuantos]) => (
            <button key={valor} type="button" aria-pressed={filtroEstado === valor} onClick={() => setFiltroEstado(valor)} className={botonOpcion(filtroEstado === valor)}>
              {texto} ({cuantos})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="py-16 text-center text-nombre font-bold">Cargando el personal...</p>
      ) : empleadosFiltrados.length === 0 ? (
        <p className={`${panel} py-12 px-4 text-center text-nombre font-bold`}>No hay empleados con ese filtro.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {empleadosFiltrados.map((emp) => {
            const empRole = (emp.role || 'mesero').toLowerCase()
            const estaActivo = emp.activo !== false
            const esUsuarioActual = emp.id === user?.id
            const procesandoEste = procesandoToggleId === emp.id

            return (
              <li key={emp.id} className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 ${estaActivo ? 'border-slate-300 bg-white' : 'border-slate-500 bg-slate-200'}`}>
                <div className="flex flex-col items-start gap-2">
                  <p className="break-words text-nombre font-extrabold">
                    {emp.nombre || 'Sin nombre'}
                    {esUsuarioActual && ' (tú)'}
                  </p>
                  <p className="break-all text-cuerpo">{emp.email}</p>
                  <p className="flex flex-wrap gap-2 text-min font-bold">
                    <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-white">{CARGOS[empRole] ?? 'Mesero'}</span>
                    {estaActivo ? (
                      <span className="rounded-lg bg-emerald-200 px-2 py-0.5 text-emerald-950">✓ Activo</span>
                    ) : (
                      <span className="rounded-lg bg-red-800 px-2 py-0.5 text-white">✕ De baja</span>
                    )}
                  </p>
                  <p className="text-min">Último ingreso: {formatFechaCorta(emp.last_sign_in_at)}</p>
                </div>

                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => handleAbrirModalEditar(emp)} className={botonSecundario}>
                      Editar
                    </button>
                    <button type="button" onClick={() => handleAbrirModalPassword(emp)} className={botonSecundario}>
                      Contraseña
                    </button>
                  </div>
                  {!esUsuarioActual && (
                    <button type="button" disabled={procesandoEste} onClick={() => setPorConfirmar(emp)} className={estaActivo ? botonPeligro : botonSecundario}>
                      {procesandoEste ? 'Guardando...' : estaActivo ? '✕ Dar de baja' : 'Reactivar'}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {porConfirmar && (
        <Dialogo
          peligro={porConfirmar.activo !== false}
          titulo={porConfirmar.activo !== false ? '¿Dar de baja?' : '¿Reactivar?'}
          onCerrar={() => setPorConfirmar(null)}
          pie={
            <>
              <button type="button" onClick={() => setPorConfirmar(null)} className={botonSecundario}>
                No, volver
              </button>
              <button
                type="button"
                onClick={() => {
                  const emp = porConfirmar
                  setPorConfirmar(null)
                  void handleToggleActivoEmpleado(emp)
                }}
                className={porConfirmar.activo !== false ? botonPeligroLleno : botonPrincipal}
              >
                {porConfirmar.activo !== false ? 'Sí, dar de baja' : 'Sí, reactivar'}
              </button>
            </>
          }
        >
          <p className="break-words text-nombre font-bold">{porConfirmar.nombre || porConfirmar.email}</p>
          <p className="text-cuerpo">{porConfirmar.activo !== false ? 'No podrá entrar al sistema y se le cierra la sesión.' : 'Podrá volver a entrar al sistema.'}</p>
        </Dialogo>
      )}

      {modalCrearOpen && (
        <Dialogo
          titulo="Nuevo empleado"
          bloqueado={guardandoCrear}
          onCerrar={() => setModalCrearOpen(false)}
          pie={
            <>
              {modalCrearError && <p role="alert" className={avisoError}>{modalCrearError}</p>}
              <button type="submit" form="form-crear-empleado" disabled={guardandoCrear} className={botonPrincipal}>
                {guardandoCrear ? 'Guardando...' : 'Crear empleado'}
              </button>
            </>
          }
        >
          <form id="form-crear-empleado" onSubmit={handleGuardarNuevoEmpleado} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Nombre
              <input type="text" required value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={guardandoCrear} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Correo
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={guardandoCrear} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Contraseña (mínimo 6)
              <input type="password" required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={guardandoCrear} className={campo} />
            </label>
            <SelectorCargo valor={empleadoRole} onElegir={setEmpleadoRole} disabled={guardandoCrear} />
          </form>
        </Dialogo>
      )}

      {modalEditarOpen && empleadoEditando && (
        <Dialogo
          titulo="Editar empleado"
          bloqueado={guardandoEditar}
          onCerrar={() => setModalEditarOpen(false)}
          pie={
            <>
              {modalEditarError && <p role="alert" className={avisoError}>{modalEditarError}</p>}
              <button type="submit" form="form-editar-empleado" disabled={guardandoEditar} className={botonPrincipal}>
                {guardandoEditar ? 'Guardando...' : 'Guardar'}
              </button>
            </>
          }
        >
          <p className="break-all text-cuerpo">{empleadoEditando.email}</p>
          <form id="form-editar-empleado" onSubmit={handleGuardarEdicion} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Nombre
              <input type="text" required value={editNombre} onChange={(e) => setEditNombre(e.target.value)} disabled={guardandoEditar} className={campo} />
            </label>
            <SelectorCargo valor={editRole} onElegir={setEditRole} disabled={guardandoEditar || empleadoEditando.id === user?.id} />
            {empleadoEditando.id === user?.id && <p className={avisoAtencion}>No puedes quitarte el cargo de administrador.</p>}
          </form>
        </Dialogo>
      )}

      {modalPasswordOpen && empleadoPassword && (
        <Dialogo
          titulo="Cambiar contraseña"
          bloqueado={guardandoPassword}
          onCerrar={() => setModalPasswordOpen(false)}
          pie={
            <>
              {modalPasswordError && <p role="alert" className={avisoError}>{modalPasswordError}</p>}
              <button type="submit" form="form-clave-empleado" disabled={guardandoPassword} className={botonPrincipal}>
                {guardandoPassword ? 'Guardando...' : 'Cambiar contraseña'}
              </button>
            </>
          }
        >
          <p className="break-words text-nombre font-bold">{empleadoPassword.nombre || empleadoPassword.email}</p>
          <form id="form-clave-empleado" onSubmit={handleGuardarPassword} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Contraseña nueva (mínimo 6)
              <input type="password" required minLength={6} autoComplete="new-password" value={nuevaPassword} onChange={(e) => setNuevaPassword(e.target.value)} disabled={guardandoPassword} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Repite la contraseña
              <input type="password" required minLength={6} autoComplete="new-password" value={confirmarPassword} onChange={(e) => setConfirmarPassword(e.target.value)} disabled={guardandoPassword} className={campo} />
            </label>
          </form>
        </Dialogo>
      )}
    </div>
  )
}

const SelectorCargo: React.FC<{ valor: RolEmpleado; onElegir: (rol: RolEmpleado) => void; disabled: boolean }> = ({ valor, onElegir, disabled }) => (
  <fieldset className="flex flex-col gap-2">
    <legend className="mb-2 text-cuerpo font-bold">Cargo</legend>
    {(
      [
        ['mesero', 'toma pedidos'],
        ['cajero', 'cobra y maneja la caja'],
        ['admin', 've y cambia todo'],
      ] as const
    ).map(([rol, hace]) => (
      <button key={rol} type="button" aria-pressed={valor === rol} disabled={disabled} onClick={() => onElegir(rol)} className={`${botonOpcion(valor === rol)} !justify-start !text-left disabled:opacity-100 ${disabled && valor !== rol ? '!border-slate-200 !bg-slate-200 !text-slate-700' : ''}`}>
        <span>
          {valor === rol ? '✓ ' : ''}
          {CARGOS[rol]}
          <span className="font-normal">: {hace}</span>
        </span>
      </button>
    ))}
  </fieldset>
)

export default Personal
