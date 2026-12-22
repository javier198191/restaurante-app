import React, { useState } from 'react'
import { mensajeDeError } from '../lib/errors'
import { establecerMarca, useMarca, type Marca } from '../lib/marca'
import { avisoError, avisoOk, botonOpcion, botonPeligro, botonPrincipal, botonSecundario, campo, panel } from '../lib/estilos'
import { supabase } from '../lib/supabase'

const COLORES: Array<[string, string]> = [
  ['#2563eb', 'Azul'],
  ['#0f766e', 'Verde mar'],
  ['#15803d', 'Verde'],
  ['#c2410c', 'Naranja'],
  ['#b91c1c', 'Rojo'],
  ['#7e22ce', 'Morado'],
]

/** Reduce el logo para que cargue rápido y quepa en la base de datos. */
async function prepararLogo(archivo: File): Promise<string> {
  const imagen = await createImageBitmap(archivo)
  const escala = Math.min(1, 256 / Math.max(imagen.width, imagen.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(imagen.width * escala))
  lienzo.height = Math.max(1, Math.round(imagen.height * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo leer la imagen')
  ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
  return lienzo.toDataURL('image/png')
}

export const Ajustes: React.FC = () => {
  const marca = useMarca()
  const [form, setForm] = useState<Marca>(marca)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  const elegirLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    try {
      const logo = await prepararLogo(archivo)
      setForm((f) => ({ ...f, logo }))
      setAviso(null)
    } catch {
      setAviso({ ok: false, texto: 'No se pudo leer esa imagen. Usa un archivo PNG o JPG.' })
    }
  }

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    setAviso(null)
    try {
      const nueva: Marca = { ...form, nombre: form.nombre.trim(), datos_ticket: form.datos_ticket?.trim() || null }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('configuracion').update(nueva).eq('id', 1).select('id').single()
      if (error) throw error
      establecerMarca(nueva)
      setAviso({ ok: true, texto: 'Guardado. Los demás equipos lo verán al volver a abrir la app.' })
    } catch (err: unknown) {
      setAviso({ ok: false, texto: mensajeDeError(err, 'No se pudo guardar') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={(e) => void guardar(e)} className="w-full max-w-xl mx-auto px-3 sm:px-6 py-4 flex flex-col gap-4 text-left text-slate-900">
      <h1 className="text-titulo font-extrabold">Tu negocio</h1>

      <div className={`${panel} flex flex-col gap-5 p-4`}>
        <label className="flex flex-col gap-1 text-cuerpo font-bold">
          Nombre
          <input required maxLength={40} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} className={campo} />
        </label>

        <div>
          <p className="mb-2 text-cuerpo font-bold">Logo</p>
          <div className="flex items-center gap-4 flex-wrap">
            {form.logo && <img src={form.logo} alt="Logo actual" className="h-16 max-w-[160px] object-contain" />}
            <label className={`${botonSecundario} cursor-pointer focus-within:outline focus-within:outline-4 focus-within:outline-blue-800`}>
              {form.logo ? 'Cambiar logo' : 'Subir logo'}
              <input type="file" accept="image/*" onChange={(e) => void elegirLogo(e)} className="sr-only" />
            </label>
            {form.logo && (
              <button type="button" onClick={() => setForm({ ...form, logo: null })} className={botonPeligro}>
                Quitar logo
              </button>
            )}
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 text-cuerpo font-bold">Color</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {COLORES.map(([hex, nombre]) => (
              <button key={hex} type="button" aria-label={nombre} aria-pressed={form.color === hex} onClick={() => setForm({ ...form, color: hex })} className={`${botonOpcion(false)} !justify-start !px-2 ${form.color === hex ? '!border-slate-900 !bg-slate-200' : ''}`}>
                <span aria-hidden="true" style={{ backgroundColor: hex }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white">
                  {form.color === hex ? '✓' : ''}
                </span>
                {nombre}
              </button>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-3 text-cuerpo font-bold">
            <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-12 w-16 cursor-pointer rounded-xl border-2 border-slate-500 bg-white p-1" />
            Otro color
          </label>
        </fieldset>

        <label className="flex flex-col gap-1 text-cuerpo font-bold">
          Datos para la cuenta impresa
          <textarea rows={3} maxLength={300} value={form.datos_ticket ?? ''} onChange={(e) => setForm({ ...form, datos_ticket: e.target.value })} placeholder={'NIT\nDirección\nTeléfono'} className={`${campo} py-2 font-normal`} />
        </label>
      </div>

      {aviso && <p role="alert" className={aviso.ok ? avisoOk : avisoError}>{aviso.texto}</p>}
      <button type="submit" disabled={guardando} className={botonPrincipal}>{guardando ? 'Guardando...' : 'Guardar'}</button>
    </form>
  )
}

export default Ajustes
