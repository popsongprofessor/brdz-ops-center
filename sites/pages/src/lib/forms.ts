export async function submitGoogleForm(
  url: string,
  entry: Record<string, string>,
  fields: Record<string, string | number | undefined>,
): Promise<void> {
  const body = new URLSearchParams()
  for (const key of Object.keys(entry)) {
    const value = fields[key]
    body.append(`entry.${entry[key]}`, value === undefined ? '' : String(value))
  }
  await fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
}

export function newRequestId(prefix: string): string {
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36)
}
