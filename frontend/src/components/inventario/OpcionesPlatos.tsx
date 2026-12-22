import React, { useCallback, useEffect, useState } from 'react'
import { invalidateMenuCache } from '../../hooks/useMenu'
import { mensajeDeError } from '../../lib/errors'
import { sincronizarOpciones } from '../../lib/opciones'
import { supabase } from '../../lib/supabase'
import type { GrupoOpciones, Producto } from '../../types/database'
import Dialogo from '../ui/Dialogo'
import { avisoError, botonElegido, botonPrincipal, botonSecundario, campo, marcaNota, panel } from '../../lib/estilos'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

type Grupo = GrupoOpciones & { platos: number[] }
type Formulario = Omit<Grupo, 'id' | 'opciones'> & { id: number | null; opciones: string }

const VACIO: Formulario = { id: null, nombre: '', opciones: '', obligatorio: true, multiple: false, activo: true, platos: [] }
const TERMINO: Formulario = { ...VACIO, nombre: 'Término', opciones: 'Medio\n3/4\nBien asado' }

/** El admin crea las preguntas (término, acompañante...) y decide en qué platos aparecen. */
export const OpcionesPlatos: React.FC<{ productos: Producto[]; onCambio: () => void }> = ({ productos, onCambio }) => {
  const [grupos, setGrupos] = useState<Grupo[] | null>(null)
  const [form, setForm] = useState<Formulario | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    const { data, error: err } = await db
      .from('grupos_opciones')
      .select('*, producto_grupos_opciones(producto_id)')
      .order('id')
    if (err) {
      setError(mensajeDeError(err, 'No se pudieron cargar las opciones'))
      setGrupos([])
      return
    }
    setGrupos(
      (data as Array<GrupoOpciones & { producto_grupos_opciones: Array<{ producto_id: number }> }>).map(
        ({ producto_grupos_opciones, ...g }) => ({ ...g, platos: producto_grupos_opciones.map((r) => r.producto_id) })
      )
    )
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar()
  }, [cargar])

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    const opciones = [...new Set(form.opciones.split('\n').map((o) => o.trim()).filter(Boolean))]
    if (opciones.length === 0) {
      setError('Escribe al menos una opción.')
      return
    }
    setGuardando(true)
    setError(null)
    try {
      const fila = {
        nombre: form.nombre.trim(),
        opciones,
        obligatorio: form.obligatorio,
        multiple: form.multiple,
        activo: form.activo,
      }
      const consulta = form.id
        ? db.from('grupos_opciones').update(fila).eq('id', form.id)
        : db.from('grupos_opciones').insert(fila)
      const { data, error: err } = await consulta.select('id').single()
      if (err) throw err.code === '23505' ? new Error(`Ya existe "${fila.nombre}".`) : err
      // Si falla lo que sigue, reintentar edita este grupo en vez de crear otro
      setForm({ ...form, id: data.id })
      await sincronizarOpciones('grupo_id', data.id, form.platos)
      setForm(null)
      invalidateMenuCache()
      onCambio()
      await cargar()
    } catch (err: unknown) {
      setError(mensajeDeError(err, 'No se pudo guardar'))
    } finally {
      setGuardando(false)
    }
  }

  const porCategoria = new Map<string, Producto[]>()
  productos.forEach((p) => {
    const cat = p.categorias?.nombre ?? 'Sin categoría'
    porCategoria.set(cat, [...(porCategoria.get(cat) ?? []), p])
  })

  const alternarPlatos = (ids: number[], marcar: boolean) =>
    setForm((f) => f && { ...f, platos: marcar ? [...new Set([...f.platos, ...ids])] : f.platos.filter((x) => !ids.includes(x)) })

  const casilla = 'w-7 h-7 shrink-0 accent-blue-800'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p>Lo que se le pregunta al mesero al pedir un plato.</p>
        <button type="button" onClick={() => { setError(null); setForm(VACIO) }} className={botonElegido}>
          + Nueva opción
        </button>
      </div>

      {error && !form && <p role="alert" className={avisoError}>⚠ {error}</p>}
      {grupos === null && <p>Cargando...</p>}
      {grupos?.length === 0 && !error && (
        <div className={`${panel} flex flex-col items-center gap-3 p-6 text-center`}>
          <p className="text-nombre font-bold">Todavía no hay opciones</p>
          <button type="button" onClick={() => setForm(TERMINO)} className={botonSecundario}>
            🥩 Crear término de la carne
          </button>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {grupos?.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => { setError(null); setForm({ ...g, opciones: g.opciones.join('\n') }) }}
            className={`${panel} flex min-h-[96px] flex-col gap-2 p-4 text-left ${g.activo ? '' : '!bg-slate-100'}`}
          >
            <span className="flex flex-wrap justify-between gap-2">
              <strong className="text-nombre font-extrabold">{g.nombre}</strong>
              {g.activo ? (
                <span className="text-min">{g.platos.length} plato{g.platos.length === 1 ? '' : 's'}</span>
              ) : (
                <span className="rounded-lg bg-slate-800 px-2 text-min font-bold text-white">Desactivada</span>
              )}
            </span>
            <span><span className={marcaNota}>{g.opciones.join(' · ')}</span></span>
            <span className="text-min">
              {g.obligatorio ? 'Obligatoria' : 'Opcional'}, {g.multiple ? 'varias respuestas' : 'una respuesta'}
            </span>
          </button>
        ))}
      </div>

      {form && (
        <Dialogo
          titulo={form.id ? 'Editar opción' : 'Nueva opción'}
          onCerrar={() => setForm(null)}
          bloqueado={guardando}
          pie={
            <>
              {error && <p role="alert" className={avisoError}>⚠ {error}</p>}
              <button type="submit" form="form-opcion" disabled={guardando} className={botonPrincipal}>{guardando ? 'Guardando...' : 'Guardar'}</button>
            </>
          }
        >
          <form id="form-opcion" onSubmit={(e) => void guardar(e)} className="flex flex-col gap-4">
            <label className="font-bold">
              Nombre
              <input required maxLength={40} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Término" className={`${campo} mt-1 font-normal`} />
            </label>
            <label className="font-bold">
              Respuestas, una por línea
              <textarea required rows={4} value={form.opciones} onChange={(e) => setForm({ ...form, opciones: e.target.value })} placeholder={'Medio\n3/4\nBien asado'} className={`${campo} mt-1 py-2 font-normal`} />
            </label>
            <div className="flex flex-col">
              {(
                [
                  ['obligatorio', 'El mesero debe responderla siempre'],
                  ['multiple', 'Se pueden elegir varias respuestas'],
                  ['activo', 'Activa'],
                ] as const
              ).map(([clave, texto]) => (
                <label key={clave} className="flex items-center gap-3 min-h-[48px]">
                  <input type="checkbox" checked={form[clave]} onChange={(e) => setForm({ ...form, [clave]: e.target.checked })} className={casilla} />
                  {texto}
                </label>
              ))}
            </div>

            <fieldset className="border-t border-slate-300 pt-3">
              <legend className="pr-2 font-bold">Platos que la usan ({form.platos.length})</legend>
              {[...porCategoria].map(([cat, lista]) => {
                const ids = lista.map((p) => p.id)
                const todos = ids.every((id) => form.platos.includes(id))
                return (
                  <div key={cat} className="mb-3">
                    <label className="flex items-center gap-3 min-h-[48px] text-nombre font-extrabold">
                      <input type="checkbox" checked={todos} onChange={() => alternarPlatos(ids, !todos)} className={casilla} />
                      Todos: {cat}
                    </label>
                    {lista.map((p) => (
                      <label key={p.id} className="flex items-center gap-3 min-h-[48px] pl-6">
                        <input type="checkbox" checked={form.platos.includes(p.id)} onChange={(e) => alternarPlatos([p.id], e.target.checked)} className={casilla} />
                        {p.nombre}
                      </label>
                    ))}
                  </div>
                )
              })}
            </fieldset>
          </form>
        </Dialogo>
      )}
    </div>
  )
}

export default OpcionesPlatos
