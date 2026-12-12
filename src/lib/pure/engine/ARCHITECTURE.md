# Engine Module Architecture

The engine is the projection calculator: one pass, year by year, through accumulation (working years) and decumulation (retirement), with per-account tracking, tax estimation and spending strategies. Every module is a pure function with typed inputs and outputs. Rules for changing it: `docs/DESIGN.md` § Engine Modularity.

## Layout

```
index.ts                     public API (the only entry point)
projection.ts                orchestrator: builds context + state, runs the year loop
input-validation.ts          validateEngineInputs: balance checks, rate clamps, setup warnings
opening-state.ts             declareOpeningParts: every account part a flow can target, at the start
opening-parts.ts             the run's opening money: its parts (held, else synthetic); their totals are accounts/opening-totals.ts
opening-cover.ts             a part saved below $0 covered once, at the start, by its side's parts of its parent
lump-sum-targets.ts          the part each lump sum lands on (the one name match)
projection-year-handlers/    one year of work
  context.ts                 immutable run context (buildProjectionContext)
  state.ts                   mutable run state (buildProjectionState)
  pre-year-setup.ts          return rate, profile switches, spending strategy; the first retirement year's spending (UD-01)
  year-phase.ts              the year's phase (UD-02): the one place that decides it; a retirement year's Portfolio-parented balances
  year-salary.ts             a year's salary: its override or raise; the year's pay reads it
  at-work.ts                 who is at work in a year, and the pay left once the people away are out
  contribution-target.ts     a working year's year-0 basis, contribution target and employer match
  contribution-slots.ts      the IRS limits per slot, then the slots routed
  rate-ceiling.ts            the retirement-rate ceiling on the spec slots
  contribution-credits.ts    the totals and overflow, the credits to the balances, the per-account spread
  goal-draws.ts              a gap year's draw and the brokerage goal draws
  year-end-accounts.ts       the per-account rows and the year-end balances
  accumulation-year.ts       runAccumulationYear
  working-year-flows.ts      runWorkingYearFlows: contributions credited and spread, the gap draw, growth, goal draws
  decumulation-year.ts       runDecumulationYear: calls the stages below in order
  decumulation-income.ts     the year's income before any draw: each owner's RMD
  year-rmd-qcd.ts            yearRmdAndQcd: each owner's RMD owed, the QCD step, the RMD routing takes first (UD-04)
  portfolio-rmd.ts           withPortfolioRmd: the Portfolio-parented parts' share of each owner's RMD, beside the draw
  rmd-step.ts                each RMD enforced on the routed draw (UD-04)
  year-tax-tables.ts         the year's tax tables, each grown from its own table year
  year-deduction.ts          the year's standard deduction, grown, with the senior add-ons
  year-need.ts               the after-tax need and the withdrawal that meets it
  draw-estimate.ts           estimateYearDraw: the withdrawal sized against its own tax, for a retirement year and a gap year
  work-pay.ts                a split year's work months (UD-02): their pay, its wages, the wages' own tax
  year-draws.ts              the draw routed by mode, then followed to each account
  draw-flow.ts               takeYearDraw: a sized draw routed, each RMD enforced, followed to each account; priceYearTax
  tax-settlement.ts          settleYearTax: the tax-settlement stage over the two files below
  tax-year-settlement.ts     the tax priced and settled in today's order (UD-04, UD-08)
  conversion-year-reprice.ts the conversion year's gains re-priced, then NIIT
  funding-shortfall.ts       the unmet need (raw) and whether it's material
  year-cliffs.ts             IRMAA and ACA cliff checks
  portfolio-contributions.ts Portfolio contributions after retirement, reported only
  year-end.ts                the year's close: the stage below, then the year-end balances
  year-end-rows.ts           growYearToRows: growth, year-end state, dust, account rows
  decumulation-row.ts        the decumulation year's row, from what its stages settled
  lump-sum.ts                one-time lump sums (both phases)
  stated-need.ts             the first decumulation year's stated need
  settle.ts                  settle: called once at each settled point, where a flow's writes have all landed
  year-growth.ts             growYear: the year's growth on the account parts; the settled point gives the totals
  helpers.ts, types.ts
individual-accounts/         the per-account ledger: ledger, spec-accounts, contributions, other-tax-part, withdrawals, reconcile
withdrawal-routing/          one year's withdrawal by mode: waterfall, percentage, bracket filling
spending-strategies/         the eight spending strategies, each (params, input) → result
<modules below>              called by the handlers
```

