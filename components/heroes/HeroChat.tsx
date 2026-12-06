"use client";

import { useEffect, useState } from "react";

// Hero H: the parent talks to the agent, the rule locks onchain, the child gets paid.
// One timeline in ticks of 100 ms, looping. Before JS (and with reduced motion) it shows the finished scene.

const SENTENCE = "Send 15,000 cNGN every Friday to Ada";
const LOOP = 125;
const T = {
  type: 3, // parent starts typing
  reply: 54, // agent's summary
  approve: 64, // approve button appears
  approved: 74, // passkey done
  lock: 78, // rule locks onchain
  rows: [82, 86, 90, 94], // limits tick on
  coin: 98, // payment travels to the phone
  paid: 106, // notification + balance
};

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

function Leaf({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M5 19 C 5 10, 11 4, 20 4 C 20 13, 14 19, 5 19 Z" fill="var(--lime)" />
      <path d="M5 19 L 14 10" stroke="#0f1f17" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-300 ${on ? "bg-lime" : "bg-raised"}`}>
      <svg viewBox="0 0 16 16" className="h-3 w-3">
        <path d="M3.5 8.4 6.6 11.2 12.5 5" fill="none" stroke="#0f1f17" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          pathLength={1} strokeDasharray="1" strokeDashoffset={on ? 0 : 1} style={{ transition: "stroke-dashoffset .35s .1s" }} />
      </svg>
    </span>
  );
}

/** A dashed link between panels; a naira coin crosses it while `p` goes 0 → 1. */
function Link({ p, vertical = false }: { p: number; vertical?: boolean }) {
  const moving = p > 0 && p < 1;
  return (
    <div className={`relative flex items-center justify-center ${vertical ? "h-10 w-full" : "h-full w-10"}`} aria-hidden>
      <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox={vertical ? "0 0 10 40" : "0 0 40 10"}>
        <path d={vertical ? "M5 0 V40" : "M0 5 H40"} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="3 4" className="flow" opacity={p >= 1 ? 0.9 : 0.35} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={`absolute flex h-6 w-6 items-center justify-center rounded-full bg-naira text-[11px] font-extrabold text-white shadow-md transition-opacity duration-200 ${moving ? "opacity-100" : "opacity-0"}`}
        style={vertical ? { top: `calc(${p * 100}% - 12px)` } : { left: `calc(${p * 100}% - 12px)` }}>₦</span>
    </div>
  );
}

export function HeroChat() {
  const [t, setT] = useState(LOOP - 8);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setT(0);
    const id = setInterval(() => setT((x) => (x + 1) % LOOP), 100);
    return () => clearInterval(id);
  }, []);

  const on = (at: number) => t >= at;
  const show = (at: number) => `transition-all duration-500 ${on(at) ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"}`;
  const typed = SENTENCE.slice(0, clamp(t - T.type, 0, SENTENCE.length));
  const typing = t >= T.type && t < T.type + SENTENCE.length + 2;
  const p1 = clamp((t - T.approved) / 4, 0, 1); // chat → rule
  const p2 = clamp((t - T.coin) / 8, 0, 1); // rule → phone
  const balance = Math.round(clamp((t - T.paid) / 7, 0, 1) * 15000);

  const rows = ["Pays only Ada", "15,000 cNGN once a week", "Ends 4 Mar 2027", "You can stop it any time"];

  return (
    <div className="mx-auto max-w-5xl text-left" role="img"
      aria-label="The parent asks the Tendly agent to send 15,000 cNGN every Friday to Ada, approves with a passkey, the rule is locked onchain, and Ada's wallet receives the payment.">
      <div aria-hidden className="grid items-stretch gap-0 md:grid-cols-[1.3fr_auto_1fr_auto_0.8fr]">
        {/* 1. the conversation */}
        <div className="rounded-3xl border border-line bg-bg shadow-[0_24px_60px_-30px_rgba(15,31,23,0.35)]">
          <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0f1f17]"><Leaf className="h-5 w-5" /></span>
            <div className="min-w-0">
              <div className="text-sm font-bold">Tendly agent</div>
              <div className="flex items-center gap-1.5 text-xs"><span className="h-1.5 w-1.5 rounded-full bg-naira" /> always on</div>
            </div>
          </div>
          <div className="flex min-h-[330px] flex-col gap-3 p-5">
            {/* parent */}
            <div className={`ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm font-medium text-bg ${on(T.type) ? "opacity-100" : "opacity-0"}`}>
              {typed || " "}
              {typing && <span className="caret-blink ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-bg" />}
            </div>
            {/* agent reply */}
            <div className={`max-w-[90%] rounded-2xl rounded-bl-md bg-raised px-4 py-3 text-sm ${show(T.reply)}`}>
              <p className="font-semibold">Got it. Here&apos;s the rule I&apos;ll follow:</p>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                <dt>Amount</dt><dd className="font-bold">15,000 cNGN</dd>
                <dt>When</dt><dd className="font-bold">Every Friday · 09:00</dd>
                <dt>To</dt><dd className="font-bold">Ada · 0x5534…8e77</dd>
              </dl>
            </div>
            {/* approve */}
            <div className={`mt-auto ${show(T.approve)}`}>
              <div className={`flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition-all duration-300 ${
                on(T.approved) ? "bg-lime text-[#0f1f17]" : t >= T.approved - 2 ? "scale-95 bg-ink text-bg" : "bg-ink text-bg"}`}>
                {on(T.approved) ? (
                  <><Check on /> Approved with passkey</>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <path d="M12 11v3M8.5 9.5a4 4 0 0 1 7 2.5v1.5M7 14v-2a5 5 0 0 1 1-3M17 16.5V12M10 20c1-1.5 2-3.5 2-6M14.5 19.5c.4-1 .7-2 .9-3.2" />
                    </svg>
                    Approve with passkey
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="hidden md:flex"><Link p={p1} /></div>
        <div className="md:hidden"><Link p={p1} vertical /></div>

        {/* 2. the rule, locked onchain */}
        <div className={`flex flex-col justify-center rounded-3xl border p-5 transition-colors duration-500 ${on(T.lock) ? "border-ink bg-bg" : "border-line bg-bg"}`}>
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-2xl transition-colors duration-500 ${on(T.lock) ? "bg-[#0f1f17]" : "bg-raised"}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" strokeWidth="2" strokeLinecap="round" stroke={on(T.lock) ? "var(--lime)" : "var(--sage)"}>
                <rect x="5" y="11" width="14" height="9" rx="2.5" />
                <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0" style={{ transformOrigin: "15.5px 11px", transform: on(T.lock) ? "none" : "rotate(35deg) translateY(-2px)", transition: "transform .4s cubic-bezier(.3,1.6,.5,1)" }} />
              </svg>
            </span>
            <div>
              <div className="text-sm font-bold">{on(T.lock) ? "Locked onchain" : "Waiting for approval"}</div>
              <div className="text-xs">Celo · TendlyAllowance</div>
            </div>
          </div>
          <ul className="mt-5 space-y-3 text-sm">
            {rows.map((r, i) => (
              <li key={r} className={`flex items-center gap-2.5 transition-opacity duration-300 ${on(T.rows[i]) ? "opacity-100" : "opacity-40"}`}>
                <Check on={on(T.rows[i])} /> {r}
              </li>
            ))}
          </ul>
          <p className="mt-5 rounded-xl bg-raised px-3 py-2 text-xs leading-snug">
            The agent&apos;s key can only trigger this rule. It can&apos;t change the amount or the child.
          </p>
        </div>

        <div className="hidden md:flex"><Link p={p2} /></div>
        <div className="md:hidden"><Link p={p2} vertical /></div>

        {/* 3. Ada's phone */}
        <div className="mx-auto w-full max-w-[230px]">
          <div className="h-full rounded-[2.2rem] bg-[#0f1f17] p-2 shadow-[0_24px_60px_-28px_rgba(15,31,23,0.55)]">
            <div className="light relative flex h-full min-h-[360px] flex-col overflow-hidden rounded-[1.8rem] bg-bg px-4 pt-3 pb-4">
              <div className="flex items-center justify-between text-[10px] font-bold"><span>9:00</span><span className="h-3.5 w-14 rounded-full bg-[#0f1f17]" /><span>●●●</span></div>
              {/* notification */}
              <div className={`absolute inset-x-2 top-8 z-10 rounded-2xl border border-line bg-bg p-2.5 shadow-lg transition-all duration-500 ${
                on(T.paid) ? "translate-y-0 opacity-100" : "-translate-y-6 opacity-0"}`}>
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0f1f17]"><Leaf className="h-4 w-4" /></span>
                  <div className="min-w-0 text-[11px] leading-tight">
                    <div className="font-bold">Tendly · now</div>
                    <div>+₦15,000 cNGN, your allowance 🎉</div>
                  </div>
                </div>
              </div>
              <div className="mt-14 text-xs font-semibold">Ada&apos;s wallet</div>
              <div className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums">₦{balance.toLocaleString("en-US")}</div>
              <div className="text-[11px]">cNGN on Celo</div>
              <div className="mt-5 text-[11px] font-bold">Activity</div>
              <div className={`mt-2 flex items-center gap-2 rounded-xl bg-raised p-2 transition-all duration-500 ${show(T.paid + 3)}`}>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-naira text-xs font-extrabold text-white">₦</span>
                <div className="min-w-0 flex-1 text-[11px] leading-tight"><div className="font-bold">Allowance</div><div>Friday · from Mum</div></div>
                <span className="text-[11px] font-bold text-naira">+15,000</span>
              </div>
              <div className="mt-2 flex items-center gap-2 rounded-xl p-2 opacity-50">
                <span className="h-7 w-7 rounded-full bg-raised" />
                <div className="flex-1 space-y-1"><div className="h-2 w-16 rounded bg-raised" /><div className="h-2 w-10 rounded bg-raised" /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
