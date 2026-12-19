import { useEffect, useMemo, useState } from 'react'
import { SHEETS } from '../../config/endpoints'
import { STATIONS, type StationId } from '../../config/stations'
import { btn, btnPrimary, EmptyState, Note } from '../../components/ui'
import { fetchSheetObjects } from '../../lib/gviz'
import { clock, dayIn, shortDate } from '../../lib/time'
import { fleetFromRows, TYPE_NAME, type VaFleetVan, type VaHistory, type VanType } from '../van-affinity/engine'
import { CortexBookmark } from './CortexBookmark'
import { nightPractice, openPractice } from './practice'
import { buildNightRoster, cortexList, cortexPayload, extraDrivers, KIND_LABEL, NO_VAN, nameKey, type PickType, type RosterInputs, type RosterPicks } from './roster'

interface Loaded { inp: RosterInputs; fleet: VaFleetVan[]; history: VaHistory[]; lifetime: Record<string, number> | null; at: number }

const picksKey = (st: string, day: string) => `brdzBoard:roster:${st}:${day}`
function readPicks(st: string, day: string): RosterPicks {
  try { const v = JSON.parse(localStorage.getItem(picksKey(st, day)) || 'null') as RosterPicks | null; if (v && v.type && v.van) return v } catch { /* ignore */ }
  return { type: {}, van: {} }
}

function unpack(row: Record<string, string>): RosterInputs | null {
  const parts = Number(row.parts) || 1
  let s = ''
  for (let i = 1; i <= parts; i++) s += row[`json${i}`] || ''
  try { return JSON.parse(s) as RosterInputs } catch { return null }
}

async function loadNight(station: StationId): Promise<Loaded> {
  const today = dayIn(Date.now(), STATIONS[station].tz)
  const [rows, fleetRows, histRows, ltRows] = await Promise.all([
    fetchSheetObjects(SHEETS.lateRts, 'RosterInputs', { mustHave: 'tomorrowdate' }),
    fetchSheetObjects(SHEETS.vanAffinity, 'Fleet', { mustHave: 'vin4' }),
    fetchSheetObjects(SHEETS.vanAffinity, 'VanHistory', { mustHave: 'vin4' }),
    fetchSheetObjects(SHEETS.lateRts, 'LifetimeRoutes', { mustHave: 'lifetime_routes' }).catch(() => null),
  ])
  const mine = rows.filter((r) => String(r.station).toUpperCase() === station && String(r.status).toLowerCase() === 'ok' && (r.tomorrowdate || '') > today)
    .sort((a, b) => (b.tomorrowdate || '').localeCompare(a.tomorrowdate || '') || (Number(b.compiledat) || 0) - (Number(a.compiledat) || 0))
  const inp = mine.length ? unpack(mine[0]) : null
  if (!inp) throw new Error('NO_INPUTS')
  const history = histRows.filter((r) => String(r.station).toUpperCase() === station).map((r) => ({ date: r.date ?? '', tid: r.transporter_id ?? '', name: r.driver_name ?? '', vin4: r.vin4 ?? '' }))
  let lifetime: Record<string, number> | null = null
  if (ltRows && ltRows.length) {
    lifetime = {}
    for (const r of ltRows) if (!r.station || String(r.station).toUpperCase() === station) { const n = Number(r.lifetime_routes); if (!Number.isFinite(n)) continue; if (r.driver_name) lifetime[nameKey(r.driver_name)] = n; if (r.transporter_id) lifetime['tid:' + String(r.transporter_id).toUpperCase()] = n }
  }
  return { inp, fleet: fleetFromRows(fleetRows, station), history, lifetime, at: Date.now() }
}

const TYPE_PICKS: PickType[] = ['EDV', 'XL', 'L', 'CDV', 'Sweeper', 'Not needed']