`projection.ts` contains no financial logic — it sets up, loops, and delegates.

## Modules

**Configuration and contributions**

| Module                                    | Role                                                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `override-resolution.ts`                  | Resolves "Changes by year" (sticky-forward) into the year's `ResolvedAccumulationConfig` / `ResolvedDecumulationConfig`. Downstream code only sees resolved config.         |
| `contribution-routing.ts`                 | Accumulation allocation by waterfall or percentage (the spec path is `spec-routing.ts`). IRS limits, caps, tax splits, overflow to a Retirement brokerage.                  |
| `spec-routing.ts`                         | The production path: each year's specs capped per person (`capSpecs`), the slot limits (`slotLimits`) and the slots routed from them (`routeFromSpecs`), with the overflow. |
| `spec-caps.ts`                            | One year's IRS-limit cap passes on the specs: their configured money (`capSpecMoney`) and the room left after money already in (`capAfterHeld`).                            |
| `maximize-rows.ts`                        | Auto Maximize rows: after year 0 such a row's money is the room its person's limit group leaves (`maximizedMoney`); year 0 keeps the stored amount (`withStoredAmounts`).   |
| `overflow-by-parent.ts`                   | A working year's overflow to brokerage by whose money it is: built, scaled (year 0's share, the rate ceiling) and totalled, each parent's part to the cent.                 |
| `slot-portfolio-part.ts`                  | A slot's Portfolio money per tax part (Roth stored, Traditional the rest), and year 0's share of it, each part held within its tax part.                                    |
| `contribution-projection.ts`              | The one per-spec formula for a year's contribution amount, shared by routing and per-account tracking.                                                                      |
| `individual-accounts/ledger.ts`           | The per-account ledger: account keys, `credit`, a year's growth and tracked Roth basis.                                                                                     |
| `individual-accounts/spec-accounts.ts`    | Which individual account each contribution spec pays into.                                                                                                                  |
| `individual-accounts/contributions.ts`    | Contributions, match, overflow and ramp spread to each account.                                                                                                             |
| `individual-accounts/overflow-credits.ts` | The year's IRS overflow onto the overflow target's accounts: by spec priority, then the joint ones.                                                                         |
| `individual-accounts/other-tax-part.ts`   | Slot money of a tax type no spec in its category carries, onto the spec account's part of that tax type.                                                                    |
| `individual-accounts/withdrawals.ts`      | Withdrawals and brokerage goal draws spread to each account.                                                                                                                |
| `individual-accounts/reconcile.ts`        | Year end per account: each account's record and the clamps.                                                                                                                 |
| `individual-accounts/year-view.ts`        | The year's account view from those records: the rows a page lists, and the money by slice (parent, account type, tax type) for every run.                                   |

**Withdrawals and tax**

