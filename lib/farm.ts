// Farm plans: what a reader actually does, per protocol, with the cost and the clock on it.
//
// A plan is six steps, and every step is built from the protocol's own record — its name,
// its category, the first chain it runs on, its TVL (which sets the capital tier), its age
// (which sets the holding window) and its seven-day change (which can add a caution).
// The category playbooks below are the only hand-written part, and they are actions, not
// names: the same lending playbook serves every lending protocol, filled with that
// protocol's own figures. Each step is one string, "action. Cost: ... Time: ...", kept
// inside the gate's 20..600 characters by construction and checked again in lib/model.ts.

import type { Protocol } from './snapshot.ts';

/** The gas a round of transactions costs on a chain, as the plans state it. */
function gasFor(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'about $6-15 of mainnet gas per transaction';
    case 'Bitcoin':
      return 'about $1-3 of BTC network fees per transaction';
    case 'Tron':
      return 'under $1 of TRX fees per transaction';
    case 'Bittensor':
      return 'about $1 of TAO fees per transaction';
    case 'Algorand':
      return 'under $0.10 of ALGO fees per transaction';
    default:
      return 'under $1 of gas per transaction';
  }
}

/** The gas asset a wallet on a chain is funded with. */
function gasAsset(chain: string): string {
  switch (chain) {
    case 'Ethereum':
    case 'Arbitrum':
    case 'Base':
    case 'Optimism':
    case 'Polygon':
    case 'Linea':
    case 'Scroll':
      return 'ETH';
    case 'Solana':
      return 'SOL';
    case 'Bitcoin':
      return 'BTC';
    case 'Tron':
      return 'TRX';
    case 'Binance':
      return 'BNB';
    case 'Avalanche':
      return 'AVAX';
    case 'Sui':
      return 'SUI';
    case 'Algorand':
      return 'ALGO';
    case 'Bittensor':
      return 'TAO';
    default:
      return "the chain's gas token";
  }
}

/** Capital for one farm position, from the protocol's TVL: bigger books need a bigger footprint to register. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 500;
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 150;
  if (tvl >= 10_000_000) return 100;
  return 50;
}

/** The holding window, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(ageDays: number | null): number {
  if (ageDays === null) return 45;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** One category's playbook: the core position, the second qualifying action, and its named risk. */
interface Playbook {
  core: (name: string, chain: string, capital: number) => string;
  depth: (name: string, chain: string, capital: number) => string;
  risk: string;
}

const usd = (n: number): string => `$${n}`;

