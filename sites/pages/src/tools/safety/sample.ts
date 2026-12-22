import { driverMessage } from './messages'
import { addDays, effect, type Data, type Driver, type Hit } from './rules'

/** Made-up drivers and hits for trying the page. Dates are relative to today. */
export function sampleData(today: string): Data {
  const ago = (n: number) => addDays(today, -n)
  const D = (id: string, name: string, station: Driver['station'], firstRoute?: string): Driver => ({ id, name, station, ...(firstRoute ? { firstRoute } : {}) })
  const drivers = [
    D('d1', 'Marcus Fields', 'DII5'), D('d2', 'Tessa Rowan', 'DII5'), D('d3', 'Owen Pratt', 'DII5'), D('d4', 'Lena Castillo', 'DII5'),
    D('d5', 'Jonah Whitlock', 'DII5', ago(12)), D('d6', 'Priya Nolan', 'DII5'), D('d7', 'Caleb Dunmore', 'DII5'),
    D('d8', 'Rosa Winslow', 'DII4'), D('d9', 'Derek Holm', 'DII4'), D('d10', 'Nadia Brooks', 'DII4'), D('d11', 'Eli Sanderson', 'DII4', ago(5)), D('d12', 'Grace Tillman', 'DII4'),
  ]
  let n = 0
  const H = (o: Partial<Hit> & Pick<Hit, 'driverId' | 'type' | 'date' | 'time' | 'status'>): Hit =>
    ({ id: `s${String(++n).padStart(2, '0')}`, station: drivers.find((d) => d.id === o.driverId)!.station, link: '#sample', ...o })
  const done = { status: 'archived', outcome: 'points' } as const
  const hits = [
    H({ driverId: 'd2', type: 'following', date: ago(1), time: '13:42', status: 'new' }),
    H({ driverId: 'd5', trainerId: 'd6', type: 'speeding', date: ago(1), time: '15:20', status: 'new', detail: '38 mph in a 25' }),
    H({ driverId: 'd8', type: 'rolling_stop', date: ago(1), time: '11:58', status: 'new', detail: '4 mph through the stop' }),
    H({ driverId: 'd12', type: 'yellow', date: ago(2), time: '16:07', status: 'new' }),
    H({ driverId: 'd3', type: 'phone', date: ago(4), time: '12:31', status: 'disputed' }),
    H({ driverId: 'd1', type: 'speeding', date: ago(2), time: '14:14', status: 'todo', detail: '51 mph in a 40' }),
    H({ driverId: 'd1', type: 'phone', date: ago(6), time: '13:36', status: 'todo' }),
    H({ driverId: 'd1', type: 'phone', date: ago(5), time: '12:22', status: 'todo' }),
    H({ driverId: 'd12', type: 'speeding', date: ago(5), time: '18:12', status: 'todo', detail: '47 mph in a 35' }),
    H({ driverId: 'd12', type: 'speeding', date: ago(7), time: '14:03', status: 'archived', outcome: 'dismissed', closedOn: ago(1) }),
    H({ driverId: 'd6', type: 'speeding', date: ago(3), time: '15:55', status: 'todo', detail: '44 mph in a 35' }),
    H({ driverId: 'd9', type: 'red', date: ago(2), time: '17:26', status: 'todo' }),
    H({ driverId: 'd10', type: 'stop_6plus', date: ago(3), time: '13:05', status: 'assign', sentOn: ago(1), batchId: 'b1', detail: '9 mph through the stop' }),
    H({ driverId: 'd1', type: 'seatbelt', date: ago(16), time: '12:10', ...done, sentOn: ago(15), closedOn: ago(15) }),
    H({ driverId: 'd7', type: 'phone', date: ago(23), time: '15:48', ...done, sentOn: ago(22), closedOn: ago(22) }),
    H({ driverId: 'd7', type: 'distraction', date: ago(9), time: '10:52', ...done, sentOn: ago(8), closedOn: ago(8) }),
    H({ driverId: 'd4', type: 'speeding', date: ago(55), time: '14:30', ...done, sentOn: ago(54), closedOn: ago(54) }),
    H({ driverId: 'd6', type: 'following', date: ago(97), time: '16:40', ...done, sentOn: ago(96), closedOn: ago(96) }),
    H({ driverId: 'd2', type: 'seatbelt', date: ago(11), time: '11:35', status: 'archived', outcome: 'dismissed', closedOn: ago(9) }),
  ]
  const data: Data = { drivers, hits, sets: [], batches: [{ id: 'b1', driverId: 'd10', sentOn: ago(1), text: '', trainerTexts: [], deferred: true }], owed: [], drafts: {}, deferByDefault: true, sender: 'Wes' }
  for (const h of hits) if (h.outcome === 'points') { const e = effect(data, h); h.told = { before: e.before, after: e.after, shifts: e.shifts } }
  const b1 = hits.filter((h) => h.batchId === 'b1')
  data.batches[0].text = driverMessage({ ...data, batches: [] }, b1, { defer: true })
  return data
}