| Module                                       | Role                                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `withdrawal-solver.ts`                       | `estimateWithdrawalTaxCost`: the convergence loop that sizes a withdrawal to cover its own tax (Social Security torpedo, NIIT included), routing it as it goes; `met`, or `capped` with its shortfall.             |
| `withdrawal-trial.ts`                        | `evaluateAtOwnSS`: one trial's cost through the real year's routing and pricing (`evaluateCost`), routed at the taxable Social Security its own draw makes.                                                        |
| `gross-up-search.ts`                         | `searchGrossUp`: the search under the gross-up: the smallest draw whose proceeds (delivered, less its own cost) meet the need, by secant, bisection and Picard steps.                                              |
| `draw-cost.ts`                               | `stackedDrawCost`: the draw's cost on top of the year's wages (the tax it adds, with its NIIT, penalty, Social Security's surplus credit, net); the solver, the settlement and a gap year price with it.           |
| `withdrawal-routing/index.ts`                | `routeForMode`: one year's withdrawal to the mode's router, with the Roth-bracket overlay and the last-resort allowance.                                                                                           |
| `withdrawal-routing/waterfall.ts`            | Waterfall: accounts drained in the household's order, with caps and tax preferences.                                                                                                                               |
| `withdrawal-routing/percentage.ts`           | Percentage: a fixed share per account; a short account's shortfall spreads to the rest.                                                                                                                            |
| `withdrawal-routing/bracket-filling.ts`      | Bracket filling: Traditional up to the target bracket, then the rest ranked by real cost.                                                                                                                          |
| `withdrawal-routing/roth-bracket-overlay.ts` | The Roth-bracket overlay on a waterfall config: Traditional capped at the target bracket.                                                                                                                          |
| `withdrawal-routing/rmd-first.ts`            | `routeRmdFirst`: `rmdFirstStart` (the year's RMD drawn first, up to the target; it reads no bracket input), then `routeFromStart` (`routeForMode` routes the rest on the room it leaves).                          |
| `withdrawal-routing/bracket-room.ts`         | The bracket target's room: its gross-income ceiling, the year's other taxable income under it, and the Traditional cap left.                                                                                       |
| `withdrawal-routing/caps.ts`                 | The bracket cap on Traditional, the household's caps left after a pass, and the past-target warning.                                                                                                               |
| `withdrawal-routing/types.ts`                | `RouteBracketInfo` (the year's brackets for routing) and `RouteResult` (what every mode returns).                                                                                                                  |
| `withdrawal-cost-ranking.ts`                 | Draws non-Traditional sources beyond the Traditional cap by marginal cost (ordinary, gains and NIIT), stretch by stretch. Public as `walkDiscretionaryDraw`.                                                       |
| `tax-estimation.ts`                          | Bracket tax, effective/marginal rates, taxable Social Security.                                                                                                                                                    |
| `deduction-residual.ts`                      | `deductionResidual`: the standard deduction's part the Pub 15-T table leaves out (Worksheet 1A line 1g); the rate, the income cap, the conversion's tax and the draw walk all add it back.                         |
| `inflation-path.ts`                          | The inflation a run sees year by year: one object every compounding site reads, shocked per year in a Simulation trial; each row carries its year's price level (`priceLevel`).                                    |
| `bracket-growth.ts`                          | Grows inflation-indexed thresholds (brackets, standard deduction, LTCG, IRMAA) year by year.                                                                                                                       |
| `return-deductions.ts`                       | In `lib/pure/tax/`: the 2025–2028 OBBBA senior deduction and its phase-out; last year's MAGI is known or unknown.                                                                                                  |
| `rmd-enforcement.ts`                         | RMDs: the RMDs routing draws first (`yearRmdFloor`), then any RMD past the target. Multi-person households: each owner's RMD is pinned to that owner's accounts; one person: spread over its Traditional accounts. |
| `social-security-income.ts`                  | Social Security paid in a year, per person; one computation for the year handler and strategies.                                                                                                                   |
| `qcd.ts`                                     | Qualified Charitable Distributions that satisfy part of an RMD.                                                                                                                                                    |
| `roth-conversion.ts`                         | Roth conversions into bracket room; the tax is paid from brokerage.                                                                                                                                                |
| `conversion-categories.ts`                   | A conversion's share of each category's Traditional money, by Retirement-only balance.                                                                                                                             |
| `conversion-income.ts`                       | A conversion's income: the conversion and the Social Security it makes taxable, and the largest conversion within an income.                                                                                       |
| `conversion-room.ts`                         | A conversion's room: the conversion that fills the income under its bracket target's top, or with RMD smoothing the smoothing target within that room.                                                             |
| `conversion-tax.ts`                          | A conversion's tax: the year's tax with it less the tax without it.                                                                                                                                                |
| `conversion-irmaa-cap.ts`                    | A conversion's room under the next IRMAA cliff above the year's MAGI.                                                                                                                                              |
| `irmaa-check.ts`                             | The IRMAA cliff check: surcharge cost, and a warning when a conversion crosses a cliff.                                                                                                                            |
| `aca-check.ts`                               | The ACA subsidy cliff check: MAGI headroom under 400% FPL, and a warning past it.                                                                                                                                  |
| `household-irmaa.ts`                         | The household IRMAA surcharge: per-person cost × people 65+ on Part D, the tier's Part B part for each one off it.                                                                                                 |
| `rmd-smoothing.ts`                           | Sizes Roth conversions to shrink future RMDs toward the spending need.                                                                                                                                             |

**Balances**

| Module                  | Role                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `balance-deduction.ts`  | Reinvests the year's excess (RMD and Social Security money past the need), tracks depletion, cleans dust.                    |
| `balance-utils.ts`      | Cloning, bucket ↔ account conversions, `scopedBalances` (retirement vs all-accounts balance), penalty/exclusion subtraction. |
| `brokerage-basis.ts`    | Cost basis per brokerage account (draws, inflows, the Retirement-group ratio).                                               |
| `growth-application.ts` | The return rate at an age, from the plan's rate breakpoints.                                                                 |

**Spending strategies** — `spending-strategy.ts` dispatches by strategy key (`STRATEGY_DISPATCH`); each strategy is its own module in `spending-strategies/`, a pure `(params, input) → result`, and their shared types are `types/spending-strategy.ts`:

| Module                                       | Strategy                                                 |
| -------------------------------------------- | -------------------------------------------------------- |
| `spending-strategies/guyton-klinger.ts`      | Guardrails with the withdrawal and prosperity rules      |
| `spending-strategies/vanguard-dynamic.ts`    | Base % with a ceiling and floor on year-over-year change |
| `spending-strategies/constant-percentage.ts` | Fixed % of the current balance, with a floor             |
| `spending-strategies/endowment.ts`           | Fixed % of a rolling average balance, with a floor       |
| `spending-strategies/spending-decline.ts`    | Fixed real decline per year                              |
| `spending-strategies/forgo-inflation.ts`     | Skip the inflation raise after a losing year             |
| `spending-strategies/rmd-spending.ts`        | Spending scaled by the RMD factor                        |
| `spending-strategies/vpw.ts`                 | Variable Percentage Withdrawal, % of the balance by age  |

`fixed` is inline in the dispatcher. A new strategy = one module + one dispatch entry. Strategies size spending from the **retirement balance** only.

## One year

**Every year** — `runPreYearSetup`: return rate, profile switches, the spending strategy's target (from the retirement balance), the Portfolio exclusion for the year.

**Accumulation** — `runAccumulationYear`, in this order: `sizeYearContributions` (`year-contributions.ts`, nothing credited yet: `partYearBasis` and `yearContributionTarget` (`contribution-target.ts`: a part year's basis, year 0's or a split retirement year's, the target, the employer match), `yearContributionLimits` and `routeYearSlots` (`contribution-slots.ts`, with `applyRateCeiling`), `yearContributionTotals`, the brokerage ramp, and a gap year's need, `gapYearNeed`), then the year's money flows, `runWorkingYearFlows` (`working-year-flows.ts`): `creditYearLumpSums` and `distributeYearContributions` (`contribution-credits.ts`: the lump sums' and the contributions' account parts), `yearGapDraw` (`goal-draws.ts`), `growYear` (`year-growth.ts`), `brokerageGoalDraws` (Portfolio brokerages); then `closeYearAccounts` (`year-end-accounts.ts`: the per-account rows and the year-end balances).

**When the phases change** — dates come from `lib/pure/household/household-timeline.ts`: plan dates (retirement year, end year) count from the primary person; per-person rules (catch-up, RMDs, 59½, the senior deduction) use that person's age; withdrawals start when the last person with a job retires (`retirementYear`; `isWorkingYear` in `year-phase.ts` decides each year's phase: every year before it works, and the retirement year, year 0 included, is retired, its earners' work months in it paid), and the projection runs through `projectionEndYear` (the last person's end age), so a Projection to 95 has its row at 95. Nothing averages the people.

**Gap years** — `gap-year-draw.ts`: an accumulation year where someone with a job has stopped draws the shortfall (spending less take-home pay and Social Security; sized by `gapYearNeed`, `gap-year-need.ts`, before the year's contributions are credited; Portfolio saving the pay left after spending can't fund is skipped and warned first, `fundGapYearSaving`, `gap-year-saving.ts`), before growth, through a retirement year's draw: `estimateYearDraw` sizes it, `takeYearDraw` (`draw-flow.ts`) routes it and takes it from each account, and `priceYearTax` prices it. Each reads a `DrawYear` (`types.ts`). The take-home pay is each earner's paycheck net: the Paycheck page's input (`ProjectionInput.paychecks`) run through `calculatePaycheck` at the year's pay (`yearTakeHome`, `lib/pure/paycheck/year-take-home.ts`), its withholding table grown from its own year (`paychecks.taxYear`) by the plan's inflation, as each return table grows from its own. The tax the pay and its taxable Social Security owe is priced as a split year's work months are (`taxAloneOn`, `work-pay.ts`): the Social Security's own tax is that less the wages' alone, and the draw's tax is stacked on it. A gap year never converts and always grosses up. It takes a retired year's tax tables (`growYearTaxTables`), 65+ deductions included; its senior deduction phases out on the year before's recorded tax year. Other accumulation years take pay as covering the budget: spending doesn't touch balances (their need is 0).

**One-time expenses** — `one-time-expenses.ts`: after-tax money a working year pays once (`ProjectionInput.oneTimeExpenses`, a Relocation purchase's cash). A working year draws it in its gap-year draw, beside the spending need and the RMDs (`runGapYearDraw`). It is never part of the spending need, so the gap year's Portfolio saving never gives way to it. A household that doesn't draw in gap years still pays it. A retirement year doesn't charge it, and neither does a year outside the projection. The result lists each such expense (`unchargedOneTimeExpenses`). A retirement year's draw feeds recurring measures (the sustainable withdrawal, the stability reading), which would read the expense as recurring spending. The row's `oneTimeExpense` holds the expense's part of the year's draw. A gap year's `gapDraw` keeps the spending part only.

**RMDs before withdrawals start** — every accumulation year with a real account takes each owner's RMD (decision D5): `sizeYearContributions` reads it (`rmdIncomeByOwner`), and a year that owes one draws (`runGapYearDraw`) even when it isn't a gap year. The RMD is taken before the need is tested: the QCD (`qcdStep`), the RMD floor (`yearRmdFloor`), the Portfolio parts' share (`withPortfolioRmd`, `portfolio-rmd.ts`), then the year's draw with the floor routed first (UD-04). Its money past the need and the draw's cost is reinvested or spent (`reinvestRmdExcess`), and the row reports it (`rmd`). A household that doesn't draw in gap years takes only its RMDs, which meet its need first. An employer plan of a job still worked owes nothing until its owner's separation year (`owesRmdIn`, `projectedSeparationYear`; IRC 401(a)(9)(C)(i)(II)); an IRA always owes. The whole tax year keeps the RMD money whole (`YearPart`). Runs with no real account take no RMD before withdrawals start.

**Budget lines that end** — `expense-endings.ts`: a loan's line leaves as a share of each phase's budget the year after payoff. Typed figures and rate-seeded retirements are left alone.

**Decumulation** — `runDecumulationYear` (`decumulation-year.ts`) calls its stages in this order. What the year settles before its first draw (config, eligibility, the grown tax tables, Social Security, people 65+) is one `DecumulationYear` (`types.ts`); each later stage takes it and the earlier stages' results it reads, by name (`DecumulationFlow` in `tax-year-settlement.ts`, `RepricedFlow` in `conversion-year-reprice.ts`):

1. `resolveDecumulationConfig` — the year's settings; `computeWithdrawalEligibility` for each account
2. `yearRmdAndQcd` (`year-rmd-qcd.ts`) — `rmdIncomeByOwner` (`decumulation-income.ts`), each owner's RMD for the year
3. then `qcdStep` — charitable distributions against the RMD; then `yearRmdFloor` — what's left of each RMD as Traditional draws by category, which routing takes first (`enforceYearRmds` on no draw: UD-04)
4. `growYearTaxTables` (`year-tax-tables.ts`, with `yearStandardDeduction` from `year-deduction.ts`) — the year's brackets, standard deduction with the 65+ and senior add-ons, LTCG thresholds, each grown from its own table year
5. `yearStartIrmaaCharge` (`irmaa-charge.ts`) — the year's IRMAA charge, once its tax year (N−2) is recorded; then `yearNeed` (`year-need.ts`) — the after-tax need (that charge in it, `irmaaInNeed`) and `estimateYearDraw` (`draw-estimate.ts`, over `estimateWithdrawalTaxCost`), which sizes the withdrawal to cover its own tax (`met`, or `capped` with its shortfall)
6. `routeYearDraw` (`year-draws.ts`) — `routeRmdFirst` (`withdrawal-routing/rmd-first.ts`) takes the RMD first, up to the target, and `routeForMode` routes the rest; the solver's estimate (stage 5) routes the same way
7. `enforceYearRmd` (`rmd-step.ts`) — each RMD enforced on the routed draw: an RMD past the target adds Traditional on top (`rmdAdded`)
8. `distributeYearDraws` (`year-draws.ts`) — the draw followed to each account (Roth split, early-withdrawal penalty), worked out on copies of the per-account maps. Stages 6 to 8 are one call, `takeYearDraw` (`draw-flow.ts`), which a gap year takes too
9. `priceYearTax` (`draw-flow.ts`), `pricedYearParts` (`tax-year-settlement.ts`) — the year's tax priced from the post-RMD totals (an RMD can add Traditional to the routed draw), and the draw's cost (`stackedDrawCost`, `draw-cost.ts`: the tax it adds on top of the year's wages, with its NIIT, penalty, Social Security's surplus credit; the solver sizes with the same function); when the RMD added money (`rmdAdded > 0`, the row's `rmdOverrodeRouting`), the reported gross-up factor is recomputed from them
10. `settleYearDraws` — the accounts' draws from stage 8 landed, lump sums, `yearExcess` (the RMD's part: what it added, capped at the draw past the need, the year-start IRMAA charge it leaves out (`irmaaOutsideNeed`) and the draw's net cost; Social Security's part: its surplus past the tax it pays), the RMD's part reinvested or spent (`reinvestRmdExcess`), `floorParts`, `refreshViews`, `trackDepletions`
11. `yearRothConversion` — `computeRmdSmoothingTargets`, `performRothConversion`; `repriceConversionYear` (`conversion-year-reprice.ts`) re-prices the year's tax after it
12. `yearCliffChecks` (`year-cliffs.ts`) — records the year's whole tax year for later years (`recordRetiredTaxYear`, `whole-tax-year.ts`: a part year 0's streams at their rate a year; a working year records its wages, `workingYearIncome`, through `wholeTaxYear` in `runWorkingYearFlows`; both write through `recordTaxYear`, so the first retired year reads the last working year); the year's IRMAA charge (the year-start one, else `settleIrmaaCharge` from that record, a year 0's then × its share; `checkHouseholdIrmaa`, per person `checkIrmaa` × people 65+ on Part D, plus the tier's Part B part for each one off it, or the whole surcharge with a note when the tier has no split) and its warnings; `checkAca`
13. `fundingShortfallForYear` (`funding-shortfall.ts`) — the unmet need (`unmetNeedRaw` inside the engine), whether it's material, and the IRMAA paid on top; then `reinvestYearSurplus` (`tax-settlement.ts`) — the excess's second step: an on-top IRMAA charge read from the year's own tax year (`paidFromExcess`) is taken back from the RMD money stage 10 reinvested, as much as the conversion's tax left of it (`takeBackExcess`), the rest of it from Social Security's part, and that part's remainder is reinvested (`reinvestExcess`)
14. `decumulationPortfolioContributions` (`portfolio-contributions.ts`) — Portfolio contributions after retirement, reported only
15. `closeDecumulationYear` (`year-end.ts`) — `growYearToRows` (`year-end-rows.ts`: `growYear`, `cleanupDust`, the rows), the year's row

Steps 9 to 11 are one stage, the tax settlement: `settleYearTax` (`tax-settlement.ts`) runs them in order and returns what each settled. The year's tax is priced with one deduction, `priced.standardDeduction`, which the conversion and the re-price read back.

`decumulationYearRow` (`decumulation-row.ts`) then builds the year's row: it reports `retirementBalance` / `allAccountsBalance`, unmet need and its reasons; `assessPlan` (`lib/pure/retirement/plan-outcome.ts`) judges the run.

## Undecided engine decisions

Four behaviours the engine spec leaves undecided have one named home each, with today's behaviour in its docblock. Each id is the spec's `UD-` number and the pending decision that settles it; changing the behaviour is that decision's work, not a refactor.

| Id         | What                     | Home                                                                                                                                      | Today                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UD-01 (D2) | Year-0 proration         | `pre-year-setup.ts` `seedRetirementSpending`; `contribution-target.ts` `partYearBasis`; `contributions/cap-request.ts` `withLeftThisYear` | Year 0 is pro-rated by months: a working year's contributions, match, growth and gap draw, a retired year's spending, Social Security and IRMAA charge (`spendingShare`; the RMD stays whole) and growth (`planShare`); a scheduled row puts in its job's checks left instead (its `partYear` entry), every job from v0.11.1                                                                                  |
| UD-02 (D3) | Mid-year retirement      | `year-phase.ts` `yearPhase`, `isWorkingYear`; `stated-need.ts` `yearSpendingShare`, `yearPlanShare`; `work-pay.ts` `yearWorkPay`          | The retirement year given earners' work months (`retirementYearWorkMonths`; year 0's inside its months left) spends and pays IRMAA for months past the last one's, gets each one's Social Security for their own, and grows its months in the plan; each is paid (`workPay`, not drawn), its draw taxed on top of the wages; with no work months, retired for all its months in the plan, its pay is left out |
| UD-04 (D1) | The RMD top-up           | `rmd-first.ts` `routeRmdFirst`; `rmd-step.ts` `enforceYearRmd`; `tax-year-settlement.ts` `settleYearDraws`                                | The RMD counts toward the need first: routing takes each RMD (`yearRmdFloor`) first, up to the target, and routes only the rest; an RMD past the target adds Traditional on top, and the excess, at most what it added, past the need and the draw's whole cost (tax, NIIT, penalty), is reinvested or spent                                                                                                  |
| UD-08 (D4) | What pays conversion tax | `tax-year-settlement.ts` `yearRothConversion`                                                                                             | The tax is paid from retirement brokerage money                                                                                                                                                                                                                                                                                                                                                               |

## Types

Projection types live in `./types/` (the public ones through `./types/index.ts`): `ProjectionInput` / `ProjectionResult`, the resolved configs, `TaxBuckets` (aggregate by tax treatment), `AccountBalances` (per category; structure varies by account type), `IndividualAccountInput`, `EngineYearProjection` (accumulation | decumulation), and the account view each year and run states (`types/year-account-view.ts`: `sliceTotals`, `holdsRealAccount`, `unresolvedLumpSums`). Module-specific input/result types stay in their module.
