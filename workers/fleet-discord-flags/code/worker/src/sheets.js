// Sends a flag to a Google Apps Script web app.
//   Flag for HR        -> "BRDZ HR Tools Data" (HR web app)            env SHEET_WEBAPP_URL + SHEET_SHARED_KEY   (unchanged)
//   Flag Vehicle Issue -> VehicleFlags tab                             env FLEET_WEBAPP_URL + FLEET_SHARED_KEY
// See CONTRACT.md (HR) and CONTRACT-VEHICLE.md (Fleet) for the request/response shapes.

export async function appendFlag(env, flag) {
  if (!env.SHEET_WEBAPP_URL) throw new Error("SHEET_WEBAPP_URL is not set.");
  if (!env.SHEET_SHARED_KEY) throw new Error("SHEET_SHARED_KEY is not set.");
  const res = await fetch(env.SHEET_WEBAPP_URL, {
    method: "POST",
    // text/plain avoids a CORS preflight; Apps Script reads the raw body in e.postData.contents.
    headers: { "content-type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ key: env.SHEET_SHARED_KEY, action: "appendDiscordFlag", tab: "DiscordFlags", flag }),
    redirect: "follow", // Apps Script answers via a redirect to googleusercontent.com
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`HR sheet script didn't answer properly (HTTP ${res.status}). Check the web app is deployed with access "Anyone".`);
  }
  if (!data.ok) throw new Error(`HR sheet: ${data.error || "unknown error"}`);
  return data;
}

// Fleet: same request style as appendFlag, own URL and key, errors worded "Fleet sheet: ...".
export async function appendVehicleFlag(env, flag) {
  if (!env.FLEET_WEBAPP_URL) throw new Error("FLEET_WEBAPP_URL is not set.");
  if (!env.FLEET_SHARED_KEY) throw new Error("FLEET_SHARED_KEY is not set.");
  const res = await fetch(env.FLEET_WEBAPP_URL, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ key: env.FLEET_SHARED_KEY, action: "appendVehicleFlag", tab: "VehicleFlags", flag }),
    redirect: "follow",
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Fleet sheet script didn't answer properly (HTTP ${res.status}). Check the web app is deployed with access "Anyone".`);
  }
  if (!data.ok) throw new Error(`Fleet sheet: ${data.error || "unknown error"}`);
  return data;
}
