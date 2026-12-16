// One-time (re-run any time you change a command): registers the message commands "Flag for HR" and "Flag Vehicle Issue".
// This is a bulk PUT: it REPLACES the app's global command list, so both commands must stay in the array below.
// Usage:  DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node scripts/register-command.mjs
// Optional: GUILD_INSTALL=1 also lets a server admin install it into a server (default: user install only).

const appId = process.env.DISCORD_APP_ID;
const token = process.env.DISCORD_BOT_TOKEN;
if (!appId || !token) {
  console.error("Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first (see SETUP.md).");
  process.exit(1);
}

const integration_types = process.env.GUILD_INSTALL === "1" ? [0, 1] : [1]; // 0 = server install, 1 = user install
const contexts = [0, 1, 2]; // 0 = servers, 1 = DM with the app, 2 = other DMs and group DMs

const commands = [
  {
    name: "Flag for HR",
    type: 3, // MESSAGE command: shows under right-click -> Apps (long-press on mobile)
    integration_types,
    contexts,
  },
  {
    name: "Flag Vehicle Issue", // Fleet: lands on the VehicleFlags tab -> Operations Center -> Fleet -> Vehicle Flags
    type: 3,
    integration_types,
    contexts,
  },
];

const res = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
  method: "PUT",
  headers: { Authorization: `Bot ${token}`, "content-type": "application/json" },
  body: JSON.stringify(commands),
});
console.log(res.status, await res.text());
if (!res.ok) process.exit(1);
