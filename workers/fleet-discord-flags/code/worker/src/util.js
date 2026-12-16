// Small helpers: America/Detroit timestamps, truncation, flag ids.

export function formatLocal(d, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(d).map((x) => [x.type, x.value])
  );
  return `${p.month}/${p.day}/${p.year} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

export function truncate(str, n) {
  str = str == null ? "" : String(str);
  return str.length > n ? str.slice(0, n - 1) + "…" : str;
}

// FLAG-261208-K3F9 (date in the configured time zone + 4 random characters).
// prefix defaults to "FLAG" (Flag for HR); the Fleet command passes "VFLAG" -> VFLAG-261208-K3F9.
export function makeFlagId(d, timeZone, prefix = "FLAG") {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "2-digit", month: "2-digit", day: "2-digit" })
      .formatToParts(d).map((x) => [x.type, x.value])
  );
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
  return `${prefix}-${p.year}${p.month}${p.day}-${rnd}`;
}