const PLAYBOOKS: Record<string, Playbook> = {
  Lending: {
    core: (n, c, k) => `Supply ${usd(k)} of USDC to ${n} on ${c} from its own app, in the largest stablecoin market it lists, and leave the supply position open`,
    depth: (n, c, k) => `Borrow about 30% against the supply on ${n} — never more than half the borrow limit — and re-supply the borrowed stablecoin, so the wallet shows both sides of the market`,
    risk: 'liquidation: keep the health factor above 1.6 and top up collateral after any sharp market drop',
  },
  Dexs: {
    core: (n, c, k) => `Provide ${usd(k)} of liquidity to the deepest stablecoin or ETH pair on ${n} on ${c}, in a mid-width range if the pool is concentrated, and keep the position open`,
    depth: (n, c) => `Route a few swaps a week through ${n} on ${c} with the same wallet, varying the pairs, so the wallet reads as a trader and not only a liquidity provider`,
    risk: 'impermanent loss: favour stable or correlated pairs, and rebalance the range when price leaves it',
  },
  'Risk Curators': {
    core: (n, c, k) => `Deposit ${usd(k)} of USDC into a vault curated by ${n} on ${c} — pick its largest stablecoin vault — and keep the vault shares in the wallet`,
    depth: (n, c, k) => `Split a second ${usd(Math.round(k / 2))} into a different ${n} vault on ${c} (a second asset or a second chain it curates), so the wallet holds two distinct curator positions`,
    risk: 'curator and vault risk: a vault can take losses its curator misjudges, so read the vault\'s own risk page before sizing up',
  },
  'Onchain Capital Allocator': {
    core: (n, c, k) => `Deposit ${usd(k)} of USDC into ${n}'s flagship vault on ${c} and keep the shares; allocator vaults count depositors, not traders`,
    depth: (n, c, k) => `Add a second position of ${usd(Math.round(k / 2))} in another ${n} vault or on a second chain it runs on, and claim any vault rewards into the same wallet`,
    risk: 'strategy risk: the allocator moves funds between venues, so check its strategy page monthly and exit any vault whose strategy changed',
  },
  RWA: {
    core: (n, c, k) => `Mint or buy ${usd(k)} of ${n}'s yield-bearing asset on ${c} through its own app and hold it in the wallet — RWA positions are scored on holding, not turnover`,
    depth: (n, c, k) => `Use the minted asset where ${n} integrates it — as collateral or in a listed pool on ${c} — with about half the position, so the wallet shows the asset at work`,
    risk: 'redemption terms: RWA assets can redeem on a schedule rather than instantly, so keep the other half liquid',
  },
  Yield: {
    core: (n, c, k) => `Deposit ${usd(k)} of the stablecoin or ETH asset ${n} takes on ${c} into its main yield position and keep the receipt token`,
    depth: (n, c) => `Restake or re-deposit the receipt where ${n} lists an integration on ${c}, or split the deposit across two of its positions, so the wallet compounds in two places`,
    risk: 'yield compression: rates that print high at deposit usually fall, so judge the position monthly rather than by its first week',
  },
  'Yield Aggregator': {
    core: (n, c, k) => `Deposit ${usd(k)} of USDC into ${n}'s largest auto-compounding vault on ${c} and keep the vault shares`,
    depth: (n, c) => `Open a second, smaller vault position on ${n} in a different asset on ${c}, and harvest rewards from both into the same wallet`,
    risk: 'vault strategy changes: aggregators rotate strategies, so skim the vault\'s strategy note before each top-up',
  },
  CDP: {
    core: (n, c, k) => `Open a vault on ${n} on ${c}: deposit ${usd(k)} of ETH or its accepted collateral and mint its stablecoin at no more than a third of the maximum`,
    depth: (n, c, k) => `Park the minted stablecoin in ${n}'s own stability or savings pool on ${c}, so the wallet both mints and holds the stablecoin`,
    risk: 'liquidation: keep the collateral ratio at least twice the minimum and set a price alert on the collateral',
  },
  'Basis Trading': {
    core: (n, c, k) => `Deposit ${usd(k)} of USDC or USDT into ${n} on ${c} to mint its basis-trading asset, and hold the asset rather than trading out of it`,
    depth: (n, c) => `Stake the minted asset in ${n}'s staking contract on ${c} if it offers one, and claim the yield into the same wallet on a weekly rhythm`,
    risk: 'funding-rate risk: a basis book earns less, and can lose, when funding flips negative, so check its reported rate monthly',
  },
  Restaking: {
    core: (n, c, k) => `Restake ${usd(k)} of ETH or a liquid staking token through ${n} on ${c} and keep the restaking receipt in the wallet`,
    depth: (n, c) => `Delegate or allocate the restaked position to an operator or strategy ${n} lists on ${c}, which is the action restaking points programs usually weight`,
    risk: 'lockups and slashing: restaked assets can sit in a withdrawal queue for days and carry slashing exposure, so never restake funds needed sooner',
  },
  Derivatives: {
    core: (n, c, k) => `Deposit ${usd(k)} of USDC as margin on ${n} on ${c} and open one small hedged position (long and short the same asset in equal size)`,
    depth: (n, c) => `Trade a modest amount each week on ${n} — open and close one position — keeping size small and hedged, so volume accrues without directional risk`,
    risk: 'liquidation and fees: hedges still pay funding and fees, so cap weekly volume at what the plan states and watch the margin ratio',
  },
  Insurance: {
    core: (n, c, k) => `Buy ${usd(k)} of cover from ${n} on ${c} against a large protocol you already use, and keep the policy for its full term`,
    depth: (n, c, k) => `Stake ${usd(Math.round(k / 2))} into ${n}'s underwriting pool on ${c} if it offers one, which is the side of an insurer its token plans usually reward`,
    risk: 'pool risk: staked underwriting capital absorbs claims, so stake only what a total loss of that tranche would not hurt',
  },
  Payments: {
    core: (n, c, k) => `Fund a wallet on ${c} with ${usd(k)} and route real payments through ${n} — pay an invoice or move funds between your own wallets with it weekly`,
    depth: (n, c) => `Hold a working balance in ${n} between payments rather than emptying it, since payment products weight retained balances and repeat use`,
    risk: 'custody terms: read whether balances are held by the protocol or self-custodied, and keep working balances small either way',
  },
  Chain: {
    core: (n, c, k) => `Bridge ${usd(k)} of stablecoins to ${c} and hold them there; a chain's own radar case rests on active addresses and retained TVL on ${n}`,
    depth: (n, c) => `Use two or three of the largest apps on ${c} with the same wallet (a swap, a lend, a stake), so the address reads as a resident of the chain, not a passer-by`,
    risk: 'bridge risk: use the chain\'s canonical bridge for size and test with a small amount first',
  },
  'Staking Pool': {
    core: (n, c, k) => `Stake ${usd(k)} of the chain's native asset through ${n} on ${c} and keep the staking position or receipt`,
    depth: (n, c) => `Delegate across two validators or pools ${n} offers on ${c} if it allows it, and claim staking rewards into the same wallet`,
    risk: 'unbonding: staking usually unlocks on a delay of days to weeks, so stake only funds with no near-term use',
  },
  'Collateral Markets': {
    core: (n, c, k) => `Supply ${usd(k)} of an accepted collateral asset to ${n} on ${c} and keep the supply position open`,
    depth: (n, c) => `Post a second collateral type ${n} accepts on ${c}, or enable the supplied asset as collateral for a small borrow you repay within the week`,
    risk: 'collateral haircuts: each asset borrows against a fraction of its value, so read the factor before borrowing',
  },
  'Stablecoin Wrapper': {
    core: (n, c, k) => `Mint ${usd(k)} of ${n}'s wrapped stablecoin on ${c} from the underlying stablecoin and hold the wrapped asset`,
    depth: (n, c) => `Deposit about half the wrapped asset where ${n} lists it earning yield on ${c}, keeping the rest as a plain holding`,
    risk: 'wrapper risk: the wrapped asset is a claim on the protocol, so size it as protocol exposure, not as cash',
  },
  CeDeFi: {
    core: (n, c, k) => `Deposit ${usd(k)} of stablecoins into ${n}'s main earn product on ${c} and keep the position for the full term it states`,
    depth: (n, c) => `Roll the position into a second term or a second product on ${n} when the first matures, so the account shows continuity rather than a single touch`,
    risk: 'counterparty terms: CeDeFi products hold funds off-chain at times, so read the custody and withdrawal terms before depositing',
  },
  'Governance Incentives': {
    core: (n, c, k) => `Deposit ${usd(k)} into the incentivised pool ${n} runs on ${c} and keep the position while the incentive program is live`,
    depth: (n, c) => `Vote in any governance or gauge vote ${n} opens to depositors on ${c}, since incentive programs often weight voters`,
    risk: 'program end dates: incentives stop on a schedule, so note the program\'s end and plan the exit before depositing',
  },
  'Liquidity Manager': {
    core: (n, c, k) => `Deposit ${usd(k)} into an automated liquidity vault ${n} manages on ${c} and keep the vault shares`,
    depth: (n, c) => `Hold a second ${n} vault on a different pair on ${c}, so the wallet is not riding on a single pool\'s fees`,
    risk: 'range risk: managed ranges can sit out of range and earn nothing for stretches, so check the vault\'s in-range share monthly',
  },
  'Leveraged Farming': {
    core: (n, c, k) => `Open a small leveraged farm on ${n} on ${c} with ${usd(k)} of equity at the lowest leverage it offers, in a stablecoin pair`,
    depth: (n, c) => `Repay and reopen the position once during the window rather than letting it sit untouched, since activity, not only size, is usually counted`,
    risk: 'liquidation: leveraged farms liquidate fast in a move, so stay at minimum leverage and in correlated pairs only',
  },
  'Prediction Market': {
    core: (n, c, k) => `Fund ${usd(k)} on ${n} on ${c} and take positions in three liquid markets, sized small, holding at least one to settlement`,
    depth: (n, c) => `Provide liquidity or trade a different market each week on ${n}, keeping total exposure near the funded amount`,
    risk: 'settlement risk: a position can go to zero at resolution, so treat the whole stake as the cost of the farm',
  },
  Indexes: {
    core: (n, c, k) => `Mint ${usd(k)} of ${n}'s main index token on ${c} and hold it; index products weight holders and holding time`,
    depth: (n, c) => `Use the index token as collateral or in a pool where ${n} lists an integration on ${c}, with about half the position`,
    risk: 'tracking and fees: indexes charge a streaming fee and can drift from the basket, so compare its price to the basket monthly',
  },
  Privacy: {
    core: (n, c, k) => `Deposit ${usd(k)} into ${n}'s shielded pool on ${c} from a fresh wallet and leave the funds shielded for the holding window`,
    depth: (n, c) => `Make one shielded transfer between your own wallets through ${n} on ${c}, which is the usage privacy protocols count`,
    risk: 'compliance: keep full records of source and destination of funds, since privacy tooling draws extra scrutiny at exchanges',
  },
};

