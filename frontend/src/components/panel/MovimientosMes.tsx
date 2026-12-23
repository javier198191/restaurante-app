import React, { useEffect, useState } from 'react'
import { mensajeDeError } from '../../lib/errors'
import { formatCOP } from '../../lib/formato'
import { avisoError, botonPrincipal, botonSecundario, campo, dinero, panel } from '../../lib/estilos'
import { cargarResumenMes, descargarReporteMes, mesActual, mesesConMovimientos, nombreMes, resumirMes } from '../../lib/reporteMes'

type Resumen = ReturnType<typeof resumirMes>

const diaCorto = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })

const MovimientosMes: React.FC = () => {
  const [meses, setMeses] = useState<string[]>([])
  const [mes, setMes] = useState('')
  const [cargado, setCargado] = useState<{ mes: string; resumen: Resumen } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [descargando, setDescargando] = useState(false)
  const [verDias, setVerDias] = useState(false)

  useEffect(() => {
    mesesConMovimientos()
      .then((lista) => {
        setMeses(lista)
        // Se abre en el último mes terminado, que es el que se guarda
        setMes(lista[1] ?? lista[0])
      })
      .catch((err: unknown) => setError(mensajeDeError(err, 'No se pudieron cargar los meses')))
  }, [])

  useEffect(() => {
    if (!mes) return
    let vigente = true
    cargarResumenMes(mes)
      .then((resumen) => {
        if (!vigente) return
        setCargado({ mes, resumen })
        setError(null)
      })
      .catch((err: unknown) => {
        if (vigente) setError(mensajeDeError(err, 'No se pudo cargar el mes'))
      })
    return () => {
      vigente = false
    }
  }, [mes])

  const descargar = async () => {
    setDescargando(true)
    setError(null)
    try {
      await descargarReporteMes(mes)
    } catch (err: unknown) {
      setError(mensajeDeError(err, 'No se pudo descargar el Excel'))
    } finally {
      setDescargando(false)
    }
  }

  const resumen = cargado?.mes === mes ? cargado.resumen : null
  const terminado = mes !== '' && mes < mesActual()

  return (
    <section className={`${panel} flex flex-col gap-3 p-4`}>
      <h2 className="text-nombre font-extrabold">Movimientos por mes</h2>

      <select aria-label="Mes" value={mes} onChange={(e) => setMes(e.target.value)} disabled={descargando} className={`${campo} sm:max-w-xs`}>
        {meses.map((m) => (
          <option key={m} value={m}>
            {nombreMes(m)}
            {m === mesActual() ? ' (en curso)' : ''}
          </option>
        ))}
      </select>

      {error && <p role="alert" className={avisoError}>{error}</p>}

      {!resumen ? (
        !error && <p className="py-6 text-center text-cuerpo font-bold">Cargando el mes...</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                ['Ventas', resumen.total.ventas],
                ['Servicio voluntario', resumen.total.servicio],
                ['Otros ingresos', resumen.total.otros],
                ['Egresos', resumen.total.egresos],
              ] as const
            ).map(([titulo, valor]) => (
              <div key={titulo} className="min-w-0 rounded-xl border border-slate-300 p-3">
                <dt className="text-cuerpo font-bold">{titulo}</dt>
                <dd className={`break-words text-nombre font-extrabold ${titulo === 'Egresos' ? '' : dinero}`}>{formatCOP(valor)}</dd>
              </div>
            ))}
          </dl>

          {resumen.dias.length === 0 ? (
            <p className="text-cuerpo font-bold">Este mes no tiene movimientos.</p>
          ) : (
            <>
              <button type="button" aria-expanded={verDias} onClick={() => setVerDias(!verDias)} className={botonSecundario}>
                {verDias ? 'Ocultar el día a día' : 'Ver día por día'}
              </button>
              {verDias && (
                <ul className="divide-y divide-slate-300 tabular-nums">
                  {resumen.dias.map(([dia, d]) => (
                    <li key={dia} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-cuerpo">
                      <strong>{diaCorto(dia)}</strong>
                      <span>
                        Ventas <strong className={dinero}>{formatCOP(d.ventas)}</strong>
                        {d.egresos > 0 && <> · Egresos <strong>{formatCOP(d.egresos)}</strong></>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {terminado ? (
                <button type="button" onClick={() => void descargar()} disabled={descargando} className={botonPrincipal}>
                  {descargando ? 'Preparando el Excel...' : `📥 Descargar ${nombreMes(mes)} en Excel`}
                </button>
              ) : (
                <p className="text-cuerpo">El Excel de este mes se podrá descargar cuando termine.</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

export default MovimientosMes
