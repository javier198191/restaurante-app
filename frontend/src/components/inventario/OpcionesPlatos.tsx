import React, { useCallback, useEffect, useState } from 'react'
import { invalidateMenuCache } from '../../hooks/useMenu'
import { mensajeDeError } from '../../lib/errors'
import { sincronizarOpciones } from '../../lib/opciones'
import { supabase } from '../../lib/supabase'
import type { GrupoOpciones, Producto } from '../../types/database'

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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <p className="text-sm text-slate-300 max-w-xl">
          Preguntas que le salen al mesero al pedir un plato, como el término de la carne. La respuesta se imprime en la comanda.
        </p>
        <button type="button" onClick={() => { setError(null); setForm(VACIO) }} className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-bold">
          + Nueva opción
        </button>
      </div>

      {error && !form && <p role="alert" className="p-3 rounded-xl bg-rose-950 border border-rose-600 text-rose-200 text-sm">{error}</p>}
      {grupos === null && <p className="text-sm text-slate-400">Cargando...</p>}
      {grupos?.length === 0 && !error && (
        <div className="p-6 rounded-2xl bg-slate-800/60 border border-slate-700 text-center">
          <p className="text-slate-200 mb-3">Todavía no hay opciones. Empieza por la más común:</p>
          <button type="button" onClick={() => setForm(TERMINO)} className="min-h-[44px] px-4 rounded-xl bg-slate-700 text-white text-sm font-bold">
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
            className={`p-4 rounded-2xl bg-slate-800 border border-slate-700 hover:border-slate-500 text-left ${g.activo ? '' : 'opacity-60'}`}
          >
            <span className="flex justify-between gap-2">
              <strong className="text-white">{g.nombre}</strong>
              <span className="text-xs text-slate-400">{g.activo ? `${g.platos.length} platos` : 'Desactivada'}</span>
            </span>
            <span className="block text-sm text-slate-300 mt-1">{g.opciones.join(' · ')}</span>
            <span className="block text-xs text-slate-400 mt-1">
              {g.obligatorio ? 'Obligatoria' : 'Opcional'}, {g.multiple ? 'varias respuestas' : 'una respuesta'}
            </span>
          </button>
        ))}
      </div>

      {form && (
        <div role="dialog" aria-modal="true" aria-label="Opción de platos" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3">
          <form onSubmit={(e) => void guardar(e)} className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 flex flex-col gap-4 text-left">
            <h3 className="text-lg font-black text-white">{form.id ? 'Editar opción' : 'Nueva opción'}</h3>
            <label className="text-sm font-bold text-slate-300">
              Nombre
              <input required maxLength={40} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Término" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-base font-normal" />
            </label>
            <label className="text-sm font-bold text-slate-300">
              Respuestas, una por línea
              <textarea required rows={4} value={form.opciones} onChange={(e) => setForm({ ...form, opciones: e.target.value })} placeholder={'Medio\n3/4\nBien asado'} className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-base font-normal" />
            </label>
            <div className="flex flex-col gap-1">
              {(
                [
                  ['obligatorio', 'El mesero debe responderla siempre'],
                  ['multiple', 'Se pueden elegir varias respuestas'],
                  ['activo', 'Activa'],
                ] as const
              ).map(([campo, texto]) => (
                <label key={campo} className="flex items-center gap-3 min-h-[40px] text-sm text-slate-200">
                  <input type="checkbox" checked={form[campo]} onChange={(e) => setForm({ ...form, [campo]: e.target.checked })} className="w-5 h-5" />
                  {texto}
                </label>
              ))}
            </div>

            <fieldset className="shrink-0 border border-slate-700 rounded-xl p-3">
              <legend className="px-1 text-sm font-bold text-slate-300">Platos que la usan ({form.platos.length})</legend>
              <div className="max-h-56 overflow-y-auto">
              {[...porCategoria].map(([cat, lista]) => {
                const ids = lista.map((p) => p.id)
                const todos = ids.every((id) => form.platos.includes(id))
                return (
                  <div key={cat} className="mb-3">
                    <label className="flex items-center gap-3 min-h-[40px] text-sm font-bold text-white">
                      <input type="checkbox" checked={todos} onChange={() => alternarPlatos(ids, !todos)} className="w-5 h-5" />
                      Todos: {cat}
                    </label>
                    {lista.map((p) => (
                      <label key={p.id} className="flex items-center gap-3 min-h-[40px] pl-6 text-sm text-slate-200">
                        <input type="checkbox" checked={form.platos.includes(p.id)} onChange={(e) => alternarPlatos([p.id], e.target.checked)} className="w-5 h-5" />
                        {p.nombre}
                      </label>
                    ))}
                  </div>
                )
              })}
              </div>
            </fieldset>

            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <div className="flex gap-3">
              <button type="button" disabled={guardando} onClick={() => setForm(null)} className="flex-1 min-h-[48px] rounded-xl bg-slate-700 text-slate-100 font-bold">Cancelar</button>
              <button type="submit" disabled={guardando} className="flex-1 min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50">{guardando ? 'Guardando...' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

export default OpcionesPlatos