const DEFAULT_PLAYBOOK: Playbook = {
  core: (n, c, k) => `Deposit ${usd(k)} of USDC into ${n} on ${c} through its own app — its largest market or vault — and keep the position open`,
  depth: (n, c) => `Make a second, different interaction on ${n} on ${c} (a second deposit type, a claim, a vote or a swap), so the wallet shows two kinds of use`,
  risk: 'protocol risk: this is an unaudited-by-you position in a young protocol, so keep the size at the plan\'s tier and no more',
};

function playbookFor(category: string | null): Playbook {
  if (category === null) return DEFAULT_PLAYBOOK;
  return PLAYBOOKS[category] ?? DEFAULT_PLAYBOOK;
}

/** A step as one string: the action, then its cost and time, trimmed into the gate's 20..600 characters. */
function step(action: string, cost: string, time: string): string {
  let s = `${action}. Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  return s;
}

/**
 * One protocol's farm plan: six steps — set up, the core position, a second qualifying
 * action, a weekly cadence, the tracking habit with any momentum caution the record
 * calls for, and the named risk with its exit. All figures come from the protocol's record.
 */
export function farmPlan(p: Protocol, ageDays: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const gas = gasFor(chain);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(ageDays);
  const book = playbookFor(p.category);

  let tracking = `Every week, open ${p.name}'s own app and its points or rewards page if it has one, and screenshot the wallet's standing into a farm log with the dates and amounts`;
  if (p.change_7d !== null && p.change_7d <= -10) {
    tracking += ` — note that ${p.name}'s TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last seven days, so keep this position at the plan's size and do not add to it until the trend turns`;
  } else if (p.change_7d !== null && p.change_7d >= 20) {
    tracking += ` — ${p.name}'s TVL rose ${p.change_7d.toFixed(1)}% this week, so expect company: positions opened into momentum are the ones points programs most often snapshot early`;
  }

  return [
    step(
      `Create a fresh wallet for this farm and fund it on ${chain} with ${gasAsset(chain)} for gas plus the stablecoins the position needs; keep the seed phrase offline and use this wallet for ${p.name} only`,
      gas,
      '10 minutes',
    ),
    step(book.core(p.name, chain, capital), `${usd(capital)} of capital, plus ${gas}`, '15 minutes to set up'),
    step(book.depth(p.name, chain, capital), 'the amounts stated, plus ' + gas, '10 minutes'),
    step(
      `Repeat one small qualifying action on ${p.name} every week — a top-up of $10-25, a claim, or a repeat of the second step — varying the day and the amount so the history reads as use, not scripting`,
      'about $10-25 a week plus ' + gas,
      '10 minutes a week',
    ),
    step(tracking, 'nothing; never pay a third party to "check eligibility" or claim', `${hold} days of holding, 5 minutes a week of logging`),
    step(
      `Mind the named risk — ${book.risk} — and unwind in the reverse order you entered (withdraw, unmint or unstake, then bridge back) once the holding window ends or the protocol announces its snapshot`,
      `${gas} to unwind, and any exit fee ${p.name} itself states`,
      '20 minutes to exit',
    ),
  ];
}