export function NightRoster({ station }: { station: StationId }) {
  const cfg = STATIONS[station]
  const [data, setData] = useState<Loaded | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ title: string; detail?: string; bad?: boolean } | null>(null)
  const [picks, setPicks] = useState<RosterPicks>({ type: {}, van: {} })
  const [copied, setCopied] = useState(false)
  const [approved, setApproved] = useState(0)

  useEffect(() => { setData(null); setMsg(null) }, [station])

  async function load() {
    setBusy(true); setMsg(null)
    try {
      const d = await loadNight(station)
      setData(d)
      setPicks(readPicks(station, d.inp.tomorrowDate))
    } catch (e) {
      const t = e instanceof Error ? e.message : String(e)
      setMsg(t === 'NO_INPUTS'
        ? { title: "Tomorrow's schedule isn't loaded yet.", detail: 'It is read from Cortex in the evening after Amazon sends the route count (about 5:30 PM). Try again after that.' }
        : { title: 'Could not read the data.', detail: t, bad: true })
    } finally { setBusy(false) }
  }

  function save(next: RosterPicks) { setPicks(next); if (data) try { localStorage.setItem(picksKey(station, data.inp.tomorrowDate), JSON.stringify(next)) } catch { /* ignore */ } }
  function pickType(name: string, v: string) { const t = { ...picks.type }; if (v) t[name] = v as PickType; else delete t[name]; save({ ...picks, type: t }) }
  function pickVan(name: string, v: string) { const m = { ...picks.van }; if (v) m[name] = v; else delete m[name]; save({ ...picks, van: m }) }

  const roster = useMemo(() => (data ? buildNightRoster(data.inp, { fleet: data.fleet, history: data.history, lifetime: data.lifetime, picks }) : null), [data, picks])
  const byVin = useMemo(() => Object.fromEntries((data?.fleet ?? []).map((v) => [v.vin4, v])), [data])
  const vanLabel = (vin4: string) => { const v = byVin[vin4]; return v ? `${v.vanNo ? `#${v.vanNo} ` : ''}${v.name}` : vin4 }

  const th = 'whitespace-nowrap border-b border-[var(--br-line)] bg-[#fafafa] px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-[var(--br-muted)]'
  return (
    <section className="mb-5 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-extrabold">Step 1 · Tomorrow's roster{data ? ` · ${shortDate(data.inp.tomorrowDate)}` : ''}</h3>
        <div className="flex gap-2">
          {data && (Object.keys(picks.type).length || Object.keys(picks.van).length) ? <button type="button" className={btn} onClick={() => save({ type: {}, van: {} })}>Clear my changes</button> : null}
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => { void load() }}>{busy ? 'Reading…' : data ? '↻ Reload' : '▶ Build tomorrow\'s roster'}</button>
        </div>
      </div>
      <p className="mb-2 text-[13px] text-[var(--br-muted)]">Nursery drivers first (on a regular gas block: Cortex turns it into a Nursery route at 7:00 PM), then drivers under 30 lifetime routes, then everyone else on EDV or gas by how they finish against plan in each. Each driver gets their most-driven van of that route type. Change any type or van; your changes stay in this browser for that day. Nothing goes to Cortex until you approve: then the BRDZ Roster bookmark fills Edit Route Assignments for you to check and save by 7:00 PM.</p>
      <CortexBookmark />
      {data ? <p className="mb-2 text-[13px]"><button type="button" className={btn} onClick={() => openPractice(nightPractice(data.inp, data.fleet))}>Practice: open a practice Cortex page</button> <span className="text-[var(--br-muted)]">A copy of Edit Route Assignments with tomorrow's empty blocks. Run the bookmark there; nothing reaches Amazon.</span></p> : null}
      {msg ? <EmptyState title={msg.title} detail={msg.detail} bad={msg.bad} /> : null}
      {data && roster ? (
        <>
          <p className="mb-2 text-[12px] text-[var(--br-muted)]">Cortex schedule read {clock(data.inp.compiledAt, cfg.tz)} {cfg.zone} · {data.inp.drivers.length} scheduled · {data.inp.countsSource || ''}</p>
          {roster.shortages.map((s) => (
            <Note key={s.type} kind="bad">{`Not enough ${TYPE_NAME[s.type as VanType] ?? s.type} vans: ${s.routes} routes, ${s.vans} usable vans${s.lastResort ? ` plus ${s.lastResort} Last Resort` : ''}.${s.short > 0 ? ` Short by ${s.short}.` : ' Last Resort vans needed.'}`}</Note>
          ))}
          {roster.warn.map((w) => <Note key={w} kind="warn">{w}</Note>)}
          <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2 text-sm">
            {['EDV', 'XL', 'L', 'CDV'].map((t) => {
              const n = roster.rows.filter((r) => r.kind === t).length
              return <div key={t} className={`rounded-[10px] border p-2 ${roster.overByType[t] ? 'border-[var(--br-bad)] bg-[var(--br-bad-bg)]' : 'border-[var(--br-line)]'}`}><div className="text-xs font-bold uppercase text-[var(--br-muted)]">{TYPE_NAME[t as VanType]}</div><div className="text-lg font-extrabold">{n} / {roster.needByType[t]}</div><div className="text-[11px] text-[var(--br-muted)]">drivers / routes · {roster.usableByType[t].ok} vans</div></div>
            })}
            <div className="rounded-[10px] border border-[var(--br-line)] p-2"><div className="text-xs font-bold uppercase text-[var(--br-muted)]">Nursery drivers</div><div className="text-lg font-extrabold">{roster.rows.filter((r) => r.nursery).length}</div></div>
            <div className="rounded-[10px] border border-[var(--br-line)] p-2"><div className="text-xs font-bold uppercase text-[var(--br-muted)]">Extra drivers</div><div className="text-lg font-extrabold">{extraDrivers(roster).length}</div><div className="text-[11px] text-[var(--br-muted)]">no route tonight · BUD / VTO in the morning</div></div>
          </div>
          <div className="mb-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr>{['Driver', 'Route type', 'Van', 'Finish vs plan (EDV / gas)', 'Why'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {roster.rows.map((r) => {
                  const canPick = !['C0', 'LD', 'ORE Driver', 'ORE Trainer', 'Nursery'].includes(r.kind)
                  const allowed: VanType[] = r.kind === 'Sweeper' ? ['EDV', 'XL', 'L', 'CDV'] : r.kind === 'Nursery' || r.kind === 'ORE Driver' ? ['XL', 'L'] : (['EDV', 'XL', 'L', 'CDV'] as VanType[]).includes(r.kind as VanType) ? [r.kind as VanType] : []
                  return (
                    <tr key={r.name} className="border-b border-[var(--br-line)] align-top last:border-0">
                      <td className="px-2 py-1.5 font-bold">{r.name}
                        <div className="flex flex-wrap gap-1 text-[10.5px] font-bold">
                          {r.nursery ? <span className="rounded bg-[#e0f2fe] px-1">Nursery</span> : null}{r.firstRoute ? <span className="rounded bg-[#fef3c7] px-1">First route (ORE)</span> : null}
                          {r.newDriver ? <span className="rounded bg-[#dcfce7] px-1">{r.lifetime ?? 0} lifetime routes</span> : null}
                          {r.ncns7 ? <span className="rounded bg-[#fee2e2] px-1">NCNS in 7 days</span> : r.callOut7 ? <span className="rounded bg-[#fef3c7] px-1">Call-out in 7 days</span> : null}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        {canPick ? (
                          <select aria-label={`Route type for ${r.name}`} className={`rounded border px-1 py-1 ${r.picked ? 'border-[var(--br-red)]' : 'border-[var(--br-line)]'}`} value={picks.type[r.name] || ''} onChange={(e) => pickType(r.name, e.target.value)}>
                            <option value="">{KIND_LABEL[r.kind]} (suggested)</option>
                            {TYPE_PICKS.map((t) => <option key={t} value={t}>{KIND_LABEL[t]}</option>)}
                          </select>
                        ) : KIND_LABEL[r.kind]}
                      </td>
                      <td className="px-2 py-1.5">
                        {allowed.length ? (
                          <select aria-label={`Van for ${r.name}`} className={`max-w-52 rounded border px-1 py-1 ${picks.van[r.name] ? 'border-[var(--br-red)]' : 'border-[var(--br-line)]'} ${r.vin4 || picks.van[r.name] === NO_VAN ? '' : 'font-bold text-[var(--br-bad)]'}`} value={picks.van[r.name] === NO_VAN ? NO_VAN : r.vin4} onChange={(e) => pickVan(r.name, e.target.value)}>
                            <option value="">{r.vin4 ? 'Suggested van' : 'No van found: pick one'}</option>
                            <option value={NO_VAN}>No van (dispatch decides in Cortex)</option>
                            {data.fleet.filter((v) => allowed.includes(v.type as VanType)).sort((a, b) => (Number(a.vanNo) || 9999) - (Number(b.vanNo) || 9999) || a.name.localeCompare(b.name)).map((v) => (
                              <option key={v.vin4} value={v.vin4} disabled={v.grounded || v.unavailable}>{`${vanLabel(v.vin4)} · ${v.type}${v.grounded ? ' · grounded' : v.unavailable ? ' · not available' : v.lastResort ? ' · Last Resort' : ''}`}</option>
                            ))}
                            {/* No van of the route's type: dispatch may pick any van (Clifford Dec 18 2026). */}
                            {!r.vin4 || !allowed.includes(data.fleet.find((v) => v.vin4 === r.vin4)?.type as VanType) ? (
                              <optgroup label="Other van types">
                                {data.fleet.filter((v) => v.type && !allowed.includes(v.type as VanType)).sort((a, b) => a.type.localeCompare(b.type) || (Number(a.vanNo) || 9999) - (Number(b.vanNo) || 9999) || a.name.localeCompare(b.name)).map((v) => (
                                  <option key={v.vin4} value={v.vin4} disabled={v.grounded || v.unavailable}>{`${vanLabel(v.vin4)} · ${v.type}${v.grounded ? ' · grounded' : v.unavailable ? ' · not available' : v.lastResort ? ' · Last Resort' : ''}`}</option>
                                ))}
                              </optgroup>
                            ) : null}
                          </select>
                        ) : <span className="text-[var(--br-muted)]">—</span>}
                        {r.vanFlag ? <div className="text-[11px] font-bold text-[var(--br-bad)]">{r.vanFlag}</div> : r.vanWhy ? <div className="text-[11px] text-[var(--br-muted)]">{r.vanWhy}</div> : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-[12px]">{r.paceEdv || '—'}<br />{r.paceGas || '—'}</td>
                      <td className="px-2 py-1.5 text-[12px] text-[var(--br-muted)]">{r.why}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {data.inp.notScheduled?.callOut?.length ? <p className="mb-3 text-[12px] text-[var(--br-muted)]">Called out for tomorrow (not rostered): {data.inp.notScheduled.callOut.join(', ')}.</p> : null}
          {extraDrivers(roster).length ? (
            <div className="mb-3 rounded-[10px] border border-[var(--br-line)] p-3 text-[13px]">
              <b>Extra drivers ({extraDrivers(roster).length})</b>: scheduled tomorrow but no route block tonight. BUD / VTO is decided in the morning (Step 2).
              <div className="mt-1">{extraDrivers(roster).map((x) => x.name + (x.kind === 'Unrostered' ? ' (recent call-out)' : '')).join(', ')}</div>
            </div>
          ) : null}
          <h4 className="font-bold">For Edit Route Assignments in Cortex</h4>
          <pre className="mb-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-[10px] border border-[var(--br-line)] bg-[#fafafa] p-3 text-[12.5px]">{cortexList(roster, vanLabel)}</pre>
          <button type="button" className={btn} onClick={() => { void navigator.clipboard.writeText(cortexList(roster, vanLabel)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}>{copied ? 'Copied' : 'Copy the list'}</button>
          <button type="button" className={`${btnPrimary} ml-2`} disabled={Object.keys(roster.overByType).length > 0} title={Object.keys(roster.overByType).length ? 'Fix the van types that have more drivers than work blocks first' : ''} onClick={() => { const p = cortexPayload(roster, station, data.inp.tomorrowDate, (v) => byVin[v]); void navigator.clipboard.writeText(JSON.stringify(p)).then(() => { setApproved(p.rows.length); setTimeout(() => setApproved(0), 4000) }) }}>{approved ? `Approved: ${approved} drivers copied` : 'Approve & copy for Cortex'}</button>
          <p className="mt-1 text-[12px] text-[var(--br-muted)]">Then open Edit Route Assignments in Cortex for tomorrow, click Edit assignments, and press the <b>BRDZ Roster</b> bookmark. It fills each row and colors it green or red. Nothing is saved until you click Save changes in Cortex.</p>
        </>
      ) : null}
    </section>
  )
}
