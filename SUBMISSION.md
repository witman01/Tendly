# Tendly: submission

**Live:** https://tendly-nine.vercel.app · **Repo:** https://github.com/witman01/Tendly
**Tracks:** Altana Smart Agentic Wallets (main) · Stablecoin Corridors (Textile FX, USD₮ → cNGN)

## One line

A parent types "Send 15,000 cNGN every Friday to Ada". From then on, an always-on agent pays the allowance on time from the parent's own wallet, and it can't do anything else.

## The problem

Parents abroad and busy parents at home pay pocket money and school money by hand, every week, from banking apps that charge fees, forget, or need the parent awake and online. Handing the job to an app usually means handing it the money. Tendly keeps the money in the parent's wallet and gives the agent one job only.

## How it works

1. **Wallet.** The parent creates an Altana passkey wallet: no seed phrase, and Tendly never holds the key.
2. **Instruct.** One plain sentence. A deterministic parser reads it back ("15,000 cNGN to Ada, every Friday, until 1 June"). If anything is unclear, it asks.
3. **Approve.** The first passkey prompt writes the rule to the `TendlyAllowance` contract. The second grants the agent an Altana session key.
4. **Pay.** The agent runs every few minutes, finds payments that are due and calls `pay(id)`. It sends nothing else.
5. **Watch.** The dashboard shows each child, the next payment, how many payments the wallet can cover, and a history of every payment, refusal and top-up alert.
6. **Stop.** One transaction cancels the rule and takes back the approval. Another removes the agent's key.

## Why the agent can't misbehave

An Altana session key can be limited to a contract and a function, but not to a recipient. So the recipient, amount and schedule live onchain:

| Limit | Enforced by |
| --- | --- |
| The agent may only call `pay(uint256)` on Tendly's contract | Altana session permissions |
| Child, token, amount and schedule fixed | `TendlyAllowance` |
| One payment per period; missed periods are skipped, never doubled | `TendlyAllowance` |
| Spend caps on the payment token and on fees, per period | Altana spend caps |
| End date | Contract and session expiry |

The dashboard has a **"Try to break it"** panel. It uses the real session key to attempt a transfer to a stranger and an early second payment, and shows that the chain refuses both.

`TendlyAllowance` has no owner and never holds funds.

## Stablecoin corridor (Textile FX)

A parent who holds dollars still pays in naira. When a cNGN payment is due and the wallet is short of cNGN but holds USD₮, the agent:
- requests a firm Textile FX quote for exactly the missing cNGN;
- settles it from the parent's wallet in one tagged transaction;
- pays the child.

The session key may also call Textile's settlement contracts and approve USD₮, under a USD₮ cap. Parents can also convert by hand from the Top up screen.

## Onchain (Celo mainnet)

- **Contract** `TendlyAllowance`: [0x1195550a6729d4b769c2a932e29af3ad9f6f0640](https://celoscan.io/address/0x1195550a6729d4b769c2a932e29af3ad9f6f0640), verified.
- **ERC-8004 agent #10276:**
  - Agent page: https://8004scan.io/agents/celo/10276
  - Registered from the agent wallet `0x63030539db44D5A057899ce17bC5350dC0Ce1Ecb`.
  - Registration file: https://tendly-nine.vercel.app/agent.json
- **Attribution (ERC-8021):**
  - Every transaction Tendly sends through Altana carries `altana,tendly,celo_ecae7e7d6d24`: allowance setup, payments, conversions and stop.
  - Registration tx: [0xe8637b1e…2f01](https://celoscan.io/tx/0xe8637b1e3f0d1517a0d195fa6059a7db146d0881778e51766f7a8957201f2e01)

- **Setup cost on mainnet:** Altana charges a one-time $0.50 key registration fee, in CELO, on a wallet's first transaction. Granting the agent's key skips the registry entry (`register: false`), so it costs gas only.

## Architecture

- **Website:** Next.js 15 on Vercel. Wallets, passkeys and session keys come from the `@altananetwork/sdk`. Fees are paid from the parent's wallet through Altana's relayer.
- **Contract:** Solidity, Hardhat, with tests (`npm run test:contract`).
- **Agent:**
  - `/api/cron` makes one pass over every active allowance; GitHub Actions calls it every 5 minutes.
  - It pays only when due.
  - If the wallet is short, it logs one plain message per due date instead of retrying.
  - It backs off 10 minutes after a failed payment.
- **Data:** Turso (hosted SQLite).
  - Session keys are encrypted at rest (AES-256-GCM).
  - The API credential is a random id held only in the parent's browser.

## Real user

- **Who:** Acom Matthew, a friend in Canada, outside the team. He set up his own Celo wallet on his phone (`0x184Fe64d7bfC9b2681f3B4aAC09cbD1dbE1F3491`).
- **The job:** "Send 0.5 USDT every day to Acom": a daily allowance sent across borders from a Tendly parent wallet, with nobody pressing send.
  - [Rule creation tx](https://celoscan.io/tx/0x26af3744c8be7c4d1b6f42de1a9bf96755305d26c4e66884d4266153576b26e6). Receipt: `docs/receipt-acom.png`.
- **First payment:** 0.5 USDT reached Acom on 6 Dec 2026 at 09:49 WAT, signed by the agent's session key and carrying the attribution tag ([tx](https://celoscan.io/tx/0x3e622477f3b8ccf478f5f990fec0a2572f95bb11a29e48ff52372cffe0644e01)). It was due at 09:00; the GitHub Actions scheduler started late. The rule keeps paying daily until 6 Mar 2027.

Before Acom, we tested the whole flow by paying our own wallet. That rule was stopped onchain ([cancel tx](https://celoscan.io/tx/0xe91b8307e0df6db421e7602d4342b65fe4fb21e6432709453c88bbf4ba6050f3)) so that only real recipients are paid.

## What's next

- A Self Agent ID badge on mainnet rules (already built: it proves a unique adult and is checked at every payment).
- WhatsApp or SMS alerts when the wallet runs low.
- More corridors (USD₮ → KES and GHS) as Textile adds pairs.
