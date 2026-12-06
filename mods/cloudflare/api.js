// Cloudflare API access for the Cloudflare mod: REST for the account's
// resources, GraphQL for analytics. The token lives in
// ~/.config/herdr-app/cloudflare.json and is never shown.

import { appHome, readTextFile, writeTextFile } from "herdr";

export const CONFIG_PATH = `${appHome()}/cloudflare.json`;
const API = "https://api.cloudflare.com/client/v4";

export async function readConfig() {
  const text = await readTextFile(CONFIG_PATH).catch(() => null);
  if (!text) return null;
  try {
    const cfg = JSON.parse(text);
    return cfg && typeof cfg === "object" ? cfg : null;
  } catch {
    return null;
  }
}

export async function writeConfig(cfg) {
  const previous = await readTextFile(CONFIG_PATH).catch(() => null);
  await writeTextFile(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`, previous);
}

async function get(path, token) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok || !body?.success) throw new Error(body?.errors?.[0]?.message ?? `HTTP ${res.status}`);
  return body.result;
}

async function graphql(query, token) {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (body?.errors?.length) throw new Error(body.errors[0].message);
  return body?.data ?? null;
}

const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
const day = (d) => d.toISOString().slice(0, 10);
const hours = (range) => (range === "24h" ? 24 : range === "30d" ? 720 : 168);

function withTotals(points) {
  const totals = points.reduce(
    (a, p) => ({
      requests: a.requests + p.requests,
      bytes: a.bytes + p.bytes,
      cached: a.cached + p.cached,
      threats: a.threats + p.threats,
    }),
    { requests: 0, bytes: 0, cached: 0, threats: 0 },
  );
  return { points, totals };
}

async function fetchTraffic(zoneId, range, token) {
  if (range === "24h") {
    const to = new Date();
    const from = new Date(to.getTime() - 24 * 3600e3);
    const data = await graphql(
      `query { viewer { zones(filter: {zoneTag: "${zoneId}"}) { httpRequests1hGroups(limit: 25, filter: {datetime_geq: "${iso(from)}", datetime_lt: "${iso(to)}"}) { dimensions { datetime } sum { requests bytes cachedRequests threats } } } } }`,
      token,
    );
    const rows = data?.viewer?.zones?.[0]?.httpRequests1hGroups ?? [];
    return withTotals(
      rows
        .slice()
        .sort((a, b) => a.dimensions.datetime.localeCompare(b.dimensions.datetime))
        .map((r) => ({
          label: r.dimensions.datetime.slice(11, 16),
          requests: r.sum.requests,
          bytes: r.sum.bytes,
          cached: r.sum.cachedRequests,
          threats: r.sum.threats,
        })),
    );
  }
  const days = range === "30d" ? 30 : 7;
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400e3);
  const data = await graphql(
    `query { viewer { zones(filter: {zoneTag: "${zoneId}"}) { httpRequests1dGroups(limit: ${days + 1}, filter: {date_geq: "${day(from)}", date_leq: "${day(to)}"}) { dimensions { date } sum { requests bytes cachedRequests threats } } } } }`,
    token,
  );
  const rows = data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? [];
  return withTotals(
    rows
      .slice()
      .sort((a, b) => a.dimensions.date.localeCompare(b.dimensions.date))
      .map((r) => ({
        label: r.dimensions.date.slice(5),
        requests: r.sum.requests,
        bytes: r.sum.bytes,
        cached: r.sum.cachedRequests,
        threats: r.sum.threats,
      })),
  );
}

async function fetchWorkerStats(accountId, since, token) {
  const data = await graphql(
    `query { viewer { accounts(filter: {accountTag: "${accountId}"}) { workersInvocationsAdaptive(limit: 10000, filter: {datetime_geq: "${iso(since)}"}) { sum { requests errors } dimensions { scriptName } } } } }`,
    token,
  );
  const rows = data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
  const stats = {};
  for (const r of rows) {
    const name = r.dimensions.scriptName;
    const s = stats[name] ?? (stats[name] = { requests: 0, errors: 0 });
    s.requests += r.sum.requests;
    s.errors += r.sum.errors;
  }
  return stats;
}

async function fetchR2Stats(accountId, token) {
  const since = new Date(Date.now() - 24 * 3600e3);
  const data = await graphql(
    `query { viewer { accounts(filter: {accountTag: "${accountId}"}) { r2StorageAdaptiveGroups(limit: 100, filter: {datetime_geq: "${iso(since)}"}) { dimensions { bucketName } max { objectCount metadataSize payloadSize } } } } }`,
    token,
  );
  const rows = data?.viewer?.accounts?.[0]?.r2StorageAdaptiveGroups ?? [];
  const stats = {};
  for (const r of rows) {
    const name = r.dimensions.bucketName;
    const objects = r.max.objectCount ?? 0;
    if (!stats[name] || objects > stats[name].objects)
      stats[name] = { objects, bytes: (r.max.payloadSize ?? 0) + (r.max.metadataSize ?? 0) };
  }
  return stats;
}

async function fetchD1Stats(accountId, since, token) {
  const data = await graphql(
    `query { viewer { accounts(filter: {accountTag: "${accountId}"}) { d1AnalyticsAdaptiveGroups(limit: 10000, filter: {datetime_geq: "${iso(since)}"}) { dimensions { databaseId } sum { readQueries writeQueries rowsRead rowsWritten } } } } }`,
    token,
  );
  const rows = data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups ?? [];
  const stats = {};
  for (const r of rows) {
    const id = r.dimensions.databaseId;
    const s = stats[id] ?? (stats[id] = { reads: 0, writes: 0, rowsRead: 0, rowsWritten: 0 });
    s.reads += r.sum.readQueries;
    s.writes += r.sum.writeQueries;
    s.rowsRead += r.sum.rowsRead;
    s.rowsWritten += r.sum.rowsWritten;
  }
  return stats;
}

// Everything the dashboard shows, in one pass. Each part fails on its own:
// a token without, say, D1 permission still fills the rest.
export async function loadAll(cfg, range) {
  const token = cfg.api_token;
  const errors = [];
  let accountId = cfg.account_id;
  if (!accountId) {
    const accounts = await get("/accounts", token);
    accountId = accounts?.[0]?.id;
    if (!accountId) throw new Error("This token can't see any account");
  }

  const resources = {
    account: () => get(`/accounts/${accountId}`, token),
    subdomain: () => get(`/accounts/${accountId}/workers/subdomain`, token),
    zones: () => get(`/zones?account.id=${accountId}&per_page=50`, token),
    workers: () => get(`/accounts/${accountId}/workers/scripts`, token),
    routes: () => get(`/accounts/${accountId}/workers/routes`, token),
    pages: () => get(`/accounts/${accountId}/pages/projects`, token),
    r2: () => get(`/accounts/${accountId}/r2/buckets`, token),
    d1: () => get(`/accounts/${accountId}/d1/database`, token),
    kv: () => get(`/accounts/${accountId}/storage/kv/namespaces`, token),
    vectorize: () => get(`/accounts/${accountId}/vectorize/v2/indexes`, token),
    queues: () => get(`/accounts/${accountId}/queues`, token),
  };
  const names = Object.keys(resources);
  const settled = await Promise.allSettled(names.map((name) => resources[name]()));
  const out = { accountId, errors };
  names.forEach((name, i) => {
    const result = settled[i];
    if (result.status === "fulfilled") out[name] = result.value;
    else {
      out[name] = ["account", "subdomain"].includes(name) ? null : [];
      errors.push({ section: name, message: String(result.reason?.message ?? result.reason) });
    }
  });
  out.zones = out.zones ?? [];
  out.workers = out.workers ?? [];
  out.routes = out.routes ?? [];
  out.pages = out.pages ?? [];
  out.r2 = out.r2?.buckets ?? [];
  out.d1 = out.d1 ?? [];
  out.kv = out.kv ?? [];
  out.vectorize = out.vectorize ?? [];
  out.queues = out.queues ?? [];

  const zone = out.zones[0];
  const since = new Date(Date.now() - hours(range) * 3600e3);
  const analytics = {
    traffic: () => (zone ? fetchTraffic(zone.id, range, token) : Promise.resolve(null)),
    workerStats: () => fetchWorkerStats(accountId, since, token),
    r2Stats: () => fetchR2Stats(accountId, token),
    d1Stats: () => fetchD1Stats(accountId, since, token),
  };
  const keys = Object.keys(analytics);
  const settledAnalytics = await Promise.allSettled(keys.map((key) => analytics[key]()));
  keys.forEach((key, i) => {
    const result = settledAnalytics[i];
    if (result.status === "fulfilled") out[key] = result.value;
    else {
      out[key] = key === "traffic" ? null : {};
      errors.push({ section: key, message: String(result.reason?.message ?? result.reason) });
    }
  });

  return out;
}

export function fmtNum(n) {
  if (!Number.isFinite(n)) return "–";
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return "–";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function ago(isoDate) {
  if (!isoDate) return "–";
  const seconds = (Date.now() - new Date(isoDate).getTime()) / 1000;
  if (!Number.isFinite(seconds)) return "–";
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
