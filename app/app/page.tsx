"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, isAddress, zeroAddress } from "viem";
import type { Address, Hex } from "viem";
import { Logo } from "@/components/Logo";
import { ReceiptPrinter } from "@/components/ReceiptPrinter";
import type { ReceiptData } from "@/components/ReceiptPrinter";
import { FREQ_NAMES } from "@/lib/abi";
import { AGENT_ID, AGENT_PAGE, CHAIN_NAME, EXPLORER, IS_MAINNET, TENDLY, TOKENS, tokenByAddress } from "@/lib/config";
import type { Token } from "@/lib/config";
import {
  balances, createParent, createRule, grantKey, isRunning, listRules, readRule, recoverParent, revokeKey, stopRule, topUpFromBrowserWallet, convertUsdtToCngn,
} from "@/lib/parent";
import type { Balance, OnchainRule, Parent } from "@/lib/parent";
import { PERIOD, describeSchedule, formatAmount, nextRun, parseInstruction } from "@/lib/parse";

type Step = "wallet" | "fund" | "verify" | "instruct" | "confirm" | "live";
type Agent = { id: string; address: Address };
type ActivityEvent = {
  id: number; rule_id: number; label?: string; at: number; tx: string | null; text: string;
  kind: "paid" | "blocked" | "failed" | "created" | "revoked" | "waiting" | "converted";
};
type RuleEntry = { id: number; rule: OnchainRule };
// `keyReady` is false when the rule is onchain but the agent's key is not granted yet.
type Live = { ruleId: number; label: string; publicKey?: Hex; keyReady: boolean; text?: string };
// `adult`: confirmed 18+ (typed, or proven with Self). `verified`: has a live Self badge.
// `live` is the allowance on screen; `lives` remembers every allowance set up on this device.
type Saved = { parent?: Parent; agent?: Agent; adult?: boolean; verified?: boolean; live?: Live; lives?: Live[] };
type Scan = { scanUrl: string; deepLink: string };

const STORE = IS_MAINNET ? "tendly-mainnet" : "tendly-v2"; // testnet and mainnet wallets never mix
const FAUCET = "https://faucet.celo.org/celo-sepolia";
const EXAMPLES = IS_MAINNET
  ? ["Send 15,000 cNGN every Friday to Ada", "Send 10 USDC monthly on the 1st to my daughter"]
  : ["Send 15,000 cNGN every Friday to Ada", "Send 0.5 USDC every day at 14:30 to my son", "Send 2 USDC monthly on the 1st to my daughter"];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const message = (e: unknown) => {
  const m = e instanceof Error ? e.message.split("\n")[0] : String(e);
  return /NotAllowed|not allowed|timed out or was/i.test(m) ? "The passkey prompt was closed. Try again when you're ready." : m.slice(0, 260);
};

