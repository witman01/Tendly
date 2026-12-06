import { createClient } from "@libsql/client";
import type { Client, InValue } from "@libsql/client";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { Hex } from "viem";

// An agent id is a random secret that only the parent's browser holds; it is the API credential.
export type AgentRow = { id: string; parent: string; address: string };
export type KeyRow = { public_key: string; agent: string; enc_key: string };
export type AllowanceRow = { rule_id: number; agent: string; parent: string; label: string; session: string; status: "active" | "stopped" };
export type EventRow = { id: number; rule_id: number; at: number; kind: "paid" | "blocked" | "failed" | "created" | "revoked" | "waiting" | "converted"; text: string; tx: string | null };

// Turso when TURSO_DATABASE_URL is set (hosting); otherwise the local file data/tendly.db.
let ready: Promise<Client> | undefined;
function db() {
  return (ready ??= (async () => {
    const env = process.env;
    // Names used by the Turso integration and by hand-made setups.
    // Pasted values often carry spaces or quotes.
    const clean = (v?: string) => v?.trim().replace(/^["']+|["']+$/g, "").trim() || undefined;
    const isUrl = (v?: string) => !!v && /^(libsql|https?|wss?):\/\//.test(v);
    let url = clean(env.TURSO_DATABASE_URL || env.TURSO_URL || env.LIBSQL_URL || (/^libsql:/.test(env.DATABASE_URL ?? "") ? env.DATABASE_URL : undefined));
    let authToken = clean(env.TURSO_AUTH_TOKEN || env.TURSO_TOKEN || env.LIBSQL_AUTH_TOKEN || env.DATABASE_AUTH_TOKEN);
    if (!isUrl(url) && isUrl(authToken)) [url, authToken] = [authToken, url]; // the two values were swapped
    if (!url && env.VERCEL) throw new Error("No database is connected. Add Turso to this Vercel project and set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
    // Checked here so a misplaced token is never echoed back in an error message.
    if (url && !isUrl(url)) throw new Error("TURSO_DATABASE_URL must start with libsql:// (is the token in the URL field?)");
    if (!url) mkdirSync("data", { recursive: true });
    const c = createClient(url ? { url, authToken } : { url: "file:data/tendly.db" });
    // Rule ids restart at 1 on each network's contract, so rows from another network are set aside, not mixed in.
    const network = env.NEXT_PUBLIC_NETWORK === "mainnet" ? "mainnet" : "testnet";
    await c.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
    const was = (await c.execute("SELECT v FROM meta WHERE k = 'network'")).rows[0]?.[0] as string | undefined;
    const old = was ?? "testnet"; // a database from before this check was only ever used on testnet
    if (old !== network) {
      const tables = (await c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r[0]));
      const names = ["agents", "passkeys", "session_keys", "allowances", "events"];
      const moves = names
        .filter((t) => tables.includes(t) && !tables.includes(`${t}_${old}`))
        .map((t) => `ALTER TABLE ${t} RENAME TO ${t}_${old}`);
      // Coming back to a network restores its rows.
      const back = names
        .filter((t) => tables.includes(`${t}_${network}`) && (!tables.includes(t) || moves.includes(`ALTER TABLE ${t} RENAME TO ${t}_${old}`)))
        .map((t) => `ALTER TABLE ${t}_${network} RENAME TO ${t}`);
      await c.batch([...moves, ...back, { sql: "INSERT OR REPLACE INTO meta (k, v) VALUES ('network', ?)", args: [network] }], "write");
    } else if (!was) {
      await c.execute({ sql: "INSERT OR REPLACE INTO meta (k, v) VALUES ('network', ?)", args: [network] });
    }
    await c.batch([
      "CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, parent TEXT, address TEXT)",
      "CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, public_key TEXT)",
      "CREATE TABLE IF NOT EXISTS session_keys (public_key TEXT PRIMARY KEY, agent TEXT, enc_key TEXT)",
      "CREATE TABLE IF NOT EXISTS allowances (rule_id INTEGER PRIMARY KEY, agent TEXT, parent TEXT, label TEXT, session TEXT, status TEXT)",
      "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, rule_id INTEGER, at INTEGER, kind TEXT, text TEXT, tx TEXT)",
    ], "write");
    return c;
  })().catch((e) => { ready = undefined; throw e; })); // a failed connection is retried on the next request
}

/** Rows as plain objects. */
export async function all<T>(sql: string, ...args: InValue[]): Promise<T[]> {
  const r = await (await db()).execute({ sql, args });
  return r.rows.map((row) => Object.fromEntries(r.columns.map((col, i) => [col, row[i]]))) as T[];
}
export const get = async <T>(sql: string, ...args: InValue[]) => (await all<T>(sql, ...args))[0] as T | undefined;
export async function run(sql: string, ...args: InValue[]) {
  const r = await (await db()).execute({ sql, args });
  return { changes: r.rowsAffected };
}

export const logEvent = (ruleId: number, kind: EventRow["kind"], text: string, tx?: string) =>
  run("INSERT INTO events (rule_id, at, kind, text, tx) VALUES (?, ?, ?, ?, ?)", ruleId, Date.now(), kind, text, tx ?? null);

// Session keys are encrypted at rest (AES-256-GCM).
function secret() {
  const s = process.env.AGENT_KEY_SECRET ?? "";
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error("AGENT_KEY_SECRET must be 64 hex characters. Run: npm run setup");
  return Buffer.from(s, "hex");
}
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function decrypt(enc: string) {
  const b = Buffer.from(enc, "base64");
  const d = createDecipheriv("aes-256-gcm", secret(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8") as Hex;
}
