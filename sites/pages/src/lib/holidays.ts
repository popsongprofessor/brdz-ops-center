/** No-route days shared by DVIC and the EDV map. */
export function noRouteDay(iso: string): string {
  const p = String(iso).split('-')
  const year = Number(p[0])
  const month = Number(p[1])
  const day = Number(p[2])
  if (month === 7 && day === 4) return 'Independence Day'
  if (month === 12 && day === 25) return 'Christmas Day'
  if (month === 12 && day === 26) return 'the day after Christmas'
  if (month === 1 && day === 1) return "New Year's Day"
  if (month === 11) {
    const first = new Date(Date.UTC(year, 10, 1)).getUTCDay()
    if (day === 1 + ((4 - first + 7) % 7) + 21) return 'Thanksgiving Day'
  }
  return ''
}