async function api<T>(path: string, agentId?: string, body?: object): Promise<T> {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(agentId ? { authorization: `Bearer ${agentId}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data;
}

export default function AppPage() {
  const [step, setStep] = useState<Step>("wallet");
  const [saved, setSaved] = useState<Saved>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [funds, setFunds] = useState<Balance[] | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [text, setText] = useState("");
  const [child, setChild] = useState("");
  const [days, setDays] = useState(90);
  const [rules, setRules] = useState<RuleEntry[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [onServer, setOnServer] = useState<number[]>([]);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [history, setHistory] = useState<"all" | "paid">("all");
  const [topUp, setTopUp] = useState(false);
  const [fx, setFx] = useState(false); // Textile FX (mainnet, with an API key on the server)
  useEffect(() => { fetch("/api/fx").then((r) => r.json()).then((j) => setFx(!!j.ready)).catch(() => {}); }, []);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [age, setAge] = useState("");
  const { parent, agent, adult, verified, live, lives = [] } = saved;

  const save = useCallback((patch: Partial<Saved>) => {
    setSaved((s) => {
      const next = { ...s, ...patch };
      if (patch.live) next.lives = [patch.live, ...(s.lives ?? []).filter((l) => l.ruleId !== patch.live!.ruleId)];
      try { localStorage.setItem(STORE, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    try {
      const s: Saved = JSON.parse(localStorage.getItem(STORE) || "{}");
      if (s.live && !s.lives) s.lives = [s.live];
      if (!s.live && s.lives?.length) s.live = s.lives[0];
      setSaved(s);
      if (s.live) setStep("live");
      else if (s.parent) setStep(s.adult ? "instruct" : "fund");
    } catch {}
  }, []);

  /** Runs one action at a time and shows its error, if any. */
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label); setError("");
    try { await fn(); } catch (e) { setError(message(e)); } finally { setBusy(""); }
  }

  const address = parent?.address;
  useEffect(() => {
    if (!address || (step !== "fund" && step !== "confirm" && step !== "live")) return;
    const load = () => balances(address).then(setFunds).catch(() => {});
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [address, step]);

  // Wait for the Self proof to appear onchain.
  useEffect(() => {
    if (step !== "verify" || !scan || !agent) return;
    const t = setInterval(async () => {
      try {
        if ((await api<{ verified: boolean }>("/api/agent", agent.id)).verified) { save({ verified: true, adult: true }); setScan(null); setStep("instruct"); }
      } catch {}
    }, 5000);
    return () => clearInterval(t);
  }, [step, scan, agent, save]);

  const ruleId = live?.ruleId;
  const agentId = agent?.id;
  /** Every allowance this parent has, from the chain, plus names and history from the agent. */
  const refresh = useCallback(async () => {
    if (!address) return;
    type All = { allowances: { rule_id: number; label: string }[]; events: ActivityEvent[] };
    const [list, srv] = await Promise.all([
      listRules(address),
      agentId ? api<All>("/api/allowance?all", agentId).catch(() => null) : null,
    ]);
    setRules(list);
    if (srv) {
      setEvents(srv.events);
      setNames(Object.fromEntries(srv.allowances.map((a) => [a.rule_id, a.label])));
      setOnServer(srv.allowances.map((a) => a.rule_id));
    }
  }, [address, agentId]);
  const rule = rules.find((r) => r.id === ruleId)?.rule ?? null;
  const nameOf = (id: number) => names[id] ?? lives.find((l) => l.ruleId === id)?.label ?? "your child";
  useEffect(() => {
    if (step !== "live") return;
    const load = () => refresh().catch(() => {});
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [step, refresh]);

  const parsed = useMemo(() => parseInstruction(text), [text]);
  const childOk = isAddress(child) && child.toLowerCase() !== address?.toLowerCase();

  const openWallet = (fn: () => Promise<Parent>) => run("Waiting for your passkey", async () => {
    const p = await fn();
    const found = (await listRules(p.address).catch(() => [])).find((r) => isRunning(r.rule));
    save({ parent: p, live: found ? { ruleId: found.id, label: "your child", keyReady: true } : undefined, agent: undefined, adult: false, verified: false });
    setStep(found ? "live" : "fund");
  });

  const startVerify = () => run("Getting your code", async () => {
    const a = await api<Agent & { verified: boolean } & Scan>("/api/agent", undefined, { parent: address });
    save({ agent: { id: a.id, address: a.address }, verified: a.verified, ...(a.verified ? { adult: true } : {}) });
    if (a.verified) setStep("instruct");
    else setScan({ scanUrl: a.scanUrl, deepLink: a.deepLink });
  });

  const ageNum = Number(age);
  const ageOk = /^\d{1,3}$/.test(age) && ageNum >= 18 && ageNum <= 120;
  const confirmAge = () => run("One moment", async () => {
    if (!ageOk) return;
    // Without Self the agent still needs an identity for the API; it carries no proof.
    if (!agent) {
      const a = await api<Agent>("/api/agent", undefined, { parent: address, self: false });
      save({ agent: { id: a.id, address: a.address }, verified: false });
    }
    save({ adult: true });
    setScan(null);
    setStep("instruct");
  });

  /** Grants the agent's key for a rule that is already onchain, then hands over the session. */
  async function grant(l: Live, instruction: string) {
    if (!parent || !agent) return;
    const p = parseInstruction(instruction);
    if (!p.ok) return;
    // A public node can lag a moment behind the block that created the rule: wait until it really returns it.
    let onchain = await readRule(l.ruleId);
    for (let tries = 0; onchain.parent.toLowerCase() !== parent.address.toLowerCase(); tries++) {
      if (tries >= 15) throw new Error("The network hasn't shown your rule yet. Wait a moment, then press Finish setup.");
      await new Promise((r) => setTimeout(r, 2000));
      onchain = await readRule(l.ruleId);
    }
    if (Number(onchain.expiry) <= Date.now() / 1000) throw new Error("This rule has already ended.");
    const key = await api<{ address: Address; publicKey: Hex }>("/api/allowance", agent.id, { action: "key" });
    setBusy("2 of 2: approve the agent's key");
    const { session, tx } = await grantKey(parent, p.rule, Number(onchain.expiry), key);
    save({ live: { ...l, publicKey: key.publicKey } }); // kept even if the next call fails, so the key can be revoked
    await api("/api/allowance", agent.id, { action: "save", rule: l.ruleId, label: l.label, session, tx });
    save({ live: { ...l, publicKey: key.publicKey, keyReady: true } });
    const amount = formatAmount(p.rule.amount, p.rule.token.symbol);
    setReceipt({
      kind: "setup", title: "Allowance set up", amount,
      rows: [
        ["To", `${l.label} · ${short(onchain.child)}`],
        ["Schedule", describeSchedule(p.rule)],
        ["First payment", when(Number(onchain.nextDue) * 1000)],
        ["Limit", `${amount} / ${PERIOD[p.rule.frequency]}`],
        ["Can pay", "child only"],
        ["Ends", when(Number(onchain.expiry) * 1000)],
        ["Parent", `${short(parent.address)} · ${onchain.agent === zeroAddress ? "18+" : "Self ✓"}`],
      ],
      tx, at: new Date().toISOString(),
    });
    await refresh().catch(() => {});
  }

  const approve = () => run("1 of 2: approve the rule", async () => {
    if (!parsed.ok || !parent || !agent) return;
    const { id } = await createRule(parent, parsed.rule, child as Address, days, verified ? agent.address : zeroAddress);
    const l: Live = { ruleId: id, label: parsed.rule.recipientLabel, keyReady: false, text };
    save({ live: l });
    setEvents([]);
    setStep("live");
    await grant(l, text);
  });

  const stop = () => run("Stopping", async () => {
    if (!parent || !live || !rule) return;
    if (rule.active) {
      const tx = await stopRule(parent, live.ruleId, rule.token);
      if (agent) await api("/api/allowance", agent.id, { action: "stopped", rule: live.ruleId, tx }).catch(() => {});
    }
    if (live.publicKey) {
      setBusy("Payments stopped. Removing the agent's key");
      await revokeKey(parent, live.publicKey);
      save({ live: { ...live, publicKey: undefined } });
    }
    await refresh();
  });

  const attempt = (kind: "stranger" | "early") => run("The agent is trying", async () => {
    await api("/api/allowance", agent?.id, { action: "try", rule: live?.ruleId, kind });
    await refresh();
  });

  function startAnother() {
    save({ live: undefined });
    setText(""); setChild(""); setError("");
    setStep(adult ? "instruct" : "fund");
  }

  /** Shows one allowance on the dashboard. */
  function select(id: number) {
    setError("");
    save({ live: lives.find((l) => l.ruleId === id) ?? { ruleId: id, label: nameOf(id), keyReady: onServer.includes(id) } });
    setStep("live");
  }
  const backToDashboard = () => { const r = rules.find((x) => isRunning(x.rule)) ?? rules[0]; if (r) select(r.id); };

  const showPayment = (e: ActivityEvent) => {
    const r = rules.find((x) => x.id === e.rule_id)?.rule;
    if (r) setReceipt({
      kind: "payment", title: "Allowance paid", amount: ruleAmount(r),
      rows: [["To", `${nameOf(e.rule_id)} · ${short(r.child)}`], ["Schedule", FREQ_NAMES[r.frequency]], ["Signed by", "the agent's key"]],
      tx: e.tx ?? undefined, at: new Date(e.at).toISOString(),
    });
  };

  const order: Step[] = ["wallet", "fund", "verify", "instruct", "confirm", "live"];
  const labels = ["Wallet", "Fund", "Age", "Instruct", "Approve", "Live"];
  const cur = order.indexOf(step);

  const has = (s: string) => { const b = funds?.find((f) => f.symbol === s); return b ? +formatUnits(b.amount, b.decimals) : 0; };
  const canPayFees = has("CELO") >= 0.5 || has("USDC") >= 1;
  const short4Rule = parsed.ok && funds && has(parsed.rule.token.symbol) < +parsed.rule.amount;

  const running4 = rules.filter((r) => isRunning(r.rule));
  const plan = TOKENS.flatMap((t) => {
    const mine = running4.filter((r) => r.rule.token.toLowerCase() === t.address.toLowerCase()).sort((a, b) => Number(a.rule.nextDue - b.rule.nextDue));
    if (!mine.length) return [];
    const bal = funds?.find((f) => f.symbol === t.symbol)?.amount ?? 0n;
    const round = mine.reduce((sum, r) => sum + r.rule.amount, 0n);
    let used = 0n;
    const gap = mine.find((r) => (used += r.rule.amount) > bal);
    return [{ token: t, bal, round, rounds: round ? Number(bal / round) : 0, kids: mine.length, short: gap && { id: gap.id, due: Number(gap.rule.nextDue), add: used - bal } }];
  });
  const feesLow = !!funds && has("CELO") < 0.1 && has("USDC") < 0.2;
  const adding = step !== "live" && rules.length > 0;

  const expired = !!rule && Number(rule.expiry) * 1000 < Date.now();
  const running = !!rule?.active && !expired;
  const status = !rule ? "Loading" : !rule.active ? "Stopped" : expired ? "Ended" : live?.keyReady ? "● Active" : "Not finished";

  return (
    <div className="min-h-screen">
      <header className="border-b border-line/60 bg-bg/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden rounded-full border border-accent/40 px-3 py-1 text-xs font-bold text-accent sm:inline">{CHAIN_NAME}</span>
            {AGENT_PAGE && (
              <a href={AGENT_PAGE} target="_blank" rel="noreferrer" title="Tendly's agent identity on ERC-8004"
                className="hidden rounded-full border border-line px-3 py-1 text-xs font-bold hover:border-ink md:inline">Agent #{AGENT_ID}</a>
            )}
            {address && (
              <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer"
                className="truncate rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs hover:border-accent">{short(address)}</a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {step !== "live" && !adding && <ol className="mb-8 flex items-center justify-between gap-1 sm:mb-10 sm:justify-start sm:gap-2">
          {labels.map((l, i) => (
            <li key={l} className="step-in flex items-center gap-2" style={{ animationDelay: `${i * 60}ms` }}>
              <span className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors duration-500 ${
                i < cur ? "bg-raised text-ink" : i === cur ? "step-now bg-lime text-ink" : "border border-line text-sage"}`}>
                {i < cur
                  ? <svg key="done" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path className="step-tick" d="M3.5 8.5l3 3 6-7" /></svg>
                  : <span key={i === cur ? "now" : "next"} className={i === cur ? "pop-in" : ""}>{i + 1}</span>}
              </span>
              <span className={`text-sm transition-all duration-500 ${i === cur ? "font-semibold" : "hidden text-muted md:inline"}`}>{l}</span>
              {i < labels.length - 1 && (
                <span className="relative hidden h-0.5 w-6 overflow-hidden rounded-full bg-line md:block">
                  <span className={`step-fill absolute inset-0 origin-left rounded-full bg-yellow ${i < cur ? "scale-x-100" : "scale-x-0"}`} />
                </span>
              )}
            </li>
          ))}
        </ol>}
        {adding && (
          <div className="mx-auto mb-6 flex max-w-2xl items-center justify-between gap-3">
            <p className="text-sm font-semibold">New allowance</p>
            <button onClick={backToDashboard} className="text-sm font-semibold text-accent hover:underline">← Back to my allowances</button>
          </div>
        )}

        {!TENDLY && (
          <p className="mx-auto mb-6 max-w-2xl rounded-2xl border border-rose/50 p-4 text-sm">
            The Tendly contract isn&apos;t deployed yet, so allowances can&apos;t be approved. Run <code>npm run deploy:contract</code>.
          </p>
        )}
        {(busy || error) && (
          <p role="status" className={`pop-in mx-auto mb-6 flex max-w-2xl items-center gap-3 rounded-2xl border p-4 text-sm break-words ${error ? "border-rose/50 text-rose" : "busy-shimmer border-gold bg-raised"}`}>
            {!error && <span aria-hidden className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-ink/20 border-t-ink" />}
            <span className="min-w-0">{error || busy}</span>
          </p>
        )}

        {step === "wallet" && (
          <Card title="Open your family wallet" sub="A wallet secured by your fingerprint, face or PIN. No seed phrase, and Tendly can't access it.">
            <div className="flex flex-col gap-3 sm:flex-row">
              <button disabled={!!busy} onClick={() => openWallet(createParent)} className="btn-primary btn-alive">Create wallet</button>
              <button disabled={!!busy} onClick={() => openWallet(recoverParent)} className="btn-ghost">I already have one</button>
            </div>
          </Card>
        )}

        {step === "fund" && address && (
          <Card title="Add money for the allowance" sub={`Send funds on ${CHAIN_NAME} to your new wallet.${IS_MAINNET ? "" : " Test money only."}`}>
            <div className="flex items-center gap-3 rounded-2xl border border-gold bg-bg p-4">
              <span className="min-w-0 flex-1 font-mono text-sm break-all">{address}</span>
              <button onClick={() => navigator.clipboard.writeText(address)} className="text-sm font-semibold text-accent hover:underline">Copy</button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {funds?.map((b) => <Guard key={b.symbol} k={b.symbol} v={(+formatUnits(b.amount, b.decimals)).toLocaleString("en-US", { maximumFractionDigits: 3 })} />)}
            </dl>
            <p className="mt-4 text-sm text-muted">You need at least 1 USDC or 0.5 CELO for network fees, plus the allowance money.</p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              {!IS_MAINNET && <a href={FAUCET} target="_blank" rel="noreferrer" className="btn-ghost">Get test money</a>}
              <button disabled={!canPayFees} onClick={() => setStep("verify")} className="btn-primary btn-alive">Continue</button>
            </div>
          </Card>
        )}

        {step === "verify" && (
          <Card title="How old are you?" sub="Tendly is for parents and guardians, so you need to be 18 or over.">
            <form onSubmit={(e) => { e.preventDefault(); confirmAge(); }} className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="sm:w-40">
                <label htmlFor="age" className="sr-only">Your age</label>
                <input id="age" inputMode="numeric" autoFocus value={age} placeholder="Your age"
                  onChange={(e) => setAge(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  className="w-full rounded-2xl border border-gold bg-bg p-3 text-lg font-semibold text-ink outline-none placeholder:font-normal placeholder:text-sage focus:border-accent" />
              </div>
              <button disabled={!ageOk || !!busy} className="btn-primary btn-alive">Continue</button>
            </form>
            {age && ageNum < 18 && age.length >= 2 && <p className="mt-3 text-sm text-rose">Sorry, you need to be 18 or older to set up an allowance.</p>}
            {age && ageNum > 120 && <p className="mt-3 text-sm text-rose">Please check your age.</p>}

            <div className="mt-8 border-t border-line pt-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-semibold">Add a Self badge <span className="font-normal text-muted">(optional)</span></p>
                  <p className="mt-1 text-sm text-muted">
                    Prove you&apos;re a unique adult with the Self app. Your documents stay on your phone, and the contract re-checks the proof before every payment.
                  </p>
                </div>
                {verified && <span className="shrink-0 rounded-full bg-lime px-3 py-1 text-xs font-bold text-ink">Self ✓</span>}
              </div>
              {!verified && !scan && (
                <button disabled={!!busy} onClick={startVerify} className="btn-ghost mt-4">Add Self badge</button>
              )}
              {!verified && scan && (
                <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={scan.scanUrl} alt="QR code to scan with the Self app" className="h-44 w-44 shrink-0 rounded-2xl border border-gold bg-white p-2" />
                  <div className="text-sm">
                    <p className="font-semibold">Scan with the Self app</p>
                    {!IS_MAINNET && <p className="mt-2 text-muted">Testnet needs a mock passport: Self app → Settings → Manage ID documents → Generate Mock Document.</p>}
                    <p className="mt-2 text-muted">You&apos;ll move on by yourself once the proof is onchain, or skip it and continue above.</p>
                    <div className="mt-4 flex flex-wrap gap-4 font-semibold text-accent">
                      <a href={scan.deepLink} className="hover:underline">Open Self on this phone</a>
                      <button disabled={!!busy} onClick={startVerify} className="hover:underline">New code</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>
        )}

        {step === "instruct" && (
          <Card title="Tell Tendly what to do" sub="One sentence: amount, currency and when.">
            <label htmlFor="rule" className="sr-only">Instruction</label>
            <textarea id="rule" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={EXAMPLES[0]}
              className="w-full resize-none rounded-2xl border border-gold bg-bg p-4 text-base text-ink outline-none placeholder:text-sage focus:border-accent sm:text-lg" />
            <div className="mt-3 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button key={ex} onClick={() => setText(ex)} className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-accent hover:text-accent">{ex}</button>
              ))}
            </div>
            <label htmlFor="child" className="mt-6 block text-sm font-semibold">
              {parsed.ok && parsed.rule.recipientLabel !== "my child" ? `${parsed.rule.recipientLabel}'s` : "Your child's"} Celo wallet address
            </label>
            <p className="mt-1 text-sm text-muted">
              cNGN is a digital naira, so it goes to a wallet, not a bank account. Free wallets like MiniPay or Valora work: copy the address from the app and paste it here.
            </p>
            <input id="child" value={child} onChange={(e) => setChild(e.target.value.trim())} placeholder="0x…"
              className="mt-2 w-full rounded-2xl border border-gold bg-bg p-3 font-mono text-sm text-ink outline-none placeholder:text-sage focus:border-accent" />
            {child && !childOk && <p className="mt-2 text-sm text-rose">Enter a valid address that isn&apos;t your own wallet.</p>}
            {text.trim() && (
              <div className="mt-6 rounded-2xl border border-gold bg-bg p-4 text-sm">
                {parsed.ok ? (
                  <>
                    <p>
                      <span className="font-semibold text-accent">Understood:</span> send <b>{formatAmount(parsed.rule.amount, parsed.rule.token.symbol)}</b>{" "}
                      {describeSchedule(parsed.rule)} to <b>{parsed.rule.recipientLabel}</b>. First payment {when(nextRun(parsed.rule).getTime())}.
                    </p>
                    {parsed.rule.token.symbol === "NGNm" && <p className="mt-2 text-muted">cNGN only exists on Celo mainnet, so the testnet uses Mento&apos;s naira, NGNm.</p>}
                  </>
                ) : <p><span className="font-semibold text-rose">Tell me:</span> {parsed.missing.join("; ")}</p>}
              </div>
            )}
            <button onClick={() => setStep("confirm")} disabled={!parsed.ok || !childOk} className="btn-primary btn-alive mt-6 w-full sm:w-auto">Continue</button>
          </Card>
        )}

        {step === "confirm" && parsed.ok && (
          <Card title="Approve it once" sub="Two passkey prompts: one writes your rule onchain, one gives the agent a key that can only trigger it.">
            <div className="grid gap-3 sm:grid-cols-3">
              <Guard k="Amount" v={formatAmount(parsed.rule.amount, parsed.rule.token.symbol)} d={`once per ${PERIOD[parsed.rule.frequency]}`} />
              <Guard k="Can pay" v={short(child)} d={`${parsed.rule.recipientLabel} only`} />
              <div className="rounded-2xl border border-gold bg-bg p-4">
                <label htmlFor="exp" className="text-xs font-semibold text-muted">Ends after</label>
                <select id="exp" value={days} onChange={(e) => setDays(+e.target.value)} className="mt-1 w-full bg-transparent text-lg font-extrabold text-accent outline-none">
                  {[90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
                </select>
              </div>
            </div>
            <p className="mt-5 text-sm text-muted">Network fees come from your wallet, in USDC when you have it: at most 1 USDC and 1 CELO a day.{IS_MAINNET && " A new wallet's first transaction also pays Altana's one-time $0.50 key registration, in CELO (about 12 CELO with fees)."}</p>
            {short4Rule && <p className="mt-3 text-sm text-rose">Your wallet holds less {parsed.rule.token.symbol} than one payment. Top it up before the first one is due.</p>}
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
              <button disabled={!!busy} onClick={() => setStep("instruct")} className="btn-ghost">Back</button>
              <button disabled={!!busy || !TENDLY} onClick={approve} className="btn-primary btn-alive">Approve & start</button>
            </div>
          </Card>
        )}

        {step === "live" && live && (
          <div className="space-y-6">
            {/* WALLET: is there enough for the coming paydays? */}
            <div className="card wallet-glow relative overflow-hidden p-5 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-muted">Your wallet</span>
                    {address && <CopyAddress address={address} />}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                    {(plan.length ? plan.map((p) => p.token) : TOKENS.slice(0, 1)).map((t) => (
                      <span key={t.symbol} className="flex items-center gap-3">
                        <TokenMark symbol={t.symbol} big />
                        <span className="text-3xl font-extrabold tracking-tight sm:text-4xl">{fmtToken(funds, t)}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <button onClick={() => setTopUp(true)} className="btn-primary btn-alive">Top up</button>
              </div>

              {/* Everything else the wallet holds; fees are paid from USDC or CELO. */}
              <div className="mt-5 flex flex-wrap gap-2">
                {funds
                  ? funds.filter((f) => f.amount > 0n && !plan.some((p) => p.token.symbol === f.symbol)).map((f) => (
                      <span key={f.symbol} className="flex items-center gap-2 rounded-full border border-gold bg-surface py-1 pr-3 pl-1 text-sm">
                        <TokenMark symbol={f.symbol} />
                        <span className="font-semibold">{(+formatUnits(f.amount, f.decimals)).toLocaleString("en-US", { maximumFractionDigits: f.symbol === "CELO" ? 3 : 2 })}</span>
                        <span className="text-muted">{f.symbol}</span>
                        {(f.symbol === "CELO" || f.symbol === "USDC") && <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-bold">fees</span>}
                      </span>
                    ))
                  : <span className="inline-block h-8 w-40 animate-pulse rounded-full bg-raised" />}
              </div>

              <div className="mt-5 space-y-3 text-sm">
                {/* A shortfall is explained inside Top up, not on the dashboard. */}
                {funds && plan.filter((p) => !p.short).map((p) => {
                  const shown = Math.min(Math.max(p.rounds, 1), 10);
                  return (
                    <div key={p.token.symbol} className="rounded-2xl bg-lime/25 p-4">
                      <p className="font-semibold">
                        Enough for {p.rounds} more {p.rounds === 1 ? "payment" : "payments"}{p.kids > 1 ? " to each child" : ` to ${nameOf(running4.find((r) => r.rule.token === p.token.address)?.id ?? 0)}`}
                      </p>
                      <div className="mt-3 flex gap-1.5" aria-hidden>
                        {Array.from({ length: Math.max(shown, 4) }, (_, i) => (
                          <span key={i} className={`h-2 flex-1 rounded-full ${i < p.rounds ? "meter-fill bg-ink" : "bg-ink/10"}`} style={{ animationDelay: `${i * 70}ms` }} />
                        ))}
                      </div>
                    </div>
                  );
                })}
                {funds && !plan.length && <p className="text-muted">No allowance is running, so nothing will be taken from this wallet.</p>}
              </div>
            </div>

            {/* ONE TAB PER CHILD */}
            <div className="flex flex-wrap items-center gap-2">
              {rules.map(({ id, rule: r }) => (
                <button key={id} onClick={() => select(id)}
                  className={`flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition ${
                    id === live.ruleId ? "border-ink bg-ink text-bg" : "border-line bg-surface hover:border-sage"}`}>
                  <span className={`h-2 w-2 rounded-full ${isRunning(r) ? "bg-lime" : "bg-line"}`} />
                  <span className="font-semibold">{nameOf(id)}</span>
                  <span className={id === live.ruleId ? "opacity-70" : "text-muted"}>{ruleAmount(r)}</span>
                </button>
              ))}
              <button disabled={!!busy} onClick={startAnother}
                className="rounded-full border border-dashed border-ink/50 px-4 py-2 text-sm font-semibold hover:border-ink hover:bg-raised">
                + Add a child
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
              <div className="min-w-0 space-y-6">
                <div className="card p-5 sm:p-8">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-muted">Allowance for {nameOf(live.ruleId)}</div>
                      <div className="mt-1 text-2xl font-extrabold sm:text-3xl">{rule ? ruleAmount(rule) : <span className="inline-block h-7 w-24 animate-pulse rounded-lg bg-raised align-middle" />}</div>
                      <div className="mt-1 text-muted">
                        {rule && FREQ_NAMES[rule.frequency]}
                        {rule && rule.agent !== zeroAddress && <span className="ml-2 rounded-full bg-lime px-2 py-0.5 text-xs font-bold text-ink">Self ✓</span>}
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${running ? "bg-lime/30 text-accent" : "bg-rose/15 text-rose"}`}>{status}</span>
                  </div>
                  {rule && (
                    <div className="mt-6 grid gap-3 sm:grid-cols-3">
                      <Guard k="Next payment" v={running ? when(Number(rule.nextDue) * 1000) : "None"} />
                      <Guard k="Can pay" v={short(rule.child)} d="fixed onchain" />
                      <Guard k="Ends" v={new Date(Number(rule.expiry) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} />
                    </div>
                  )}
                  {running && !live.keyReady && !busy && <p className="mt-5 text-sm text-rose">Your rule is onchain, but the agent has no key yet, so nothing will be paid.</p>}
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                    {running && !live.keyReady && live.text && (
                      <button disabled={!!busy} onClick={() => run("Preparing the key", () => grant(live, live.text!))} className="btn-primary btn-alive">Finish setup</button>
                    )}
                    {rule && (running || live.publicKey) && (
                      <button disabled={!!busy} onClick={stop} className="btn-danger">{running ? "Stop allowance" : "Remove agent's key"}</button>
                    )}
                  </div>
                </div>

                {running && live.keyReady && agent && (
                  <div className="card p-5 sm:p-8">
                    <h3 className="text-lg font-bold">Try to break the rules</h3>
                    <p className="mt-1 text-sm text-muted">These are real attempts with the agent&apos;s real key. The result appears under History.</p>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <button disabled={!!busy} className="btn-ghost !justify-start !rounded-2xl text-left text-sm" onClick={() => attempt("early")}>Pay again before it&apos;s due</button>
                      <button disabled={!!busy} className="btn-ghost !justify-start !rounded-2xl text-left text-sm" onClick={() => attempt("stranger")}>Send money to a stranger</button>
                    </div>
                  </div>
                )}
              </div>

              {/* HISTORY: every allowance, newest first */}
              <div className="card min-w-0 p-5 sm:p-8">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-lg font-bold">History</h3>
                  <div className="flex rounded-full border border-line p-0.5 text-xs font-semibold">
                    {(["all", "paid"] as const).map((h) => (
                      <button key={h} onClick={() => setHistory(h)}
                        className={`rounded-full px-3 py-1 ${history === h ? "bg-ink text-bg" : "text-muted"}`}>{h === "all" ? "All" : "Payments"}</button>
                    ))}
                  </div>
                </div>
                {history === "paid" && (
                  <p className="mt-3 text-sm text-muted">
                    {(() => {
                      const paid = events.filter((e) => e.kind === "paid");
                      return paid.length ? `${paid.length} ${paid.length === 1 ? "payment" : "payments"} sent by the agent.` : "No payments yet. The first one appears here on payday.";
                    })()}
                  </p>
                )}
                <ul className="mt-4 space-y-3">
                  {!agent && <li className="text-sm text-muted">History is kept with the agent you set up on your first device.</li>}
                  {agent && history === "all" && events.length === 0 && <li className="text-sm text-muted">Nothing yet.</li>}
                  {events.filter((e) => history === "all" || e.kind === "paid").map((e) => (
                    <li key={e.id} className="flex gap-3 rounded-2xl bg-bg p-3">
                      <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        e.kind === "paid" ? "bg-lime text-ink" : e.kind === "failed" ? "bg-rose text-white" : e.kind === "waiting" ? "bg-rose/15 text-rose" : "bg-raised text-ink"}`}>
                        {{ paid: "✓", blocked: "✕", failed: "!", revoked: "■", created: "★", waiting: "○", converted: "⇄" }[e.kind]}
                      </span>
                      <div className="min-w-0 text-sm">
                        <div className="font-medium break-words">{e.text}</div>
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted">
                          {rules.length > 1 && <span className="font-semibold text-ink">{e.label ?? nameOf(e.rule_id)}</span>}
                          <span>{when(e.at)}</span>
                          {e.tx && <a className="font-semibold text-accent hover:underline" href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noreferrer">View transaction</a>}
                          {e.kind === "paid" && <button className="font-semibold text-accent hover:underline" onClick={() => showPayment(e)}>Print receipt</button>}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {topUp && address && (
          <TopUp address={address} tokens={plan.length ? plan.map((p) => p.token) : TOKENS}
            suggest={plan.find((p) => p.short)} feesLow={feesLow}
            note={(() => { const p = plan.find((x) => x.short); return p?.short && `${nameOf(p.short.id)}'s next payment (${when(p.short.due * 1000)}) needs ${fmtAmount(p.short.add, p.token)} more. The agent pays as soon as it arrives.`; })()}
            fx={fx && parent && agent ? { parent, agentId: agent.id } : undefined}
            onClose={() => setTopUp(false)}
            onDone={() => { balances(address).then(setFunds).catch(() => {}); refresh().catch(() => {}); }} />
        )}
      </main>

      {receipt && <ReceiptPrinter key={receipt.at} data={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ruleAmount(r: OnchainRule) {
  const t = tokenByAddress(r.token);
  return t ? formatAmount(formatUnits(r.amount, t.decimals), t.symbol) : `${r.amount} units`;
}

function Card({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="card border-gold pop-in mx-auto max-w-2xl p-5 sm:p-10">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
      <p className="mt-2 text-muted">{sub}</p>
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Guard({ k, v, d }: { k: string; v: string; d?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-gold bg-bg p-4">
      <div className="text-xs font-semibold text-muted">{k}</div>
      <div className="mt-1 font-extrabold break-words text-accent">{v}</div>
      {d && <div className="truncate text-xs text-muted">{d}</div>}
    </div>
  );
}

const fmtAmount = (v: bigint, t: Token) => `${(+formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${t.symbol}`;
const MARKS: Record<string, string> = { USDT: "₮", USDC: "$", cNGN: "₦", NGNm: "₦", CELO: "C", KESm: "K", USDm: "$" };
function TokenMark({ symbol, big }: { symbol: string; big?: boolean }) {
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full font-extrabold text-ink ${big ? "h-10 w-10 text-lg" : "h-6 w-6 text-xs"} ${
      symbol === "CELO" ? "bg-yellow" : symbol.includes("NGN") ? "bg-mint" : "bg-lime"}`}>{MARKS[symbol] ?? symbol[0]}</span>
  );
}
function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button onClick={() => navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
      className="rounded-full border border-gold px-2.5 py-0.5 font-mono text-xs hover:border-ink" title="Copy address">
      {copied ? "Copied" : short(address)}
    </button>
  );
}
const fmtToken = (funds: Balance[] | null, t: Token) => (funds ? fmtAmount(funds.find((f) => f.symbol === t.symbol)?.amount ?? 0n, t) : `– ${t.symbol}`);

/** Add money: copy the address, or send straight from a wallet the parent already has. */
function TopUp({ address, tokens, suggest, note, feesLow, fx, onClose, onDone }: {
  address: Address; tokens: Token[]; suggest?: { token: Token; short?: { add: bigint } }; note?: string | false; feesLow?: boolean;
  fx?: { parent: Parent; agentId: string }; onClose: () => void; onDone: () => void;
}) {
  const [token, setToken] = useState<Token>(suggest?.token ?? tokens[0]);
  const [amount, setAmount] = useState(suggest?.short ? String(Math.ceil(+formatUnits(suggest.short.add, suggest.token.decimals))) : "");
  const [state, setState] = useState<{ busy?: boolean; error?: string; tx?: string; copied?: boolean }>({});
  const send = async () => {
    setState({ busy: true });
    try { const tx = await topUpFromBrowserWallet(address, token, amount); setState({ tx }); onDone(); }
    catch (e) { setState({ error: message(e) }); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" onClick={onClose}>
      <div className="card border-gold pop-in w-full max-w-md p-6 sm:p-8" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Top up your wallet">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl font-extrabold">Top up your wallet</h2>
          <button onClick={onClose} className="text-xl leading-none text-muted hover:text-ink" aria-label="Close">×</button>
        </div>

        {note && <p className="mt-4 rounded-2xl bg-raised p-3 text-sm">{note}</p>}
        {feesLow && <p className="mt-3 rounded-2xl bg-raised p-3 text-sm">Add a little USDC or CELO too, for network fees.</p>}

        <p className="mt-5 text-sm font-semibold">Send to this address on {CHAIN_NAME}</p>
        <div className="mt-2 flex items-center gap-3 rounded-2xl border border-gold bg-bg p-3">
          <span className="min-w-0 flex-1 font-mono text-xs break-all">{address}</span>
          <button onClick={() => { navigator.clipboard.writeText(address); setState({ copied: true }); }} className="text-sm font-semibold text-accent hover:underline">
            {state.copied ? "Copied" : "Copy"}
          </button>
        </div>

        <div className="my-6 flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or send from MiniPay, Valora or MetaMask<span className="h-px flex-1 bg-line" /></div>

        <div className="flex gap-2">
          <input value={amount} inputMode="decimal" placeholder="Amount" onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            className="min-w-0 flex-1 rounded-2xl border border-gold bg-bg p-3 text-lg font-semibold outline-none placeholder:font-normal placeholder:text-sage focus:border-accent" />
          <select value={token.symbol} onChange={(e) => setToken(tokens.find((t) => t.symbol === e.target.value)!)}
            className="rounded-2xl border border-gold bg-bg px-3 font-semibold outline-none">
            {tokens.map((t) => <option key={t.symbol}>{t.symbol}</option>)}
          </select>
        </div>
        <button disabled={state.busy || !(+amount > 0)} onClick={send} className="btn-primary btn-alive mt-3 w-full">
          {state.busy ? "Confirm in your wallet" : "Connect wallet & send"}
        </button>
        {state.error && <p className="mt-3 text-sm break-words text-rose">{state.error}</p>}
        {state.tx && (
          <p className="mt-3 text-sm">
            ✓ Sent. <a className="font-semibold text-accent hover:underline" href={`${EXPLORER}/tx/${state.tx}`} target="_blank" rel="noreferrer">View transaction</a>
          </p>
        )}
        {fx && <Convert {...fx} suggest={suggest?.short && suggest.token.symbol === "cNGN" ? suggest.short.add : undefined} onDone={onDone} />}
        {!IS_MAINNET && <p className="mt-5 text-xs text-muted">Testnet: get free CELO from the <a className="underline" href={FAUCET} target="_blank" rel="noreferrer">Celo faucet</a>.</p>}
      </div>
    </div>
  );
}

/** Stablecoin corridor: pay in USD₮, the child still gets naira. Converted on Textile FX, signed with the passkey. */
function Convert({ parent, agentId, suggest, onDone }: { parent: Parent; agentId: string; suggest?: bigint; onDone: () => void }) {
  const [cngn, setCngn] = useState(suggest ? String(Math.ceil(+formatUnits(suggest, 6))) : "");
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: { tx: string; pays: bigint; gets: bigint } }>({});
  const go = async () => {
    setState({ busy: true });
    try { setState({ done: await convertUsdtToCngn(parent, agentId, cngn) }); onDone(); }
    catch (e) { setState({ error: message(e) }); }
  };
  return (
    <div className="mt-6 border-t border-line pt-6">
      <p className="text-sm font-semibold">Have USD₮? Convert it to cNGN</p>
      <p className="mt-1 text-xs text-muted">Priced by Textile FX market makers and settled onchain in one transaction. Your child still receives naira.</p>
      <div className="mt-3 flex gap-2">
        <input value={cngn} inputMode="decimal" placeholder="cNGN to receive" onChange={(e) => setCngn(e.target.value.replace(/[^\d.]/g, ""))}
          className="min-w-0 flex-1 rounded-2xl border border-gold bg-bg p-3 text-lg font-semibold outline-none placeholder:font-normal placeholder:text-sage focus:border-accent" />
        <button disabled={state.busy || !(+cngn > 0)} onClick={go} className="btn-ghost shrink-0">{state.busy ? "Converting" : "Convert"}</button>
      </div>
      {state.error && <p className="mt-3 text-sm break-words text-rose">{state.error}</p>}
      {state.done && (
        <p className="mt-3 text-sm">
          ✓ Paid {(+formatUnits(state.done.pays, 6)).toLocaleString("en-US", { maximumFractionDigits: 2 })} USD₮, received {(+formatUnits(state.done.gets, 6)).toLocaleString("en-US")} cNGN.{" "}
          <a className="font-semibold text-accent hover:underline" href={`${EXPLORER}/tx/${state.done.tx}`} target="_blank" rel="noreferrer">View transaction</a>
        </p>
      )}
    </div>
  );
}
