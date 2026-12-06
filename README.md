# Tendly

An always-on agent that pays a child's allowance from one plain sentence: "Send 15,000 cNGN every Friday to Ada."
The parent keeps the wallet. The limits live onchain, so the agent can't change them.

Live on Celo mainnet: https://tendly-nine.vercel.app

<img src="docs/receipt-acom.png" alt="Tendly receipt: 0.5 USDT every day to Acom, set up on Celo mainnet" width="300" />

*A real allowance on Celo mainnet: 0.5 USD₮ a day to Acom, a friend in Canada, paid by the agent from the parent's own wallet ([rule creation tx](https://celoscan.io/tx/0x26af3744c8be7c4d1b6f42de1a9bf96755305d26c4e66884d4266153576b26e6)).*

## How it works

1. **Wallet.** The parent creates an Altana passkey wallet. No seed phrase, and Tendly never holds its key.
2. **Age.** The parent confirms they are 18+. Optionally they add a Self badge: one scan creates a Self Agent ID that proves a unique adult (not parenthood). A typed age proves nothing; a Self badge does.
3. **Instruct.** A deterministic parser reads the sentence and repeats it back. If anything is unclear, it asks.
4. **Approve.** The first passkey prompt writes the rule to `TendlyAllowance`. The second gives the agent an Altana session key.
5. **Pay.** The agent checks every 30 seconds and calls `pay(id)` when a payment is due.
6. **Stop.** One transaction cancels the rule and takes back the token approval. A second removes the agent's key.

## Why there is a contract

An Altana session key can be limited to a contract and a function, but not to a transfer's recipient.
A key allowed to call `transfer` could therefore pay anyone, up to its cap.

| Limit | Enforced by |
| --- | --- |
| Agent may only call `pay(uint256)` | Altana session permissions |
| Child, token, amount and schedule are fixed | `TendlyAllowance` |
| One payment per period; missed periods are skipped | `TendlyAllowance` |
| If the rule has a Self badge: the parent's proof is valid, checked at creation and every payment | `TendlyAllowance` and the Self registry |
| Network fees: at most 1 USDC and 1 CELO a day (plus the payment itself if it is in USDC) | Altana spend caps |
| End date | Both |

`TendlyAllowance` has no owner and never holds funds.

## On Celo mainnet

Tendly runs on **Celo mainnet** at https://tendly-nine.vercel.app.

| | |
| --- | --- |
| Contract `TendlyAllowance` | [`0x1195550a6729d4b769c2a932e29af3ad9f6f0640`](https://celoscan.io/address/0x1195550a6729d4b769c2a932e29af3ad9f6f0640) (verified) |
| ERC-8004 agent | [#10276](https://8004scan.io/agents/celo/10276), wallet `0x63030539db44D5A057899ce17bC5350dC0Ce1Ecb` |
| Attribution tag | `celo_ecae7e7d6d24` on every transaction Tendly sends |
| Tokens | USD₮, USDC and cNGN; network fees in USDC or CELO |

## Run it yourself

Needs Node 24.

```bash
npm install
npm --prefix contracts install
npm run setup            # creates .env.local with new keys
npm run test:contract    # contract tests on a local chain
npm run dev              # http://localhost:3333
npm run agent            # in a second terminal: the always-on agent
```

Mainnet settings go in `.env.mainnet` (`NEXT_PUBLIC_NETWORK=mainnet`, the contract address, the agent id and your `NEXT_PUBLIC_CELO_CODE`). To deploy your own copy: `npm run deploy:mainnet`, then `npm run register:mainnet`.

<details>
<summary>Developing on Celo Sepolia instead</summary>

Without `NEXT_PUBLIC_NETWORK=mainnet` the app uses Celo Sepolia, for development only. `npm run deploy:contract` deploys there.
- Test money comes from https://faucet.celo.org/celo-sepolia.
- The Self badge accepts mock passports only.
- cNGN has no Sepolia deployment, so naira means Mento's NGNm.
</details>

## Stablecoin corridor: pay in USD₮, the child gets naira (Textile FX)

A parent who holds dollars still pays their child in naira:

- **The agent converts on its own.** When a cNGN payment is due and the wallet is short of cNGN but holds USD₮, the agent asks Textile FX for a firm quote for exactly the missing cNGN, settles it from the parent's wallet in one transaction, then pays.
- **The parent can convert by hand.** Top up → "Have USD₮? Convert it to cNGN", signed with the passkey.
- **The agent's key stays bounded.** On mainnet, for a cNGN allowance, the key may also call Textile's settlement contracts (the reactor and the vault executor) and approve USD₮. Its USD₮ spending is capped per period at the allowance ÷ 1,000. Everything else stays as before: `pay()` only, a cNGN cap, fee caps and an expiry.
- **Textile FX runs on Celo mainnet only.** It switches on when `NEXT_PUBLIC_NETWORK=mainnet` and `TEXTILE_API_KEY` is set (a partner key from app.textilecredit.com). Code: `lib/server/textile.ts`, `app/api/fx`.

## Agent identity and attribution

- **ERC-8004.** Tendly's agent is registered in the Celo Identity Registry from its own wallet: `npm run register:agent`. Its registration file is served at `/agent.json`. On Celo mainnet it is agent #10276 (https://8004scan.io/agents/celo/10276), from wallet `0x63030539db44D5A057899ce17bC5350dC0Ce1Ecb`.
- **Mainnet contract.** `TendlyAllowance` at `0x1195550a6729d4b769c2a932e29af3ad9f6f0640` (verified on Celoscan). The live site runs on mainnet.
- **Attribution tags (ERC-8021).** Every transaction Tendly sends through Altana carries `altana,tendly`, plus the hackathon code from `NEXT_PUBLIC_CELO_CODE`. The ERC-8004 registration is tagged the same way.

## Hosting

- **Website and API:** Vercel. Set `NEXT_PUBLIC_TENDLY_ADDRESS`, `AGENT_KEY_SECRET` and `CRON_SECRET`.
- **Database:** Turso (hosted SQLite), via `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Without them the app uses the local file `data/tendly.db`.
- **Agent:** `/api/cron` runs one pass over every active allowance. The GitHub Actions workflow in `.github/workflows/agent.yml` calls it every 5 minutes. It needs the repository secrets `APP_URL` and `CRON_SECRET`. Locally, `npm run agent` runs the same pass every 30 seconds.

## Current limits

- Textile FX conversion switches on once a Textile API key is set.
- Altana charges a one-time $0.50 key registration fee, in CELO, on a new wallet's first transaction.
- Altana does not tag the transaction that grants the agent's key; the allowance, payment, conversion and stop transactions are tagged.
- Session keys in the agent's database are encrypted with AES-256-GCM.
- The contract has not been audited.
