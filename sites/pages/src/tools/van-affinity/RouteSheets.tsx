import { useState } from 'react'
import type { StationId } from '../../config/stations'
import { btnPrimary } from '../../components/ui'
import type { VaResult } from './engine'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { VAOverlay as O } from './overlay'

export function RouteSheets({ result, station, date }: { result: VaResult; station: StationId; date: string }) {
  const [status, setStatus] = useState('Drop the route sheets PDF here, or choose a file. The PDF is read in this browser only.')
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)

  async function onFile(file: File) {
    setBusy(true)
    setBad(false)
    setStatus('Reading the PDF…')
    try {
      const [pdfjs, pdfLib] = await Promise.all([import('pdfjs-dist'), import('pdf-lib')])
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
      const bytes = new Uint8Array(await file.arrayBuffer())
      const assignments = O.assignmentsFromRows(result.rows, result.byVin, {})
      const stamped = await O.run({ pdfjsLib: pdfjs, PDFLib: pdfLib }, bytes, assignments, { selected: station, today: date }) as unknown as { stationMismatch?: string; bytes: Uint8Array; fileName: string; summary: string }
      if (stamped.stationMismatch) {
        setStatus(`This PDF is for ${stamped.stationMismatch} but the tool is on ${station}. Nothing was stamped.`)
        setBad(true)
        return
      }
      const copy = stamped.bytes.slice()
      const blob = new Blob([copy.buffer as ArrayBuffer], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = stamped.fileName
      link.click()
      URL.revokeObjectURL(url)
      setStatus(stamped.summary)
      setBad(false)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not stamp the PDF.')
      setBad(true)
    } finally { setBusy(false) }
  }

  return (
    <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <h3 className="font-extrabold">Route sheets with driver, van and VIN</h3>
      <p className="mb-2 text-[13px] text-[var(--br-muted)]">Upload the route sheets PDF and get the same PDF back with each route's driver name, van name and VIN printed in a box on that route's page. It uses the vans in the table below, including any you changed. Nothing is uploaded or saved.</p>
      <label className={`${btnPrimary} ${busy ? 'opacity-60' : ''}`}>
        {busy ? 'Stamping…' : 'Choose the route sheets PDF'}
        <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void onFile(file) }} />
      </label>
      <p className={`mt-2 text-sm ${bad ? 'font-bold text-[var(--br-bad)]' : 'text-[var(--br-muted)]'}`} role="status">{status}</p>
    </section>
  )
}
