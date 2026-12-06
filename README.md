<div align="center">

# tendly

**An always-on agent that pays an allowance from one plain sentence.**<br/>
**You keep the wallet · the limits live onchain · stop it in one tap.**

### [▶ Try it live: tendly-nine.vercel.app](https://tendly-nine.vercel.app)

Built for Celo's *Agents Open for Business* hackathon · ERC-8004 agent [#10276](https://8004scan.io/agents/celo/10276)

![Celo mainnet](https://img.shields.io/badge/Celo-mainnet-FCFF52?labelColor=0f1f17)
![Altana](https://img.shields.io/badge/wallets-Altana%20passkeys%20·%20session%20keys-3e5a3f)
![ERC-8004](https://img.shields.io/badge/ERC--8004-agent%20%2310276-0f1f17)
![ERC-8021](https://img.shields.io/badge/ERC--8021-every%20tx%20tagged-6b7f67)
![Tests](https://img.shields.io/badge/contract%20tests-7%20passing-4F7D2C)
![Track](https://img.shields.io/badge/track-Altana%20Smart%20Agentic%20Wallets-d6e36f?labelColor=0f1f17)

</div>

![Tendly home page: Allowances that pay only your child](docs/screenshots/hero.jpg)

A parent types **"Send 15,000 cNGN every Friday to Ada"**. Tendly reads it
back, the parent approves it twice with a passkey, and from then on an agent
pays the allowance on time from the parent's own wallet. The agent's key can
do exactly one thing: trigger that payment. The child, the amount, the
schedule and the end date are fixed in a contract on Celo, so the agent can't
change them, and nobody else can either.

## Contents

| | |
|---|---|
| [The problem](#the-problem) | [What the contract does](#what-the-contract-does) |
| [Why we built it](#why-we-built-it) | [Safety](#safety) |
| [Use cases](#use-cases) | [Live on Celo mainnet](#live-on-celo-mainnet) |
| [How it works](#how-it-works) | [The experience](#the-experience) |
| [Architecture](#architecture) | [Run it](#run-it) |

---

## The problem

![The problem: allowances are a weekly chore, and chores get skipped](docs/screenshots/problem.jpg)

Allowances, pocket money and school money are small, regular payments, and
in most families they are still sent by hand: a bank transfer every Friday, a
reminder from the child, a fee from the app, a week the parent forgets.

| Problem today | With Tendly |
|---|---|
| The parent has to remember every payday | The agent pays on schedule; the parent sets it up once |
| Missed weeks and irregular amounts confuse kids | Same amount, same day, every period; missed periods are skipped, never doubled |
| Automating it means handing an app your money | The money stays in the parent's own passkey wallet; Tendly never holds the key |
| A bot with a wallet key can send money anywhere | The agent's key may only call `pay()`; the recipient is fixed in the contract |
| Bank transfers across borders are slow and costly | Stablecoins on Celo arrive in seconds for a fraction of a cent |
| Stopping a standing order takes paperwork | One transaction stops it, and another removes the agent's key |

## Why we built it

Agents are getting good at doing jobs for people, but the jobs that move
money are the ones people trust them with least, and for good reason: an
agent with a wallet key can usually do anything with that wallet.

We wanted to show the opposite: an agent that is **useful because it is
limited**. A family allowance is the smallest real example of that. It
happens every week, everyone understands it, and the rules are simple enough
to write onchain: who gets paid, how much, how often and until when. If an
agent can be trusted with that, without holding anyone's money and without
being able to break the rule, the same pattern works for rent, savings and
payroll.

> **One sentence in. Rules the chain enforces. An agent that can only do its one job.**

## Use cases

| | Use case | In one line |
|---|---|---|
| ₦ | **Weekly allowance** | "15,000 cNGN every Friday to Ada", paid without a reminder |
| ✈ | **Family abroad** | A parent overseas pays a child at home in stablecoins, on time, across borders |
| ✎ | **School and transport money** | A fixed amount every school day, ending when term ends |
| ⌂ | **Support for a relative** | A monthly amount to a parent or sibling that stops on a date you choose |
| ◎ | **Savings habit** | Pay a fixed amount into a child's own wallet every week |
| ⇄ | **Pay in dollars, they get naira** | Hold USD₮; the agent converts just enough to cNGN on Textile FX before each payment |

## How it works

![How it works: one sentence in, every Friday handled](docs/screenshots/how-it-works.jpg)

| Step | | What happens |
|---|---|---|
| 1 | **Wallet** | The parent creates an Altana passkey wallet: fingerprint, face or PIN, no seed phrase. Tendly never sees the key |
| 2 | **Instruct** | One plain sentence. A deterministic parser reads it back ("0.5 USDT every day at 09:00 to Acom") and asks if anything is unclear |
| 3 | **Approve** | Passkey prompt one writes the rule to `TendlyAllowance` and approves only what the rule can ever spend. Prompt two grants the agent an Altana session key |
| 4 | **Pay** | Every 5 minutes the agent checks which payments are due and calls `pay(id)`. The contract moves the money from the parent's wallet to the child |
| 5 | **Watch** | The dashboard shows each child, how many payments the wallet covers, and a history of payments, refusals and low-balance alerts |
| 6 | **Stop** | One transaction cancels the rule and takes back the approval. A second removes the agent's key |

## Architecture

```mermaid
sequenceDiagram
    autonumber
    participant P as Parent<br/>(browser, passkey)
    participant W as Parent's Altana wallet<br/>(Celo)
    participant T as TendlyAllowance<br/>(contract)
    participant A as Tendly agent<br/>(session key)
    participant C as Child's wallet

    P->>P: "Send 0.5 USDT every day to Acom"<br/>parsed and read back
    P->>W: passkey 1: approve token + createRule(child, amount, schedule, end)
    W->>T: rule stored onchain
    P->>W: passkey 2: grant session key<br/>may call pay() only, daily fee caps, expiry
    loop every 5 minutes
        A->>T: getRule(id): is a payment due?
        A->>W: execute pay(id) with the session key (tagged)
        W->>T: pay(id)
        T->>C: transferFrom(parent, child, amount)
    end
    A--xC: transfer to anyone else: refused by the session permissions
    A--xT: second payment in the same period: NotDue
    P->>T: cancelRule(id): payments stop at once
```

| Component | Built with | Role |
|---|---|---|
| `contracts/` | Solidity, Hardhat | `TendlyAllowance`: the rule, the schedule, one payment per period, and 7 tests |
| `app/` | Next.js 15, React 19, Tailwind 4 | The website, the parent's dashboard and the API |
| `lib/parent.ts` | `@altananetwork/sdk`, viem | Everything the parent's browser signs: wallet, rule, session key, stop |
| `lib/server/agent.ts` | `@altananetwork/sdk`, viem | The agent: finds due payments, pays with the session key, logs plain-language history |
| `app/api/cron` | Vercel + GitHub Actions | One pass of the agent, called every 5 minutes |
| `lib/server/db.ts` | Turso (libSQL) | Allowances, history and session keys, encrypted with AES-256-GCM |
| `lib/server/textile.ts` | Textile FX API | USD₮ → cNGN quotes and settlement for the corridor |

## What the contract does

`TendlyAllowance` at [`0x1195550a6729d4b769c2a932e29af3ad9f6f0640`](https://celoscan.io/address/0x1195550a6729d4b769c2a932e29af3ad9f6f0640), verified on Celoscan. It has no owner and never holds funds.

| Method | Who can call | What it does |
|---|---|---|
| `createRule(child, token, amount, frequency, firstDue, expiry, agent)` | The parent | Stores the rule. Rejects a zero amount, the parent or the contract as the child, and bad dates |
| `pay(id)` | The parent's wallet (the agent acts through its session key) | Pays `amount` from the parent to the fixed child, once per period, only when due and before the end date |
| `cancelRule(id)` | The parent | Stops the rule at once |
| `getRule(id)` | Anyone | Parent, child, token, amount, schedule, next due date, end date, status |

**Unit tests** (`npm run test:contract`, 7 passing)

| Test | Checks |
|---|---|
| `weekly: pays once per period, only the child, and only when due` | The core rule |
| `missed periods are skipped, not paid in bulk` | A paused agent never pays a backlog |
| `monthly keeps the same day across short months and year end` | Calendar edge cases |
| `strangers cannot pay or cancel; cancel and expiry stop payments` | Only the parent's wallet acts |
| `Self proof is required to create, and again at every payment` | Optional proof-of-adult badge |
| `a rule without a Self proof still pays, and the registry is never consulted` | The badge stays optional |
| `rejects malformed rules` | Bad input never becomes a rule |

## Safety

![Safety: the agent can only do what you allowed](docs/screenshots/safety.jpg)

An Altana session key can be limited to a contract and a function, but not to a transfer's recipient. That is why the rule lives in a contract.

| Threat | What stops it |
|---|---|
| The agent sends money to someone else | Its key may only call `pay(uint256)` on Tendly's contract (Altana session permissions) |
| The agent pays more, or more often | Amount and schedule are fixed in the contract; one payment per period |
| The agent pays a backlog after downtime | Missed periods are skipped, not paid in bulk |
| The agent drains the wallet on fees | Daily fee caps on the session key (1 USDC and 1 CELO) |
| The agent's server is compromised | It holds no funds and can only trigger payments that are already due to the fixed child |
| The parent changes their mind | `cancelRule(id)` stops payments in one transaction; the key expires on the end date anyway |
| A stranger calls `pay` or `cancelRule` | `NotParent`: only the parent's wallet can |

The dashboard has a **"Try to break the rules"** panel: it uses the real session key to send money to a stranger and to pay early, and shows that the chain refuses both.

## Live on Celo mainnet

| | |
|---|---|
| **Website** | [tendly-nine.vercel.app](https://tendly-nine.vercel.app) |
| **Contract** | [`0x1195…0640`](https://celoscan.io/address/0x1195550a6729d4b769c2a932e29af3ad9f6f0640), verified |
| **Agent identity (ERC-8004)** | [#10276](https://8004scan.io/agents/celo/10276), from wallet `0x63030539db44D5A057899ce17bC5350dC0Ce1Ecb`; registration file at [`/agent.json`](https://tendly-nine.vercel.app/agent.json) |
| **Attribution (ERC-8021)** | `celo_ecae7e7d6d24` on every transaction Tendly sends: rules, payments, conversions and stops |
| **Agent schedule** | Every 5 minutes, through GitHub Actions calling `/api/cron` |

**A real allowance, onchain**

| What | Proof |
|---|---|
| Acom Matthew, a friend in Canada, receives 0.5 USD₮ a day from a Tendly parent wallet | [Rule created](https://celoscan.io/tx/0x26af3744c8be7c4d1b6f42de1a9bf96755305d26c4e66884d4266153576b26e6) |
| First automatic payment to Acom: 0.5 USD₮, signed by the agent's session key, nobody pressed send | [Payment](https://celoscan.io/tx/0x3e622477f3b8ccf478f5f990fec0a2572f95bb11a29e48ff52372cffe0644e01) |
| The first test rule, which paid our own wallet, was stopped so only real recipients are paid | [Rule cancelled](https://celoscan.io/tx/0xe91b8307e0df6db421e7602d4342b65fe4fb21e6432709453c88bbf4ba6050f3) |
| The agent registered its identity from its own wallet, tagged | [Registration](https://celoscan.io/tx/0xe8637b1e3f0d1517a0d195fa6059a7db146d0881778e51766f7a8957201f2e01) |

<img src="docs/receipt-acom.png" alt="Tendly receipt: 0.5 USDT every day to Acom" width="280" />

## The experience

| | |
|---|---|
| ![Create a passkey wallet](docs/screenshots/create-wallet.jpg) | ![Tell Tendly what to do in one sentence](docs/screenshots/instruct.jpg) |
| **Wallet.** Fingerprint, face or PIN. No seed phrase, no extension. | **Instruct.** One sentence, read back in plain words before anything is signed. |
| ![Approve it once: amount, recipient, end date](docs/screenshots/approve.jpg) | ![The dashboard: wallet, children and history](docs/screenshots/dashboard.jpg) |
| **Approve.** Two passkey prompts, with what the agent can and can't do spelled out. | **Dashboard.** How many payments the wallet covers, and one tab per child. |

![Why Tendly: parental control, not general finance](docs/screenshots/why-tendly.jpg)

| Feature | Details |
|---|---|
| **Several children** | One tab per allowance; "+ Add a child" sets up the next one |
| **Funding alerts** | "Enough for N more payments"; if the wallet is short, the agent waits and says so once instead of retrying |
| **Top up** | Copy the address, send from a browser wallet, or convert USD₮ to cNGN |
| **Receipts** | A printed receipt for every allowance and payment, with the transaction |
| **History** | Payments, refusals, conversions and alerts, each linked to the transaction |
| **Self badge** | Optional: prove a unique adult with Self, checked by the contract at every payment |

## Stablecoin corridor (Textile FX)

A parent who holds dollars still pays in naira. When a cNGN payment is due and the wallet is short of cNGN but holds USD₮, the agent asks Textile FX for a firm quote for exactly the missing cNGN, settles it from the parent's wallet in one tagged transaction, then pays. The session key may also call Textile's settlement contracts and approve USD₮, capped per period. It switches on once `TEXTILE_API_KEY` is set. Code: `lib/server/textile.ts`, `app/api/fx`.

## Run it

| What | Command |
|---|---|
| Install | `npm install` and `npm --prefix contracts install` |
| Create keys | `npm run setup` (writes `.env.local`) |
| Contract tests | `npm run test:contract` |
| Website | `npm run dev`, then open http://localhost:3333 |
| Agent loop | `npm run agent` (the same pass as `/api/cron`, every 30 seconds) |
| Deploy the contract | `npm run deploy:mainnet` (saves the address to `.env.mainnet`) |
| Register the agent | `npm run register:mainnet` (ERC-8004, tagged) |

Needs Node 24. Mainnet settings go in `.env.mainnet`: `NEXT_PUBLIC_NETWORK=mainnet`, the contract address, the agent id and your `NEXT_PUBLIC_CELO_CODE`.

**Hosting:** the website and API run on Vercel with `AGENT_KEY_SECRET`, `CRON_SECRET` and the Turso database (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`). `.github/workflows/agent.yml` calls `/api/cron` every 5 minutes with the repository secrets `APP_URL` and `CRON_SECRET`.

<details>
<summary>Developing on Celo Sepolia instead</summary>

Without `NEXT_PUBLIC_NETWORK=mainnet` the app uses Celo Sepolia, for development only. `npm run deploy:contract` deploys there. Test money: https://faucet.celo.org/celo-sepolia. cNGN has no Sepolia deployment, so naira means Mento's NGNm.
</details>

## Repository

| Path | What |
|---|---|
| `contracts/` | `TendlyAllowance.sol` and its tests |
| `app/` | Home page, the parent app (`/app`), the API and `/agent.json` |
| `components/` | Home page sections, the receipt printer, the flow diagram |
| `lib/` | Config, the sentence parser, the parent's onchain actions, the agent |
| `scripts/` | Setup, contract deploy, ERC-8004 registration, the local agent loop |
| `docs/` | Screenshots and receipts |
| `SUBMISSION.md` | The hackathon write-up |

## Limits

| Limit | Note |
|---|---|
| Setup fee | Altana charges a one-time $0.50 key registration fee, in CELO, on a new wallet's first transaction. Granting the agent's key skips the registry entry, so it costs gas only |
| Untagged grant | Altana does not tag the transaction that grants the agent's key; rules, payments, conversions and stops are tagged |
| Textile FX | Built and wired in; switches on once a Textile API key is set |
| Agent timing | Payments go out within about 5 minutes of the due time (the cron interval) |
| Audit | The contract has not been audited |
