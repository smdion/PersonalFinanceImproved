# Changelog

All notable changes to Ledgr will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

# v0.11

## [0.11.3] - unreleased

### Upgrading

- **SimpleFIN transactions and balances now fall on the household's day, not the UTC day.** In a time zone other than UTC, a transaction posted near midnight UTC can move to the day before or after the one it showed. Behind UTC, an evening transaction no longer shows on the next day.
- **The first sync after upgrading re-dates recent near-midnight transactions.** It re-dates the ones its window sends again: from 5 days before the last sync (up to 89 days back when syncs were missed). It reports them as updated, so that sync can show more updates than usual. Older transactions keep their UTC day.
- **Upgrading in the first days of January can move a transaction into the other year.** This happens when the first sync's window reaches back to New Year's midnight, about 5 days after Jan 1, or longer if SimpleFIN hasn't synced since. Behind UTC (the Americas), a New Year's Eve evening transaction stored as Jan 1 moves back to Dec 31: it leaves the new year's live contributions and counts in the year before. Ahead of UTC, an early Jan 1 transaction stored as Dec 31 moves into the new year.
- **Tag 0033 stores each Relocation year adjustment's Budget Profile and column as one value.** It converts every saved comparison on start, and a restore of an older backup converts it too. No figure changes. A Tools page left open across the upgrade shows its year-adjustment chips correctly after a reload.
- **A SQLite install quotes its stored JSON text on start, once.** A PostgreSQL backup imported on SQLite before v0.11.0 stored each text value in a JSON column without quotes. The JSON-quote migration stores each such value as JSON text, and restoring an older backup does the same. Nothing else changes, and PostgreSQL has nothing to convert.
- **A restore or import of a backup at this version runs every data step, as an older backup's does.** Before, it skipped them, so a backup labelled past its data kept the old shapes. On a backup this version wrote, the steps change nothing. No figure changes.

### Fixed

- **Saved credentials Ledgr can't read now read as not set up, with a note.** This covers the YNAB, Actual Budget, SimpleFIN, Tiingo and SEC connections. A credential that isn't encrypted, was saved under another `ENCRYPTION_KEY`, or is missing a field no longer fails a page or a sync with an error. Its card in Settings → Integrations says so, and saving it again replaces it. Until then Ledgr fetches and writes nothing with it.

## [0.11.2] - 2026-12-07

v0.11.2 is the third release of the v0.11 line, **every plan is its own world**. Its largest change is where the Retirement budget lives: on each Retirement Profile, so a Plan carries it and no page falls back to today's Budget. It corrects a mortgage schedule that was dated a month late, so every balance read one payment high, and a loan's Paid Off Date now ends its balance on every screen. It adds the 2027 tax year and prices each projection year on its own year's tables and IRS limits. It rounds a year's tax once, taxes the gains of a Roth conversion's own sale, and counts the wages earned before the plan in year 0. It fixes four spending strategies (Guardrails, Vanguard Dynamic, RMD Spending, the stability rate) and the way the Simulation states its own numbers. It adds each person's Medicare Part D enrollment, so IRMAA charges only the parts a person pays. It makes the Relocation tool read each scenario's own profiles, hardens SimpleFIN sync, and refuses a number a PostgreSQL column can't hold at save, not with a raw database error. It adds a Roth Bracket Overlay switch, a "Salary ÷" control, and a Coast FIRE card that says when its answer is Baseline's alone. Eight migrations run on start (0025 to 0032).

### Upgrading

- **This release changes the database: back up first.** Coming from v0.11.1, eight migrations run on start (0025 to 0032). A rollback is the pre-upgrade backup plus the older image, never the image alone.
- **Nothing is deleted except where a migration below says so.** Where a column or an app setting goes, its value is copied first.
- **Tag 0025 widens the tax-limit value column on PostgreSQL** (to 14 digits, scale 6) so a $1,000,000 limit fits. Every saved value keeps its exact text. SQLite needs no change. A community tax-data file with a limit the column can't hold is now refused, with the line "not a number the limits column holds".
- **Tag 0026 moves the Rule of 55 setting onto each person's row in the Retirement Profile.** It copies the value the projection read for that person. It drops the unused `raises_during_retirement` setting and adds an index on the spouse link.
- **Tag 0027 gives an install that saved retirement settings but has no Retirement Profile its first one,** named "Current Retirement". A household that has a profile is not touched.
- **Tag 0028 keeps each person's pre-retirement raise rate on their own row in the Retirement Profile.** It copies the rate the projection read, then drops the household-level `salary_annual_increase` column and the leftover Rule of 55 column. Every person keeps the Rule of 55 setting they had (off stays off). A person with no rate stored shows "Not set", and the projection warns that their pay doesn't grow. A person added to a profile later starts with no rate, not the primary's.
- **Tag 0029 gives each set bonus its year.** A Salary Profile entry's set bonus is now an amount with the year it was set for, so it stops reading as "this year's bonus" after New Year. Each saved bonus takes the year of the upgrade day, in the household's time zone. **If you upgrade after New Year, a bonus you set last year is dated this year: clear or reset it.** A restored older backup is dated by the day the backup was made.
- **Tag 0030 puts the Retirement budget on each Retirement Profile.** The Retirement page's three settings (its Budget Profile, its column and its typed amount) are copied onto every Retirement Profile and then deleted. This is the one place the upgrade deletes a stored value. A column below 0 and an amount below $0 are left out, each with a note. A pick that names a deleted Budget Profile, or holds a profile id that isn't a whole number, reads today's Budget: its column is dropped too, the same as deleting a profile does now. A stored 0 is a typed $0 budget. A Plan now carries its own Retirement budget, and a duplicated profile copies it.
- **Tag 0031 copies each year's "Changes by year" (budget change) onto every Retirement Profile,** with the amount unchanged. It deletes nothing: the old per-person rows stay in their table, unread. Where two people typed a change for one year, the primary person's is copied. Until this tag, the projection read only the primary person's rows; a change typed under the other person now counts.
- **Tag 0032 stores each person's Medicare Part D enrollment,** on for every saved person. Nothing changes until you turn it off for someone in Settings → People.
- **Pages that sent no Retirement budget now spend the Retirement Profile's amount.** Tax Optimization, Tax Buckets "At Retirement", Brokerage, the claiming explorer, the stress test and Relocation used today's Budget before. They now spend what the Retirement page shows (see Changed figures).
- **First start after upgrading recomputes the Projection, once.** The Simulation draws fresh samples the first time each is opened.
- **Pre-refinance years you finalized before this release keep the wrong stored mortgage balance** until you finalize them again (see Notes).
- **API.** A script that calls `/api/trpc` needs to check each line below (see Changed API).

### Changed figures

Each line is one corrected rule, with the case that shows it. Your own figures move only where your household has that case.

**Mortgage and net worth**

- **A mortgage's first payment is due on its first payment date.** The schedule was dated a month late, so every balance read one payment high. A $200,000 loan reads $199,800.90 on the date, not $200,000, and pays off one month sooner (2049-12, not 2050-01). Months left, total interest paid, equity, net worth, the Wealth Score and the year-end history all follow, on the House page, Liabilities, Dashboard, Net Worth and Historical. A refinanced loan's "ended" date reads the month before the new loan's first payment, and a loan with a stored payoff date keeps the payment due before it. An extra payment that landed on the month before its payment's row now lands on its own row.
- **A loan's Paid Off Date ends its balance on every screen,** not just its payment in the Projection. Net Worth, Liabilities and House show $0 owed on that loan from that date. Liabilities shows a paid-off note in place of the refinance calculator, and Milestones count the home as paid off.
- **House and the Liabilities total show the mortgage balance Net Worth shows:** every loan owed today, and $0 for a new loan until a month before its first payment. House's equity and equity % follow.
- **The mortgage balance at a past date counts every loan owed then.** A loan marked inactive still counts for the dates before its payoff. Net Worth and Liabilities name a loan left out for want of a payoff date, and Manage Loans has a "Paid Off Date" field.
- **Extra payments that fall before a loan's first payment, or after it ended, are named** ("that many extras are not counted"), not dropped in silence. A what-if's first month is built in UTC, so a server in another time zone no longer shifts the first extra.
- **This year's gross income counts one current job per person,** as finalizing does. A household with two jobs at once sees less income this year on Net Worth history and Historical, and a higher Wealth Score, until both jobs are counted. The year-to-date contribution ratio weights that same job. It reads the recorded salary when there is one.
- **A set bonus is this year's bonus,** in the salary history, finalizing, the live year-end row, Contribution Profiles and job net pay. A set bonus of $4,000 on $100,000 at 10% reads $4,000, not $10,000. A set bonus saves to the cent.

**2027 tax year and tax tables**

- **The 2027 tax year is stored.** It holds the retirement limits (IRS Notice 2026-66), the rates and standard deduction (Rev. Proc. 2026-35), the Social Security wage base (SSA), Medicare Part B and IRMAA (CMS), and withholding tables derived from the draft Pub 15-T. Blank figures stay blank until they are published. The Paycheck page says when it reads an earlier year's withholding tables.
- **Each projection year reads its own year's tax tables and IRS limits.** Before, a year before the newest stored one was priced on the newest year's tables, and a year's limit grew from the wrong base. A 2026 year now uses 2026's standard deduction and 401(k) limit ($24,500, not $25,500). Later years' limits, space and overflow follow. A year past the newest stored year uses that year's tables grown at the limit growth rate.
- **The Paycheck and Taxes default to the as-of year's tables,** not the newest stored year's, so a January paycheck is priced on its own year. A year picked on the Paycheck page is a Paycheck and Taxes what-if only: the dashboard, the HSA cash buffer and the recommendations keep the as-of year, and the Taxes page names the year it shows. An earlier stored year that lacks a deduction or the QCD limit reads the next newer year's, with a warning. The bracket optimizer scores every stored year's rates the plan reads.
- **A bonus over $1,000,000 is withheld at the mandatory 37% on the part over it,** and its take-home falls by 15% of that part ($1.2 million: federal withholding $294,000, not $264,000).
- **The employer match counts pay only up to the 401(a)(17) compensation limit** (2026: $360,000). A $400,000 earner at 6% matched on all pay gets $21,600, not $24,000. The Contributions page, Paycheck, the projection and the "full match" percent all follow.

**Paychecks and contribution limits**

- **The Paycheck card's match cap is a percent.** Its edit box shows 6, not 0.06, and saves a rate: a typed 6 is a 6% cap, not 600%.
- **A job that ended this year pays the checks it paid and its dated bonus,** in year 0's wages, as Paycheck counts them: a biweekly job that ended February 28 paid 4 checks, not 2 months. Its taxable other pay counts too, and a bonus with no month is named in the Projection's notes.
- **A followed job's taxable other pay counts in its wages,** and a gap year's take-home grows Paycheck's other pay with salary, as its wages do. A note names a followed job with other pay and no salary.
- **A joint contribution row keeps the money an ended job already put in,** and the row still being paid takes what the limit leaves. $842.11 → $2,000.00 on the ended row, $3,157.89 → $4,000.00 on the other. An IRA's pay bound holds money already in first, and an ended job's plan over its own 415(c) ceiling is held to it. What it returns frees 402(g) room.
- **A split year's retired months take the room that a stopping row left on a shared limit.** An IRA goes $5,867.65 → $7,000.00 and a brokerage row $5,882.35 → $4,750.00. The Portfolio page's reported contributions and IRS Limit Overflow follow.
- **A cut gap year's paychecks save what their cut slots hold,** so its withholding, need and kept saving read the re-sized cut.
- **The contribution mix counts on the pay calendar's day in every zone.** Year-to-date, the year-end estimate and the per-account status read this year's plan on Dec 31 at any hour (before: next year's checks from UTC+12, or after 7 pm in US Eastern).
- **A lump sum lands in its year whichever phase's list holds it.** A planned deposit dated after retirement counts, and so does one saved for a year whose phase changed: +$10,000 in the case, where it read +$0.
- **A figure typed for a year before the projection starts carries nothing.** That year spends the budget, so a loan ending that year ends its payment ($100,000 → $80,000 in the case). The Retirement page's setup notes name a budget typed for such a year.

**Taxes in retirement**

- **A year's tax is rounded once,** from the difference of the unrounded taxes. Cents move on a year's tax, draw and balance, and a Roth conversion converts what its exact tax covers when cash is short ($273,444.06 → $273,444.00).
- **A Roth conversion pays all the tax it adds, its own sale's gains included.** The gains of the brokerage sale that pays the tax now count in the conversion year's MAGI, its IRMAA cap, its taxable Social Security and the band fill. A conversion year delivers the Retirement budget in full where the added tax left it short. Conversion tax is higher, brokerage is lower, IRMAA two years on is higher where the gains cross a tier, and a conversion near a tier is smaller. A tax sale that the passes don't settle is searched, never left short.
- **Every overflow-target category's draw has its gain taxed.**
- **A working or gap year's draw is taxed on the wages its record writes.** Year 0 after January 15 stacks on the whole tax year's wages, the months before the plan included (RMD excess $37,344.40 → $35,045.65 in the case). A 0-month earner's pay before the plan and a job ended before the as-of day count in year 0's wages, so its draw tax and the later IRMAA and senior deduction move.
- **IRMAA charges a person 65 or older who isn't on Medicare Part D only the Part B surcharge.** Set it per person in Settings → People; everyone starts on Part D, so nothing changes until you do. Saving an IRMAA table keeps each tier's Part B/Part D split, and a tier with no split is named in a note.
- **An exact cost tie keeps the current bracket target.** A household whose target ties the cheapest candidate sees no recommendation to move, and the report's bracket paragraph names the optimizer's pick.
- **The stored Roth conversion ladder is read conversion by conversion,** each on its own five-year clock. A 2022 conversion's additional tax goes $1,500 → $500 in the case. On Tax Buckets "At retirement", a Roth account with no stored basis shows the projection's conversion basis, locked five years from the transition year.
- **The tax multiplier is held to 0 through 3** at saves and on read. A stored one outside the range reads as 3 or 0 with a note, and a value that isn't a number reads as 1 (missing).

**Spending strategies and the Simulation**

- **Guardrails follows the published Guyton-Klinger 2006 rule set.** A loss year whose raised amount stays at or under the initial rate keeps its raise, and spending is no longer cut in the Projection's final 15 years. Guardrails success rates move, and short horizons deplete earlier.
- **Vanguard Dynamic's ceiling and floor bound real spending.** Each year adds that year's inflation to the bounded amount. Spending is higher, a long bad stretch can deplete the portfolio, and its success rates move. The fields read "max real YoY".
- **RMD Spending keeps a Retirement budget typed for a year.** A rate exactly on a Guardrails rail is judged in cents.
- **The stability rate counts a year whose need goes unmet as 0%,** and a year Social Security covers as 100%, not a breach. "vs strategy" rates, the stability bands and the strategy comparison move. A first year that draws nothing no longer makes a trial's spending stable, and a strategy without raises is measured from its first year that draws. A raise strategy's baseline is the year's need, not the balance left.
- **The fixed-return line compounds at the mix's median rate,** a little higher (0.2 to 0.3 points). Its balances, draws, depletion ages and sustainable withdrawal, and the Benchmarks' expected return, follow. The Retirement page's hero names it "(median rate)" in the Coast FIRE and Rate-Seeded views.
- **The return and volatility the Simulation shows are what a trial draws at today's age,** counting how the asset classes move together. Blended volatility falls and blended return rises, by about a point in the households measured.
- **The advisor report judges by one 90% bar.** A report at 87% success reads "needs attention". The worst-5% failure age is a whole age, and appears only when 5% or more of all trials fail. The strategy advisor ranks levers by survival, then "vs budget".
- **A Simulation success rate shows rounded down:** 89.6% reads 89% on the dashboard, Coast FIRE, the strategy comparison and the Projection's rings, whose colour follows the shown figure. A ring between 50% and 75% shows red, as the dashboard shows it.
- **A set of asset-class correlations that contradict each other is refused** ("the matrix isn't positive semidefinite"), with no run on inflated variance. The missing-pair warning counts only active classes.
- **A Coast FIRE card for a retiree whose plan fails reads "Already retired: the plan doesn't pass".**

**Relocation tool**

- **Each relocation scenario reads its own Contribution Profile, Budget Profile and column.** Its paychecks, its linked budget lines and its savings read its own profiles, not the active ones. Where a scenario picks a Budget Profile column past the profile's last, it reads the last column (a one-column budget read $0 before, so Additional Nest Egg Needed and the FI target were wrong).
- **A typed year adjustment is today's dollars, inflated to its year.** One that names a Budget Profile spends that profile's column. One that names a deleted profile, or one with no column, reads as no adjustment, with a note. The pickers list each scenario's own totals, and the analysis reads the request's Salary Profile.
- **A relocation budget's loan line leaves the year after the loan's payoff.**

**Retirement budget and Plans**

- **The Retirement budget is the Retirement Profile's.** A page that sent none (Tax Optimization, Tax Buckets "At Retirement", Brokerage, the claiming explorer, the stress test, Relocation) now spends the profile's amount, not today's Budget. A typed $0 is a typed amount. The stress test runs on the profiles and snapshot the page shows, so its nest eggs are that view's.
- **A Retirement budget change by year is in today's dollars, grown to its year.** A year with a change spends it grown by inflation to that year, in the table, the charts, the Simulation and every figure from that year on. The Changes by year form and list say "(today's $)".
- **Deleting a Budget Profile clears the column each pick of it held,** so a Retirement budget that named it spends today's Budget, with a note asking you to pick a profile or type an amount.

**Cents and rounding (small moves)**

- A set bonus, a Contribution Profile's dollar contribution, deduction and dollar match, a budget item and a duplicated budget's What-If amounts save to the cent. The Paycheck page and its pay stubs read a bonus as one figure.

### Added

- **Medicare Part D per person.** Settings → People shows each person's enrollment with an "On Medicare Part D" box.
- **A Coast FIRE card that says when its answer is Baseline's alone.** Before its Simulation runs, the headline reads "Baseline: already there" or "Baseline: <year> (<name>, <age>)" in a neutral colour, with "Simulated: not run yet" and a Run button. Run starts the same run the Coast FIRE scenario buttons start, and the chart shows "Running simulation…" until it lands. The first scenario button reads "Coast FIRE" until the run, then names its answer ("Coast FIRE <year> (<name>, <age>)", "Coast FIRE today" or "Coast FIRE: not reachable"). When the answer is today, "Coast FIRE (Today)" is disabled as the same scenario.
- **Each person card on Paycheck shows the year's bonus** right below the annual salary, when it is above $0.
- **A "Roth Bracket Overlay" switch on Retirement → Taxes in Retirement.** It shows the stored state, with a help tip, and an editor can flip it. (The v0.11.1 migration stored it, with no control until now.)
- **A "Salary ÷" choice on a job's Pay schedule in Profiles → Salary** (Pay periods or Year's paydays), for a job on a 27-payday year.
- **A Retirement Profile holds the Retirement budget and its changes by year,** so a Plan carries both.
- **The sync plan.** The budget page's push and pull previews show the server's plan ("Reading what this changes…" while it loads). A category with no goal this month reads "no saved amount", not $0.00, and both titles name the column the sync writes. A link that names a deleted budget profile shows an amber badge and a banner, and syncs the active profile. The budget page's summary bar says when no profile is chosen for sync.
- **The SimpleFIN sync warns when a feed was out longer than SimpleFIN's window,** naming the account and the days it can't send, and when days were never stored in time. Check the next Performance and Roth basis fills: their suggestions leave out those days.
- **Notes for stored data a page leaves out:** an owner who isn't among the household's people shows "Owner not found" (Portfolio Per Person shows one row for all of them); a Salary Profile entry or a job with no salary is named in the Projection's notes; a Retirement budget saved in a form the projection can't read, a Portfolio Snapshot that no longer exists, and a saved Relocation scenario the tool can't read are each named, not refused.

### Changed

- **A refused action says why in your words.** Every refusal of a save or load that needs something first (a connection, a link, a person or an account that is gone) names what is missing, and the toast or error card shows that sentence.
- **The Roth IRA advice weighs pre-tax IRA money before the backdoor.** With pre-tax IRA money near the limit it says "Keep <name> direct" or "Wait for the year's final income". A backdoor user told "Switch <name> to direct Roth IRA contributions" when direct is allowed. The Taxes summary stands out whenever it asks for a change, and the dashboard's Roth IRA line names it ("Switch to direct", "Use backdoor", "Wait for final income").
- **The Methodology page states the Simulation's trial count (500 by default), its inflation spread, its nominal returns and the success floor** ($50 or 1% of the year's need), and where the asset-class values live. The Strategy Guide reads each default from its field, in shorter sentences. Guardrails text says its rate leaves tax out and its guide claims no 100% success rate. The Performance page's CAGR help cites Damodaran's S&P 500 series, 1928 to 2025.
- **Tax Buckets "At Retirement" for a household retiring this year** shows today's balances, with access judged in year 0 ("Retirement starts this year"). The line beside a split names all money with no owner among the people.
- **The Investments comparison says why Plan's range is hidden.** The Coast FIRE and Rate-Seeded views show no Simulation bands until their own run is here, and never label their own bands a preview. The Initial Rate help says Coast FIRE's Simulation runs in the background only with "Always prefetch Coast FIRE simulations" on.
- **A stored withdrawal strategy this version doesn't know shows as Fixed Real,** the strategy it runs as, throughout the dashboard, the Simulation and the report.
- **The House page's property tax table is one household list.** A saved year hides only its own history year, an edited row saves under its own loan, and a year-end-history row has no Delete.
- **A Retirement Profile copy keeps its tax-law year.** Picking the Retirement budget's Budget Profile clears its column in the same write.

### Changed API

- **Breaking:** `projection.*` no longer takes `selection.decumulationBudget`. A request that sends it is refused. Set the Retirement budget on the Retirement Profile (`retirement.retirementProfiles.update`).
- **Breaking:** `retirement.retirementBudgetOverrides` takes `profileId` in place of `personId` (create, list, and the projection's `dbBudgetOverrides` metadata). `update` no longer takes a person. List returns rows by profile, then year. Its amounts are today's dollars.
- **Breaking:** `salaryProfile` entries' `bonusOverride` is `{ amount, year }` or null (it was a number). `getById`'s `salaryDetails[].bonusOverride` is this year's amount, else null. `create`, `update` and `patchEntry` take an amount (for the household's year) or `{ amount, year }`.
- **Breaking:** `assets.listPropertyTaxes` takes no input (the `loanId` filter is gone), and a year-end history row's `id` and `loanId` are null.
- **Breaking:** `projection.computeRelocationAnalysis`'s `budgetInfo` drops `currentProfileId`, `currentColumnIndex`, `relocationProfileId` and `relocationColumnIndex`. `computeRelocationFiProjection`'s `largePurchases` rows take a name and refuse null. A year adjustment typed below $0 is taken and left out with a note. Amounts are whole cents within the money limit.
- **Breaking:** `budget.computeSyncPlan` drops `staleLink`.
- `people` rows carry `medicarePartD`; `people.create` and `people.update` take it (optional; a new person starts on Part D). IRMAA bracket entries take optional `partB` and `partD`.
- `mortgage.computeActiveSummary` adds `mortgageBalance`, the balance Net Worth shows.
- `budget.computeActiveSummary`'s budget profile id is the profile's row id.
- A refusal that needs something first (`PRECONDITION_FAILED`) carries a sentence meant for the user.
- `retirement.retirementProfiles.update`: a `retirementBudgetProfileId` sent without `retirementBudgetColumn` clears the column. Send both to keep one.
- `retirement.retirementSettings.upsert` drops `raisesDuringRetirement` and `ruleOf55Override`. `salaryAnnualIncrease` saves on the per-person row, and null means "Not set".
- New: `budget.computeSyncPlan` (the preview's plan). Added: every decumulation row's `grossedUpNeed`, and a year's spending source.
- Save and read inputs are bounded: a number over its column, text with no number, a row id that isn't a whole number an integer column holds, a loan rate over 100%, or a withholding rate over 100% is refused with a field error on both databases.

### Fixed

**SimpleFIN and sync**

- **An account SimpleFIN names in an error keeps its last balance and holdings,** on Current Balances, Net Worth, the dashboard and Investments (a linked loan too). The connection test counts only the accounts it stored.
- **A report older than the stored one keeps the stored balance,** and an account SimpleFIN lists twice in one answer keeps its newer-dated copy. A merged re-added account keeps the newer balance. A number too large to store is named in the sync's errors, not a database error.

**Saved data and saves**

- **A number a PostgreSQL column can't hold is refused at save,** with "Too large: at most N digits before the decimal point" at the field, on both databases. An import or restore into PostgreSQL of such a value is refused with a message naming it, and nothing is written. A value one rounding step past the limit is refused too.
- **A year's return of 10,000% or more saves and finalizes on PostgreSQL.** It is stored as none and computed where read.
- **A Performance row that names a gone owner or account is left out and named,** not a failed page. An owner who isn't among the household's people refuses a save (a debt, job, contribution account, salary, snapshot row or Roth basis) with "Choose one of the household's people".
- **A cleared percent field on the Retirement Profile or glide path is no edit,** never a 0% save, and a failed glide path save keeps the saved one. A Salary Profile save past its ranges shows the field's error.
- **Removing a budget column moves the stored column settings and a saved relocation scenario's columns that name a later column.** A stale sync link syncs the active profile.
- **The Relocation page with no budget profile disables Save,** and asks for no profile 0. The pull reports "The budget profile this sync writes changed. Try again." when its profile changes meanwhile.
- **A duplicate budget bakes its What-If amounts in whole cents.**
- **An install at an older tag runs the schema step alone,** so today's reference data never meets an older schema.
- **Restoring a v0.11.1 backup no longer warns that its Retirement budget changes are lost.**

**Display**

- **A Liabilities page with only inactive loans reads "No active mortgage loan."** in the empty Mortgage card and shows the historical loans.
- **Two identical warnings in a warning list each keep a line.** The penalty checkbox shows on a joint-stored account whose parts have person owners.
- **The Simulation's strategy-gap note shows the difference of the rates it stands beside** ("15 out of 100", not "about 16").
- **Analyze My Strategy with no person or no retirement settings says what is missing.**

### Notes and caveats

- **Pre-refinance years finalized before this release keep the wrong stored mortgage balance** until you finalize them again. The schedule fix corrects live reads. A year whose row was stored with the late schedule keeps that figure. Finalize the year again to store the corrected balance.
- **Tax-data format 2.** The tax-data file now carries a format number. A file holding $1,000,000 (the 401(a)(17) limit, the mandatory bonus rate's threshold) is format 2, and an install that reads format 1 refuses it. **Once a format-2 file is published, v0.11.1 and older installs get no community tax-data updates until they upgrade.** An install that upgrades to v0.11.2 reads both formats. Upgrade older installs before the first format-2 community update.
- **The Retirement budget has moved.** Anyone who typed a Retirement budget on the Retirement page keeps it: it now sits on each Retirement Profile. Check the Retirement Profile of any plan you copy, and any script that sent `decumulationBudget`.
- **A saved set bonus takes the upgrade day's year.** After New Year, set it again for the new year (see tag 0029).
- **The 2027 withholding tables come from the draft Pub 15-T.**
- **Tools → Relocation's FI projection doesn't charge a large purchase's cash outlay yet.** The down payment, or the whole price, is charged only in the analysis card and the impact column; the FI projection's balances, viable-now check and earliest move leave it out. A later release fixes this.
- **Not modelled, as before:** the 403(b) 15-year catch-up. The ACA cliff from 2027 holds only for citizens and eligible aliens.

### Smoke test

- **After the upgrade:** the sidebar shows v0.11.2, and the log shows tags 0025 to 0032 applied with no error.
- **Retirement page:** the Retirement budget and its changes by year show on the active Retirement Profile, as before the upgrade. The Coast FIRE card reads "Baseline: …" until Run, then the combined answer. The projection's figures move only as Changed figures says.
- **Other pages:** Settings → People shows "On Medicare Part D" on for each person. House, Liabilities and Net Worth show one mortgage balance. Paycheck shows each person's bonus under the annual salary.

## [0.11.1] - 2026-12-03

v0.11.1 is the second release of the v0.11 line, **correct answers**. It moves figures again, each in its own change, with its cause in dollars. It corrects Social Security, Medicare surcharges and the ACA credit, required distributions and charitable gifts, and Roth conversions, which now add to Roth basis on their own five-year clocks and count the Social Security they make taxable. It corrects how a retirement year withdraws, pays its tax and uses money past its need: the RMD counts toward the need first, and Social Security past it is reinvested. Social Security's first year pays only its months owed, an RMD is taken every year from its owner's RMD age (a Portfolio IRA pays its own share), 59½ is judged by birth month, and a gap year takes home the paycheck's net. It also corrects the 27-payday year, bonus timing, 402(g) room between two plans and the first year's contributions, and money set over an IRS limit now overflows in every year. The projection now runs its end year, a plan that starts retired spends only the months left in its first year while later years read that year as a whole tax year, and a retirement year in which a job ends counts its work months. Its largest change is who an account is. The projection follows each account part's own money, and every total is the sum of those parts. Two accounts that share a name and owner are two accounts, a saved lump sum finds its account by id, and a Roth conversion moves money within each account. Portfolio money and Retirement money stay apart on every page, in plans with or without accounts. Saved data from a newer Ledgr, or edited outside the app, no longer breaks a page: each unreadable entry is left out and named. It adds qualifying surviving spouse as a filing status, a Spouse column in Settings → People, a "Fixed dollars" contribution scaling and a list of what the Retirement projection doesn't include. Three migrations run on start (0022, 0023, 0024).

### Upgrading

- **This release changes the database: back up first.** Coming from v0.11.0, three migrations run on start (0022, 0023, 0024). A rollback is the pre-upgrade backup plus the older image, never the image alone.
- **Tag 0022 adds a switch for the Roth bracket overlay** in Waterfall withdrawals. Every existing household keeps the overlay on, at the target it used. An empty target is now stored as 12%. A new household starts with it off. The switch has no control in the app until v0.11.2.
- **Tag 0023 gives each named lump sum its account's id,** where its name matches exactly one account in the latest snapshot. The rest are marked unmatched. A saved lump sum now lands on its account by that id, so renaming the account no longer moves it (see Changed figures).
- **Tag 0024 adds the spouse link on people,** empty on every saved row. Every household reads its spouses as before. A household of three or more people chooses its two spouses under Settings → People.
- **A lump sum saved to a Roth account before this release still goes to the account's Traditional part.** Re-save it (delete it and add it again) to put it in the Roth part.
- **The first projection after upgrading recomputes, once** (the engine changed). The Simulation draws fresh samples the first time each is opened. Many projection figures also move, for the reasons under Changed figures.
- **Existing households keep IRMAA inside the Retirement budget.** A 65+ household above the first tier sees its surcharge taken from inside the budget, not added to it. In 2026 that is $1,148.40 a person a year at tier 1, up to $6,936.00 at the top tier. A couple filing jointly at $300,000 pays $5,769.60. New households start with it on top. Change it under Profiles → Retirement → Healthcare, "On top of my budget".
- **A retirement settings row saved before the upgrade keeps its ACA household size** (2 if never set). A one-person household needs to check it under Profiles → Retirement → Healthcare.
- **A job on a 27-payday year:** if your employer divides that year's salary by 27, set the job's `salaryDivisor` on its Salary Profile entry. Use the API or a backup until its editor arrives in v0.11.2. Every other job divides by 26 (52 weekly).
- **Unlinked contribution accounts and snapshot rows are now their own accounts in the projection.** Link each to its account (Contributions page; Performance page) to keep an account's money together. The projection's setup notes count them.
- **A snapshot row saved with a tax type its account type can't hold** (e.g. a 401(k) row saved as after-tax) now counts as its account type's. The Retirement page names it, and entry refuses new ones.
- **Saved data from a newer Ledgr, or edited outside the app, is read, not refused.** An entry this version can't read is left out, named in a note, and kept in storage. That covers account types, parent categories, strategies, filing statuses, debt kinds, withdrawal orders and splits, Contribution and Salary Profile entries and fields, budget amounts and saved active profiles (see Fixed).
- **An employer match saved below 0 is refused when saved.** One already stored reads as no match, and the projection's notes name the account. Fix it on the Contributions page or in the Contribution Profile.
- **A Roth basis figure saved below $0 counts as $0,** with a note naming the saved figure on Tax Buckets and Performance. Enter the real figure and save. A new save below $0 is refused.
- **Performance:** a year finalized before this release keeps its stored Portfolio row, which may have counted the Retirement rollup twice (see Fixed). A category row that an account's type change left with money before this release shows a "No accounts" badge: set it to zero if an account changed type. Ledgr can't tell such a row from one entered by hand, so it changes no stored row.
- **A second person in a Retirement profile may have run on the first person's retirement age and Social Security.** Check each person's retirement age and Social Security benefit under Profiles → Retirement (the Timeline's "Retirement Age" and the Social Security section's "Benefit"). To repair one, enter the person's own benefit there (a value equal to the one shown isn't sent) or call `retirementProfilePeople.upsertPerson` (see Fixed). No migration changes a saved row.
- **API.** A script that calls `/api/trpc` needs to check each line. Three response shapes change (the Roth group, the reinvested amounts and the bracket room), so that fields that always come together are one object, as v0.10.3's per-account regroup did:
  - **Breaking:** `contribution.computeSummary`'s `people[].periodsElapsedYtd` is removed, and `people[].checksLeft` (the active job's paychecks left this year, counting the job's end and start dates) replaces it. The paydays so far can't say how many checks a job that ends mid-year has left, which the pages need. A script that read `periodsElapsedYtd` reads `checksLeft` (it was periods − `periodsElapsedYtd`).
  - **Changed responses:** a projection's per-account `roth` object moves `basisDrawn` and `growthDrawn` under `roth.drawn` (`{ basis, growth, taxableGrowth }`; `taxableGrowth` is new: the growth the year's tax counts as income). Every retirement row carries `reinvested: { rmd, socialSecurity }`: the RMD money and the Social Security past the need that the year reinvested (read it, not the `rmdExcessHandling` setting, to tell whether an RMD excess was reinvested). A retirement row's `bracketTraditionalCap` moves to `bracketRoom.traditionalCap`, beside the target bracket's top in gross income and the year's other taxable income it is measured against (`bracketRoom: { incomeCeiling, otherTaxableIncome, traditionalCap }`, absent where no bracket target applies). A retirement row's `taxableSS` includes the benefits the year's Roth conversion makes taxable. A working year's `projectedSalaryByPerson` is present on every working year, with one earner too (it was only with two); a person not in it has no salary, and it is absent only when the input names no one. The projection's per-account `costBasis` for a brokerage below cost is what was paid, above its balance (it was capped at the balance), and `unrealizedGain` reads negative. The Tax Optimization row's `acaSubsidyPreserved` is deprecated in favour of `acaStatus` (`kept` | `lost` | `not checked`). Performance's Retirement rows return `null` lifetime gains, contributions and match. `milestones.computeInputs` returns `null` retirement and brokerage for a year with money invested but no breakdown. `retirement.projectionOverrides.clear` returns `{ unknownTypeNotes }` (its old result was the driver's untyped delete result).
  - **Added to responses:** a working or gap year's `rmd` (its RMDs, QCD, shortfall, excess and what was reinvested); year 0's `payLeftOut` (when a household retires this year, is paid and no job ends in it); the draw reason kind `age_59_half_this_year` (with its penalized months); a gap year's `gapDraw.paycheckDeductions` (the paycheck's own lines); a one-person household's `rmdByPerson` rows (no household `rmdDivisor`); each projection year's `sliceTotals` (its money by parent, account type and tax type), `priceLevel` and `brokerageWithdrawals` (the Brokerage page's planned withdrawals drawn, absent with none), and the run's `holdsRealAccount` and `unresolvedLumpSums` (each lump sum that matches no single account, with where its money goes); a split retirement year's `workPay: { total, byPerson? }` and `workShare`; every retirement year's brokerage parts and slices state `intentionalContribution`, `overflowContribution` and `rampContribution` (0 where nothing came in); an account row's draw `penalized: { amount, conversions }` when any dollar of it bears the 10%; each contribution spec's `accountOwnerPersonIds` and `growth` (`pay`, `irs_limits` or `none`: what the engine grows the row with); the strategy comparison's `yearlyWithdrawal` and `yearlySpending` per year; Tax Buckets' breakdown entries' `portfolioAccountIds`; `performance.computeSummary`'s `uncountedByAccounts` on each annual row; `salaryProfile.getById`'s `notes`; `budget.syncBudgetToApi`'s `skippedUnreadable` beside `skippedUnsupported` (the sync preview's `ledgrAmount` can be `null`).
  - **New procedures:** `people.setSpouse({ id, spousePersonId })` (admin; one spouse pair per household; `null` unlinks), `projection.computeTaxBucketsAtRetirement` (Tax Buckets' At Retirement entries) and `retirement.projectionOverrides.listUnknownTypeNotes`.
  - **New inputs:** `retirement.retirementSettings.upsert` takes `rothBracketOverlay` (boolean); a new household starts with it off. A sent `rothBracketTarget: null` turns the overlay off and leaves the stored target. It was documented as "disabled", but read as 12% until now. A contribution account's scaling takes `fixed_dollars`. A projection request's `avoidPenalizedWithdrawals` is applied (it was dropped).
  - **Refused input:** `portfolioSnapshots.create`, `snapshotAccounts.addAccount` and `updateAccount` refuse a row whose tax type its account type doesn't hold (v0.11.0 accepted it; `updateAccount` still accepts a row's own stored tax type re-sent unchanged). An employer match below 0, on an account or a Contribution Profile entry. A Roth basis figure below 0, and a new Roth basis row with only one of its two figures. A withholding table row below 0. `performance.updateAnnual` and `updateAccount` refuse a row that isn't stored, and `updateAnnual` a rollup row. A Plan naming a profile that doesn't exist. Copying a Contribution or Salary Profile this version can't read. The extra-paycheck routing saves, while a household account's Contribution Profile entry can't be read or its account type is unknown. Finalizing the current year while the active Salary Profile holds an entry this version can't read. A projection input whose age or birth year isn't a number, or whose people's ages disagree.
  - **Changed input:** finalizing a year stores Portfolio as the server's sum of the year's account-type categories; a Portfolio total sent with the request is not used. An account sent with no parent category takes its account type's default parent, not Retirement.

### Changed figures

Each line is one corrected rule, with the case that shows it. Your own figures move only where your household has that case.

**Paychecks**

- **A 27-payday year pays all 27 checks** (a biweekly job whose paydays run January 1 to December 31, or a 53-payday weekly one). W-2 wages, household income, tax and take-home rise by one check of salary ÷ 26. $190,000 biweekly in 2026: gross $220,000 → $227,307.69, tax $45,369 → $47,082.65, take-home $153,345.95 → $159,553.45. The extra check puts no money into a 401(k), 403(b) or HSA row, whose IRS limit the 26 checks already set, so contribution amounts and limits don't change, and that check's pay stays in W-2 wages, its tax and its take-home. A payroll contribution with no IRS limit (payroll brokerage, ESPP) is taken on the extra check too, and Contributions doesn't count that money.
- **A bonus dated after a job starts but before its first check is paid on that first check,** instead of being dropped. A job starting Apr 21 with a $20,000 bonus dated May 1 pays it on the May 3 check: the year's take-home goes from $54,816.84 to $68,886.92. Every dated bonus is paid on the first payday on or after its date. So a semimonthly June bonus dated June 14 moves from check 11 to check 12.
- **A negative rate in a stored withholding table reads as 0%,** in the projection, the paycheck and job net pay. Before, it priced a negative tax, so take-home came out high. The Paycheck page names each table it reads with such a rate. The stored table is unchanged.

**Contribution limits and contributions**

- **In the plan's first year, each contribution and its employer match count the checks its job still pays,** not the months left. As of Aug 14, an HSA's money left goes from $900 to $400 (by checks, 8 of 12 paid, not 7 months). First-year saving moves by tens to a few thousand dollars either way, e.g. one demo profile's employee contributions $105,291.66 → $102,051.93 and its match $12,000 → $11,630.77, and later balances carry it.
- **A job that starts or ends in the plan's first year counts its checks left over the schedule's year,** not over the job's own checks. An uncapped scheduled row (a brokerage) and every scheduled row's employer match were too high. Biweekly from Jan 9, the job ending Jun 30, as of Apr 8 (6 checks left): $200 a check to a Retirement brokerage goes $2,400 → $1,200, and a 50% match on $500 a check $3,000 → $1,500.
- **The Contributions page, Savings This Year and Milestones count a job's checks left as the projection does.** The Year-End estimate, a feed deposit's split and Milestones' paychecks left had ignored the job's end and start dates. The same job ending Jun 30 (as of Apr 8, $500 a check) now has $3,000 left in the year, not $9,500, and Milestones count 6 checks left, not 19. A job with no anchor payday walks its schedule from its start date, so one check moves: Savings This Year's year-end goes $19,250 → $18,375 for a Thursday-paid job. A fixed monthly row on a job ending mid-year still counts months on these pages.
- **A 403(b) uses its own Roth/Traditional split instead of the 401(k)'s.** One spouse has a Traditional-only 403(b), the other a 401(k) that is 1/6 Roth. The first spouse's 5% of $110,000 ($5,500) now all goes to the Traditional 403(b), not $4,583.33. A "Changes by year" row saved through the API with only a 401(k) split no longer sets the 403(b)'s split.
- **With two current jobs, 402(g) room that one plan's pay limit frees goes to your other plan.** Job A pays $10,000 and defers $24,500; job B defers $10,000. B keeps its full $10,000 instead of $7,101.45 ($17,101.45 → $20,000.00 in all).
- **A contribution with no job of its own** (an IRA, a personal percent row) uses the job Paycheck shows for its person, when they hold two current jobs. A 10% row with a $40,000 monthly job (started 2024) and a $100,000 biweekly job (started 2021) goes from $4,000 on 12 checks to $10,000 on 26.
- **A person with one account type under both parents has a group for each.** $120,000 of pay at 10% to a Retirement 401(k) and 5% to a Portfolio 401(k): the Contributions page's Retirement saving goes $18,000 → $12,000 and its Portfolio saving $0 → $6,000 (the Portfolio row was counted under the first row's parent). The total, the limits and the room don't change. An unnamed Retirement-parented brokerage contribution account is named "Retirement Brokerage", not "Long Term Brokerage".
- **A contribution account not linked to an account is its own account in the projection** (shown under its name once it holds money). Before, it was added to another account of the same type and owner. Totals don't change. Early-access and RMD figures can, where the account it used to join had another owner or a Rule of 55 date. Link it on the Contributions page to keep it with its balance.
- **A contribution into an account with no balance yet (just opened) is projected on that account,** instead of only in the totals. Where the account is a Portfolio account, its money moves out of retirement money. $2,428 a year saved into a spouse's Portfolio brokerage now shows on that account, and the retirement balance no longer counts it.
- **A household with accounts and a salary but no contribution accounts set up** now has its assumed savings and employer match land in its Retirement accounts of that kind, by balance. Where it has none, they go to a projected Retirement account. Before, the totals held the money but no account row did, and Roth savings added no Roth basis. Saving 29% of $300,000 and stopping at 43: the Roth IRA's basis at 55 is $84,156.86, not $40,000, and the Coast FIRE age is 43, not 44.
- **An employer match on a Roth-only 401(k) shows on that account's own Traditional part.** $4,615.06 a year moves from the Roth row to a new Traditional row; totals don't change.
- **A percent match saved with a ceiling below 0 counts no match,** where it counted the match uncapped. The setup notes name the account.
- **Money set over an IRS limit overflows to its parent's brokerage in every working year,** the plan's first year and a split retirement year's work months included. Before, only growth past a limit overflowed, and the rest went nowhere. A fixed $36,000 Roth 401(k) against the $24,500 limit put $24,500 in and dropped $11,500; now the $11,500 overflows in 2026, and $11,730 in 2027 beside $24,990 in the 401(k). In a split retirement year, nine work months of a $40,000 row save $30,000: $23,500 in the account and $6,500 overflowing. A job that ends or starts in the first year overflows only what its checks that year carry past the limit.
- **A year in which a household retires part-way saves only for the months worked, and records that saving as a working year does.** This applies to year 0 and to a later year in which a job ends. Before, its account parts and slices recorded none of that saving: a part's contribution held only the reported Portfolio rows, and its employer match read $0. Over 4 work months of 12, Bo's 401(k) now records $6,666.67 put in and $4,000 matched. The dashboard's plan pace line and Recommendations' "in retirement terms" figure read such a year too: a split year 0 that saves $1,000 a year shows "About $1,000.00 by 2026". The plan pace help says the work months' saving counts in from the year's start. The Brokerage page counts a 2027 split year's 6 work months, $6,000, beside its $1,000 annual increase: $7,000, where it showed $6,000.
- **A Portfolio row that continues into retirement reports only the retired months that are in the plan.** A retired year 0 as of April 1 (9 months left) reports $9,000 of a $12,000 row, not $12,000. A split year 0 as of March 7 (10 months left) with 4 work months saves $4,000 and reports $6,000, not $8,000, so its part records $10,000, not $12,000. The months before the plan count in neither.
- **A continuing Portfolio row's retired months take only what is left of the year's IRS limit.** Before, each retired month took the limit fresh. A Portfolio IRA set at $10,000 against its $7,000 limit, with 3 work months: the work months save $2,500, and the 9 retired months report $4,500 to the IRA and $3,000 over to the Portfolio brokerage. The IRA records $7,000 for the year (it was $7,750). A retired year 0 as of April 1 reports $4,500 and $3,000, as a working year 0 saves it (the IRA part was $5,250). With limits growing 3% a year, year 5's IRA records $8,114.92 and $1,885.08 is over. A Retirement IRA row that stops at retirement beside a Portfolio IRA row that continues share one limit: the year's IRA money is $5,867.65 (it was $7,338.24) and $5,882.35 is over. A split year 0 on a job's checks (6 of 13 left after April 1): the checks hold $5,000, so the retired months take the $2,000 they leave, and the IRA records $4,307.69 (it was $5,807.69) with $3,000 over.
- **A contribution row with no job of its own is a yearly amount spread by month once its person's job ends in the year.** A $10,000 Portfolio IRA row ($7,000 limit) for a job ending June 30, as of April 1, put in all $10,000 by June, and its retired months added $5,000 more: $15,000 for the year. It now puts in $10,000 over the year: $2,500 in the 3 months before the plan, $2,500 in the 3 work months, and in the 6 retired months $2,000 to the IRA and $3,000 over. In the plan that is $4,500 to the IRA and $3,000 over.
- **A retirement year with no work months records a continuing row, the money over its limit and the annual increase each under its own kind.** A $12,000 continuing row and a $1,000 annual increase in 2027 recorded $13,000 of the row's own money and no increase. They now record $12,000 and $1,000. The Brokerage page showed the increase as $0 that year, and each account's tooltip line held it. Totals don't change.
- **A Portfolio row reported after retirement reports its money over the limit in a Portfolio brokerage.** A Portfolio IRA set at $10,000 against its $7,000 limit reported $7,000; it now reports $10,000, with $3,000 in the Portfolio brokerage. Balances don't change: these rows are reported, not added.

**The Brokerage page's annual increase and planned withdrawals**

- **The Brokerage page's annual increase is always Portfolio money.** A plan with an increase but no Portfolio brokerage now saves it in a projected Portfolio brokerage, not in a Retirement brokerage, so retirement money no longer counts it. A gap year skips the increase with a warning instead of drawing for it ($61,590 → $56,590 of need in an invented gap year with a $5,000 increase), and Simple tax mode leaves it out.
- **The Brokerage page counts the annual increase.** A year's contributions include it, named "Annual increase" in their tooltip: a $2,000 increase saves $20,000 in its tenth year, where $0 showed. Funding Sources shows the increase you saved instead of $0.
- **A planned withdrawal on the Brokerage page now leaves the Portfolio brokerages in its year,** as a brokerage goal does. Before, the projection added it as a deposit. The dual-income demo's $20,000 withdrawal in 2029 takes the brokerage's end of 2029 from $205,611.50 to $164,011.50, and its end of 2047 from $741,663.44 to $591,607.65. The page shows the withdrawal's capital-gains tax; the tax is reported, not paid (see Under the hood).

**Lump sums**

- **A saved lump sum lands on the account it was saved to, by its id** (Changes by year and the Brokerage page). So renaming the account no longer moves it. $8,000 saved to an IRA that was later renamed went $2,000 to another IRA by balance and $6,000 to it; now all $8,000 goes to it.
- **A lump sum that no longer picks one account part is shared over that kind of account by balance,** instead of going whole to the first one listed. That happens when the account is gone, or a name is held in two owners' parts with no owner saved. $8,000 named for a brokerage held as Ann's $30,000 and Bo's $10,000, beside a $40,000 brokerage, now lands $3,000 / $1,000 / $4,000. All $8,000 went to Ann's part. Simple tax mode judges whether such a lump sum is retirement money by the same account.
- **A lump sum lands only on an account part of its own parent category and tax type.** One naming an account that's gone is shared within its own parent: $10,000 of Portfolio money lands on the Portfolio brokerage ($20,000 → $30,000), not on Retirement parts. A lump sum with no parent is Retirement money: one into an IRA its owner holds under both parents lands on the Retirement one. The run's warnings name a lump sum no account can take. One into a kind of account no one holds lands on a projected part of its kind. A $5,000 HSA lump sum went from $0 with a warning to $5,000 on "Retirement HSA (projected)".

**Social Security**

- **Social Security past the year's Retirement budget and its tax is reinvested, not spent.** The year spends its budget and the rest goes to the Retirement brokerage, so brokerage and retirement balances rise from that year on. An invented household's 2049 spending goes $146,834.84 → $101,126.57, with $45,708.27 reinvested.
- **Social Security's first year pays only the months owed.** A benefit starts in the birth month of the year the claim age is reached (at 62, the month after), where the whole year was paid. Bo, born July 1961 and claiming at 67, gets $12,000 in 2028, not $24,000. A spouse's excess starts in the worker's claim month. Coast FIRE ages, the claiming-age explorer's pick and failure ages can move a year. The month is the one owed, not the later month SSA pays it.
- **Someone born on January 1 uses the prior year's full retirement age** (20 CFR 404.102). Born 1960-01-01 with a $2,000 PIA, claiming at 67, she gets $2,026.67 a month, not $2,000.
- **A spouse who claims her own benefit after full retirement age no longer gets a full spousal excess on top of her delayed credits** (42 USC 402(k)(3)(A)). Own PIA $1,000 at 70, with a $3,000-PIA worker: $1,500 a month, not $1,740.
- **A spouse who claims her own Social Security before the worker files gets the spousal excess from the worker's filing year,** instead of losing it for life. With $3,000 and $1,000 PIAs, the worker filing at 70 and the spouse at 62, she gets $1,200 a month from 2035, not $700 ($6,000 a year).
- **A household of three or more people that chooses its two spouses gets the spousal benefit and the RMD spouse table** (Settings → People). A spouse with her own $1,000 PIA, claiming at 62, married to a filed worker with a $3,000 PIA, goes from $700 to $1,025 a month. An IRA owner of 80 with a spouse of 69 and $1,000,000 takes $47,846.89 (Table II) instead of $49,504.95.
- **The claiming-age explorer treats an ending net worth within $1 of the best as a tie, and recommends the earliest such age.** Before, a cent of rounding could pick the recommendation. An age whose ending net worth isn't a number is never recommended.

**Medicare, IRMAA and the ACA credit**

- **The IRMAA surcharge is computed for anyone 65+, whether or not IRMAA awareness is on.** A Medicare couple filing jointly at $300,000 of MAGI shows $5,769.60 a year in 2026 (2 × $2,884.80), not $0. Simple tax mode (no filing status) still computes none.
- **A household that set "On top of my budget" and later turned IRMAA awareness off is charged the surcharge on top of its budget** (it was $0), so its withdrawals rise.
- **New households pay IRMAA on top of the Retirement budget.** A 65+ year above the first tier adds its surcharge to the year's need. In 2026 that is $1,148.40 a person a year at tier 1, up to $6,936.00 at the top tier; a joint couple at $300,000 pays $5,769.60.
- **The first two years after retirement charge IRMAA from your last working years' income,** as Social Security does unless you file Form SSA-44. That income is W-2 wages, plus, in a year when only one of you still worked, the other's Social Security and any withdrawals. Each such year warns. A single person paid $300,000 through 2027 who retires in 2028 pays $6,355.20 in 2028 and again in 2029 (was $0), on top of a $60,000 budget. A couple where one spouse claims $40,000 of Social Security while the other earns $200,000 through 2027 pays $2,296.80 in each of 2028 and 2029 (was $0).
- **MAGI exactly at the top IRMAA threshold pays the top tier:** $6,936.00, not $6,355.20, for Single at $500,000 in 2026.
- **A 2027 year projected from the 2026 table keeps the top threshold at $500,000** (20 CFR 418.1115(e)(2)). Single at $505,000 pays $7,144.08, not $6,545.86.
- **A year that can't pay its IRMAA on top counts it as unmet need,** not as spending below $0. A household out of money in 2030 that owes 2028's $12,710.40 surcharge shows spending $0.00 (was −$12,710.40). Its unmet need ($432,710.40) doesn't change.
- **A withdrawal-sized year that pays IRMAA on top and reinvests RMD money pays the surcharge from that money first,** instead of cutting spending. A strategy amount delivers $137,726 after tax, with an RMD of $297,519.81 and a $5,769.60 surcharge. Spending goes from $131,956.40 to $137,726.00, and reinvested money from $111,713.06 to $105,943.46. The same holds in a plan's first two years, whose surcharge reads the year's own income: it comes out of the year's reinvested RMD money first, then Social Security's surplus is reinvested. The same household's 2026 spending goes from $131,956.40 to $137,726.00. Where the conversion's tax has used up the RMD money, the charge still comes out of spending.
- **An IRMAA-capped Roth conversion stops at or under the tier's threshold, never half a cent over.** With a first tier grown to $221,839.46875, the conversion goes $41,839.47 → $41,839.46. So it no longer triggers the $1,148.40-a-person surcharge.
- **The IRMAA-aware conversion cap applies only when someone is on Medicare two years on** (the surcharge reads income from two years before). A single person of 62 converting at 22% now converts $61,800, the bracket's room, not $49,000.
- **With one spouse on Medicare, the other spouse under 65 is checked for the ACA credit.** A couple of 66 and 60 with $50,000 MAGI keeps it, with $34,600 of headroom.
- **Household income exactly at 400% of the poverty line keeps the ACA credit** (a family of one in 2026 at $62,600).
- **A year whose ACA check didn't run is no longer reported as "ACA subsidy lost".**
- **A new household's ACA household size comes from its return.** One person filing Single is a family of one. So the 2026 ACA cliff for a single retiree under 65 is $62,600 (400% of the $15,650 poverty line), not $84,600. HOH, QSS and MFJ stay at least 2. A projection input with no ACA household size uses the same rule instead of a fixed 2. Saved households send their stored size, so they don't change.

**Required distributions, charitable gifts and the HSA**

- **The year's RMD counts toward its need first; other accounts cover only what's left.** Before, routing drew the need from Roth, brokerage or HSA money too and reinvested the RMD. An invented household's 2039 Roth draw goes $51,465.18 → $0 and its total withdrawal $189,533.95 → $138,068.77, and an account that ran out at 75 no longer does. A household spending $150,000 whose RMD covers it sells no brokerage: the $3,449.65 of NIIT that came out of its spending is gone (it spent $146,550.35), and it reinvests $51,503.90 of the RMD instead of $138,753.91. The early-retirement demo's recommended Social Security claiming age goes 62 → 70, and its accounts run out later or not at all. No success rate, Coast FIRE age or verdict moves. A year whose RMD fits inside its Traditional draw doesn't change.
- **An RMD is taken every year from its owner's RMD age, working years and gap years included.** Before, it waited in the Traditional accounts until the household retired. Ann's $1,000,000 at 24.1 owes $41,493.78 in a working 2026, so 2027's RMD is $958,506.22 ÷ 23.2 = $41,314.92. The RMD meets the year's need first, and its tax is stacked on the pay. An invented household's 2027–2031 working years each take its owner's 401(k) RMD (2027: $94,324.20, $82,052.99 reinvested), and its end balance goes $4,826,592.16 → $4,754,245.26.
- **An employer plan of the job still worked owes no RMD until its owner's separation year,** the year they retire, or the year a known job end falls in if that is earlier (IRC 401(a)(9)(C)(i)(II)). An IRA never waits. The 5%-owner exception isn't modelled.
- **A one-person household's RMD is its owner's own.** Before, it took one RMD on the whole pre-tax balance with no owner, and a Portfolio IRA's share came from Retirement money. Each row now names its owner's RMD.
- **A Portfolio IRA or other Portfolio-parented Traditional account pays its own share of its owner's RMD.** A $246,000 Retirement IRA and a $123,000 Portfolio IRA at 75 owe $15,000: the Retirement IRA pays $10,000 and keeps $236,000 (it paid all $15,000 and kept $231,000), the Portfolio IRA pays $5,000, and what is left after its tax lands in a Portfolio brokerage (a projected one if none is held). A QCD still meets only the Retirement share, and the row's tax leaves out the Portfolio share's.
- **RMD money reinvested past the need is only what the RMD added, after the year's whole draw cost, penalties included.** With an RMD in one person's IRA while the other, 51, draws an HSA, the HSA draw's 20% penalty ($16,306.47) is now paid first. The year spends $60,000 instead of $43,693.53.
- **RMDs for an owner whose spouse on a joint return is more than 10 years younger use the IRS Joint and Last Survivor table.** Owner 80, spouse 69, $1,000,000 → $47,846.89 (was $49,504.95; divisor 20.9, not 20.2). RMD-aware Roth conversion smoothing sizes those couples' future RMD the same way, so they convert less before RMD age.
- **A QCD needs 70½ by the end of the year, by birth month.** An owner born 1956-11-20 gets no QCD in 2026 (was $5,000).
- **A one-person household gets its QCDs, and they count toward its RMD.** At 75 with a $3,000,000 IRA, $111,000 goes to charity. Only $10,951.22 of the $121,951.22 RMD is drawn as taxable income (was no QCD and the full RMD).
- **An HSA's non-medical draws owe the 20% through the year its owner turns 65,** the cautious reading of the year of 65. Born 1961, $10,000 non-medical in 2026: additional tax $0 → $2,000. One demo profile's Coast FIRE success rate goes from 92.7% to 92.1% (stop now: 85.1% → 84.8%).

**Roth conversions and Roth basis**

- **A Roth conversion in the projection adds to the receiving Roth account's basis, on its own five-year clock.** Before, every converted dollar later counted as earnings: taxable, and charged 10% before 59½. Now it comes out tax-free, and free of the 10% once its five years have passed (IRC 408A(d)(3)(F), (d)(4)). An invented early retiree with a conversion ladder pays $7,999.07 of tax in 2032, not $19,904.20. At 59 the seasoned conversions meet the year's $227,716.43 need, where $25,554.54 was delivered, and an account that ran out at 59 lasts to 74.
- **A Roth draw's basis comes out contributions first, then conversions oldest first.** An early Roth 401(k) or 403(b) draw that reaches conversion basis still in its five-year clock owes the 10% on that basis too (IRS Notice 2010-84 Q&A-13), so a later early draw can owe more. A stored conversion total with no year is dated at its row's year.
- **A Roth conversion moves its money from each Traditional part to the same account's Roth part.** 2027's $133,000 conversion lands on Sam's and Alex's own Roth parts: Alex's Roth $0 → $54,223.08, Sam's Roth $127,309.21 → $220,285.84. A test household's 2036 Roth basis capacity goes $1,691,890.54 → $1,123,019.08. Each owner's RMD base holds only Traditional money, so the withdrawal-bracket optimizer's first RMD (2038) goes $6,632.52 → $4,913.39.
- **A Roth conversion whose tax the Retirement brokerage can't fully pay shrinks to what it can pay,** instead of being skipped. With an empty brokerage, it converts only the room that costs no tax. 2026 MFJ, $50,000 of Traditional income, a 12% target and $4,300 of brokerage converts $37,000.04 (tax $4,300.00); it was $0. The full $83,000 would cost $9,820. In such a year the brokerage is drawn to $0, so later years draw more from Traditional and Roth.
- **RMD-aware conversion smoothing sizes its target from the household's Traditional share of its retirement money, and converts the target itself.** Before, it used this year's draw mix and filled the bracket it raised. $50,000 of income, an own 12% target and a $46,175.01 smoothing target converts $46,175.01. It was $151,550, the 22% bracket's top. With conversions off, a $1,000 target converts $1,000.
- **A plan-level conversion rate of 0 turns Roth conversions off,** as Methodology says. Before, only a year's override of 0 did, and a plan rate of 0 converted the 0% bracket's room. MFJ 2026 with no taxable income converted $32,200; it now converts $0. A 0% Bracket Ceiling with no conversion rate still converts the 0% room.
- **A Roth conversion is sized, taxed and capped with the Social Security it makes taxable** (IRC 86, Pub 915). A conversion is income, so it can make more of the year's benefits taxable; before, the year's taxable share was held fixed. Single with $20,000 of benefits, $60,000 of Traditional money and a 12% target now converts $49,500, not $60,000: the conversion makes $17,000 of benefits taxable, and both fill the band. A test household's 2057 conversion makes $65,664.61 of benefits taxable (was $8,599.77), so its tax goes $7,185.72 → $14,033.50 and the plan's lifetime tax $62,678.12 → $69,525.90. The IRMAA-aware cap counts those benefits in MAGI, and the year's MAGI, gains stack and IRMAA lookback read them. A year with no benefits, or no filing status, doesn't change.
- **The bracket optimizer scores a plan as it runs when a conversion rate of 0 is saved,** for the plan or in a Changes by year row from its year on. One test household's 12% candidate's net cost goes $261,564.63 → $821,512.07 with a plan rate of 0, and $261,564.63 → $279,659.56 with a Changes by year rate of 0 from 2035. The recommendation stays 12%.

**Withdrawals, strategies and the retirement years**

- **The projection runs its end year:** a plan to 95 has its row at 95 (it stopped at 94). End balances, the Coast FIRE end balance, the Simulation's last figures and final-year rankings read that year. A success rate can only hold or fall: the debt-payoff demo's Coast FIRE age goes 44 → 45 (Simulation 62 → 63), and one invented household's Simulation success rate 50% → 30%.
- **A plan that starts retired spends, is paid Social Security, grows and pays IRMAA for only the months left in its first year** (10/12 as of March 1), as a working first year already saved and grew. The recently-retired demo's first-year spending goes $60,480 → $50,400 and its draw $65,690.91 → $54,236.36. The sustainable withdrawal, Coast FIRE's expenses at retirement, the starting-income tile, the strategy comparison and the Simulation's spending stability still read that year as a rate a year. The RMD stays whole. The part year's draw is taxed as a part year's income, so its tax is lower than a whole year's share.
- **Later years read a part first year as a whole tax year.** Its draws, gains and Social Security are taken at its months' rate; an RMD and a conversion count as they are. The IRMAA charge two years on and the next year's senior deduction read that whole year, and so does the first year's own IRMAA share. A household retired as of October 1 that needs $240,000 a year recorded $60,000: its 2028 surcharge goes $0 → $2,296.80, and its 2026 share $0 → $574.20 (3/12). For one needing $200,000 a year, the 2027 tax goes $18,666.67 → $19,333.33, as the senior deduction phases out. A gap first year's draw is read the same way. A first year with no months left (December 16 on) records no tax year unless someone worked in it, so year 2 reads its own income ($0 → $2,296.80 for the same household). The first year's own tax, bracket and conversion room still read its months left.
- **The first year's ACA cliff and its Roth conversion's IRMAA cap read its whole tax year.** Retired with three months left at $100,000 a year, the household loses the ACA credit; the months' $25,000 kept it. An IRMAA-capped first-year conversion stops where the whole year reaches the tier: $168,000 → $18,000 in one test case.
- **The first retirement year reads the last working year's income** for its senior deduction, as every later year reads the year before. Before, it read none and took no senior deduction. A couple 65+ where Ann works through 2026 at $170,000: the 2027 deduction goes $0 → $9,600 and its tax $4,444.44 → $3,377.78. A gap year reads the year before the same way: a 2028 gap year's tax goes $11,312 → $10,592 with a $6,000 senior deduction.
- **A later retirement year in which an earner's last job ends is split by their work months.** Those months are paid, saved and matched; the year's draw covers only the retired months, taxed on top of the wages, and Social Security is paid for each earner's own retired months. A job ending June 30, 2027 pays its six months ($60,000 of a $120,000 salary), where the year counted no pay. A job that runs past the year isn't split. This year is split the same way (see the next lines).
- **A household that retires this year with nobody paid in it is a retirement year from the start.** Before, year 0 ran as a working year: no draw, no RMD, no tax, and its spending for the months left went unfunded. Now it spends $33,333.33, draws $41,666.66 (RMD $41,493.78) and pays $8,333.33 of tax in the test case. One test household's Simulation success rate goes 30% → 10%, as its year 0 now draws.
- **A household that retires this year and is paid until a job ends is split at the job's end month.** Its work months are paid and saved, and its retired months spend and draw, RMD included. Before, year 0 ran as a working year for all its months left, or, as of January 1–15, as retired all year with its pay dropped. In the test case, year 0's pay goes $100,000 → $40,000 and its spending $0 → $20,000. Saving counts only the work months: $16,666.67 → $6,666.67, match $10,000 → $4,000.
- **A split year 0 (retiring this year, with a job that ends partway through it) now taxes its withdrawals on top of the whole year's wages, including the months before today.** Before, it counted only the months from today. Example: an RMD of $41,493.78 on $120,000 a year until June 30, as of March 7, is taxed $12,448.13, not $8,448.13.
- **The whole tax year that later years read counts each earner's wages for the months they worked.** Two earners, Ann $160,000 for 8 months and Bo $30,000 for 3: the record was $261,250 (2028 IRMAA $2,296.80), now $280,000 ($5,769.60). An earner who starts work in this year counts from their first day: $300,000 a year from March 1, as of April 1, was recorded as $300,000 (IRMAA $5,769.60) and is $250,000 ($2,296.80).
- **A gap year's tax uses a retired year's tables, the 65+ additional deduction included,** where someone is 65 or over. An invented household's gap-year tax goes $12,739.17 → $12,522.81, and its draws shrink by about $250 a year. No success rate, verdict or Coast FIRE age moves.
- **A gap year's take-home is the earner's Paycheck-page net.** It uses the paycheck's W-4 status, extra withholding and deductions, in place of an income tax on the wages and a payroll tax the engine built itself. Later years' withholding tables grow from the Paycheck page's tax year, as each tax table does. Additional Medicare is what each employer withholds past $200,000, with no true-up; the draw's own tax is still priced on what is owed, stacked on the wages. An earner paid with no paycheck brings home $0, with a warning. In the 2028 test case a gap year's tax goes $10,592 → $11,417.04 (the paycheck's loss $7,430.04, the benefit's stacked tax $3,987). Two invented households' gap-year needs rise by $216.33 to $385.72 a year (one household's first gap year doesn't move), and a gap year's pay tax is priced to the cent as a retirement year's work months are (at most $0.11).
- **A gap year takes its RMD before its need is tested,** and the rest of the draw runs through the retirement year's own draw (see the RMD lines above).
- **A gap year's draw pays its own tax in full,** sized by the same search a retirement year uses, not three fixed passes. MFJ 2026, wages $700,000, multiplier 3, a $15,000 need from the HSA: draw $28,125 → $30,000, unmet $937.50 → $0. One demo profile's gap year draws $65,994.89 instead of $65,981.22. Its Simulation bands move by up to $700.03.
- **A gap year's brokerage draw pays the 3.8% NIIT** when wages and the draw put MAGI over the threshold. MFJ 2026 with $300,000 of wages: the draw's tax rises from 15% to 18.8% of an all-gain draw, and the draw grows to pay it.
- **In a gap year (one person's pay gone before withdrawals start), Portfolio saving comes only from the pay left after spending.** The part a draw would have had to fund is skipped and warned. $60,000 pay with $16,590 tax leaves $43,410. Against $40,000 spending, $3,410 of a $6,000 Portfolio saving is kept and $2,590 is skipped.
- **Bracket filling draws the sources past Traditional by what each next dollar costs.** The cost counts ordinary tax, the gains it pushes up or realizes, NIIT, and the Social Security it makes taxable. A Roth 401(k) counts at its taxable share. So brokerage at 15–18.8% is drawn ahead of HSA or Roth growth at 22%. In one test household's Simulation path, lifetime tax falls $30,554.27 and IRMAA $6,890.40. The early-retirement demo pays $7,318.18 more tax and $5,032.57 less IRMAA, since the walk takes the cheapest dollar each year without looking ahead.
- **Bracket filling holds no conversion room the conversion can't fill.** It holds none past the Traditional left, and none in a year that opts out. With $30,000 of Traditional left and drawn, $70,000 of brokerage now draws at 0% instead of 15%: free gains room goes from $0 to $101,100.
- **The tax multiplier scales the gains tax too, and the withdrawal walk prices both under it.** 2026 MFJ, $150,000 ordinary and $40,000 gains, multiplier 1.2: the year's tax $24,408 → $25,608. A brokerage goal's $10,000 of gains at multiplier 1.5 costs $2,250 instead of $1,500. The "why this account" rates scale with it (e.g. 12% → 18% at 1.5). Only a household with a multiplier other than 1 moves.
- **59½ is judged by birth month, and the year it falls in charges the 10% only for its months through the month of 59½.** The year's draws are spread evenly over its months. Before, the 10% stopped in the year of 60: January–June births were charged a year past their 59½ date, and July–December births drew free in the months before it. That year is now drawable, so a 401(k) at 59 with a July birth delivers $180,113.72 where it was locked ($0 → $180,113.72, unmet need $180,113.72 → $0). A Roth draw's growth is income for those months too: born May 1967, taking $38,000 in 2026 with $3,000 of earnings and a 2022 conversion of $30,000, the growth is $2,750 of income ($3,000 × 11/12) and the 10% $3,025 ($33,000 × 11/12 × 10%). The early-retirement bridge keeps that year. A birth on the 1st is charged one month too many (day of birth isn't known). Tax Buckets still judges 59½ by year of age.
- **The 10% on an early Roth 401(k) draw is charged on its growth share, not on the basis it returns.** At 57 with no Rule of 55, $60,000 drawn from $150,000 with $90,000 of basis: additional tax $6,000 → $2,400.
- **Percentage-mode withdrawals read each split as its part of the year's splits,** so a year draws its need. Splits summing to 120% drew $120,000 on a $100,000 need; now $100,000 ($50,000 / $50,000). A negative split counts as 0. Splits summing to 0% drew nothing. Now the need is drawn from every account in proportion to what each can give ($75,000 / $25,000 from $300,000 / $100,000). The year's warnings state each correction.
- **A new household's Waterfall withdrawals keep its own account order.** The Roth bracket overlay (Traditional first, capped at the bracket target) is now a setting, off for new households. On a $100,000 need with the brokerage first, $100,000 now comes from the brokerage instead of the 401(k).
- **Unmet spending in a retirement year is the need less what was actually delivered,** not the router's trial shortfall. A plan that stopped saving at 42 showed $16,178,953.24 unmet at 61 against a $191,082.65 need. It now reads $159,997.79 ($191,082.65 need less $31,084.86 delivered).
- **A retirement year short only because the rest of the money is locked before 59½ gives `penaltyGap` as its failure reason, not `shortfall`.** Its locked and Portfolio parts are stated in the unmet need's dollars. Retiring early, stopping saving at 40, age 58 leaves $24,055.55 of a $174,867.69 need unmet once the brokerage runs out. Its locked part goes from $4,406.86 to $24,055.55. Pass/fail, Simulation success rates and Coast FIRE ages don't change.
- **Coast FIRE's stated need for the first retirement year matches the budget the plan uses.** With a monthly figure typed for the retirement year and a loan ending the next, it no longer applies the loan cut the plan skips ($51,660 → $73,800 on the test case).

**Accounts and brokerage basis**

- **Two accounts with the same name and owner, one saved for retirement and one in your Portfolio, are two accounts in the projection.** Before, one Retirement account held both. The Portfolio money no longer counts as retirement money or pays retirement spending. A $40,000 Retirement brokerage beside a $60,000 Portfolio brokerage of one name: the balance at 60 goes from $2,883,056.96 to $2,576,976.84. The Simulation's median end goes from $7,107,844.97 to $6,104,429.17. Success rates and the Coast FIRE age (47) don't change. Two strategies' budget stability goes from 100% to 90%, and one's spending stability from 50% to 40%. An account's differently named sub-type rows (e.g. an ESPP row) are now one account.
- **Snapshot rows not linked to an account are no longer merged by name.** Two same-named unlinked rows of one owner, account type and tax type are two accounts in Tax Buckets and the projection. Unlinked 401(k) rows of $200 and $300 under one name were one $500 account; now they are a $200 and a $300 account. Totals don't change. The projection's notes count such rows and ask you to link them.
- **A snapshot row saved with a tax type its account type can't hold counts as that account type's,** in every projection and Net Worth figure. Before, they counted it two ways. A 401(k) row saved as after-tax with $10,000 counts as $10,000 of Traditional 401(k) money (after-tax $10,000 → $0, pre-tax +$10,000). Years already finalized keep the split recorded then.
- **An account saved with a balance below $0 starts the projection at $0.** The other accounts of its kind, in the same Retirement or Portfolio group, cover what they can, once. A note names it, with any amount they couldn't cover.
- **Brokerage cost basis is what you paid,** in every Projection and Simulation trial. A loss no longer writes it down to the balance, so a later recovery isn't taxed as a gain. Bought for $15,000, fell to $10,000, back to $15,000: a $6,000 sale has a $0 gain, not $2,000. Simulation bands move by at most $162 in one test household. No success rate or Coast FIRE verdict changes.
- **A row's cost basis counts only where its own account type tracks basis.** An IRA row linked to the same account as a brokerage row no longer takes a share of its basis: a $3,000 brokerage row and a $1,000 IRA row with $2,000 of basis count $1,500 of after-tax basis in Tax Buckets and the projection's start, not $2,000. So draws carry more gain and tax.
- **Tax Buckets' access split gives each part of a brokerage account its own share of the basis:** $2,000 of basis on an account held $3,000 by one owner and $1,000 by the other splits $1,500 / $500, not $2,000 / $2,000. A part whose account has no cost basis entered shows no split, as the projection reads it.
- **A plan with no accounts entered (Simple mode, a fresh install) follows its money per account part,** as plans with accounts do. Simple figures move by cents. Where Simple holds both a Roth IRA and a Roth 401(k), the Roth IRA is drawn first. One test household's retired-year IRA draw goes $100,840.96 → $91,003.35; the total, tax and success rate don't change. With no accounts, a brokerage goal draws only Portfolio money.

**Plans with no accounts entered, and Simple tax mode**

- **The Brokerage page counts only Portfolio money,** the money goals can draw. A test household that showed $2,878,566.57 of brokerage money in 2069 (all of it retirement money) now shows $0, and the page says no Portfolio accounts were found. A goal's projected balance is Portfolio money only. A Portfolio holding with no cost basis tracking shows a $0 basis instead of an estimate.
- **The Retirement table counts only Retirement money,** and brokerage saving and HSA withdrawals no longer appear as Traditional: in one 2035 example, $168,925.15 of Traditional saving is $29,279.77; the rest was brokerage. Balances, tax and success rates don't move. Brokerage saving shown on the Retirement table leaves out the annual increase, which is credited beside it.
- **The Retirement table's growth tooltips, and each account type's balance in the retirement-year withdrawal tooltip, show the year's figures** instead of $0.

**Retirement table**

- **With no person filter, the Pre-Tax withdrawal cell no longer counts HSA draws,** which the HSA cell already shows: the early-retirement demo's 2063 cell goes $333,879.40 → $119,379.21. A plan whose only such draws were HSA draws no longer shows the Pre-Tax withdrawal column.
- **Under a person filter, every cell is that person's own:** salary ($0 with no job, "---" when the year doesn't say whose), savings rate (their saving over their salary: the dual-income demo's second person in 2045 reads 10.0%, not 18.5%), contributions and match, withdrawals by account type and tax type, the withdrawal total, and each balance tooltip's money in, money out and start of year. A contribution's lines follow the owner of the account it pays, not who set it up, and a joint account's show only with no filter. Household facts in a person's tooltip (Social Security, an RMD, lump sums, the budget, the tax) are labelled as the household's.
- **A part's row reports its balance to the cent:** a part under $1 shows its cents, not $0. The largest move is $0.92.

**Performance and Milestones**

- **The Performance page's open-year lifetimes follow the rule finalizing stores.** Portfolio's lifetime gains, contributions and match are each category's latest lifetime added up, plus history kept only in Portfolio rows, instead of last year's Portfolio lifetime plus the year's flows. So an earlier doubled lifetime no longer carries on (e.g. 2,080 → 1,080 lifetime gains over a 401(k)/IRA at 1,000). A category whose first row is open starts from what that row carried in, not $0. A year with category rows but no account rows shows a Portfolio row. Balances and flows don't move.
- **The Retirement tab counts each account by its own parent category:** a 401(k), IRA or HSA saved under Portfolio leaves its figures, rows and quick select, and a brokerage saved under Retirement is counted. A year whose mixed category row its accounts don't cover to the cent shows no Retirement row and is named. Retirement rows carry no lifetime figures (nothing showed them).
- **Milestones' Fidelity checkpoints, a retirement or brokerage custom goal and the dashboard's Readiness split a past year by each account's own parent,** where they used each account type's default parent. A year with money invested but no breakdown shows as not known and is named, not as $0.

**Cents**

These lines move balances by cents to a few dollars. No success rate, failure reason or verdict moves with them, except two signed "money runs out" years.

- **The tax-bucket totals equal the sum of their accounts at every step,** so rounding cents no account holds no longer compound. The largest move is a long plan's Simulation end balance: −$6.03 on $67.9 million. Two Simulation runs' "money runs out" year moves by one year.
- **A category's growth is the sum of its accounts' cents,** not its own rounded product. The largest move is a strategy comparison's 2086 balance, −$4.04.
- **An amount spread over several account parts places its whole amount; the largest share takes the cents left.** Before, the last part took them. Three equal HSA parts sharing $100 now read $33.34 / $33.33 / $33.33, the first taking the extra cent. A percentage-mode split draws its target to the cent and never leaves a part below $0 (a year's draw $170,460.83 → $170,460.84, its last brokerage cent drawn instead of left unmet).
- **A snapshot suggestion that splits one linked balance over an account's parts gives the leftover cents to the largest part.** So a $0 part is never suggested a negative amount. $1,000.01 over $500 / $500 / $0 suggested −$0.01 for the empty part; now $500.00 / $500.01 / $0.00.
- **A part holding under $1 beside parts at $0 no longer takes a whole inflow** (a contribution, match, ramp, lump sum or reinvested RMD excess). Its share blends from its balance toward the $0 split. A $0.50 Roth part beside a $0 one now takes $3,500 of $4,000 instead of all of it. No baseline household or demo profile moves.
- **A brokerage's cost basis falls by exactly what its accounts sold in each draw,** and rises by what they took in from a reinvested RMD excess. Before, one rounded amount covered the whole draw. The two differed by at most 1¢. No baseline household or demo profile moves.
- **Roth conversion basis is kept only as each year's conversions,** so rounding no longer makes a cent of conversion basis that was never converted.

**Budget**

- **A budget amount saved as text (some installs since tag 0018) reads as its number.** Before, a column sum joined it as text ("0500…"), on the Budget page, in the annual total and in every projection's expenses. An amount that isn't a number counts as $0 with a note and is never pushed to the budget app.

### Added

- **Qualifying surviving spouse is a filing status** (first-run wizard, Taxes page and its confirm prompt). It uses the joint rates, deduction, LTCG and NIIT figures. It uses the single Social Security, Additional Medicare, senior-deduction and IRMAA figures, and the married 65+ add-on. Projection years file as Single.
- **Settings → People has a Spouse column.** With two people, each row reads "<the other person> (if filing jointly)". With three or more people, an admin picks each person's spouse ("None" or another person).
- **Retirement → Projection lists what the plan doesn't include:** a closed "What this plan doesn't include" list of 13 items (e.g. state tax, other income, a first death, itemizing).
- **A contribution account's scaling offers "Fixed dollars",** which keeps the row's dollars every year. The scaling that was labelled "Fixed amount" grows the row with IRS limits every year, as it always did, and now says "Grows with limits". Nothing stored changes.
- **The Paycheck page names a year with more checks than usual:** "27 checks this year (salary ÷ 26 each)".
- **A split retirement year's Salary cell shows the work months' pay,** with the tooltip "Pay for the work months, not drawn for spending". Under a person filter it shows that person's part, or "---" with "This year's work pay isn't split by person" when the household is paid on one salary.
- **The Performance page's year row and the finalize review show a "No accounts" badge** on a category row that holds money no account row of its year counts, with the advice to set it to zero if an account changed type.
- **Retirement → Changes by year names each lump sum that matches no single account:** its label, amount and year, why it matches none (its account is gone, or its name matches no account or several), and the accounts that share it by balance.

### Changed

- **The Projection table's Roth note** shows one basis figure (the penalty-free basis at the start of the year) and drops "$X left". Growth drawn before 59½ reads "growth taxable (under 59½)". A penalized draw adds "$X penalized (under 59½)" and, when it took conversions still in their five years, "drawn within five years of conversion: $Y (year)". A Rule of 55 draw's growth no longer reads "penalized", and past 59½ no longer reads "taxable". A Roth IRA's eligibility note names only penalty-free basis (at most the balance), the conversions in their five-year clocks and the year the first frees.
- **A retirement year with Social Security above its spending shows "Social Security above spending, reinvested"** in the brokerage's withdrawal and balance tooltips, the Total Withdrawals tooltip and the chart. A spent RMD excess reads "RMD excess spent (not reinvested)" everywhere. The "Reinvested into" pick stays usable under "Spend it".
- **The Retirement table's bracket-filling note and Methodology's decumulation steps and RMD section** say the RMD counts toward the need first.
- **Every Projection table, chart and year list gains its end-year row.** "Projection Through", the report's end year and the dashboard's "Lasts to {endAge}+" read it. Portfolio Survival's tooltip reads "funded from age 65 through age 95", not "through age 95 — a 30-year retirement".
- **The projection's job-dates note** ends "— counted in whole years, except a job ending in the retirement year, which counts its months." (A job ending in this year's retirement counts its months too.)
- **When a household retires this year and is paid, but no job ends this year, the Projection table now notes that this year counts as retired with its pay left out.** The note tells the user to set the job's end date to split the year: "No job ends this year, so Ledgr treats this whole year as retired and leaves out this year's pay. To split the year, set the job's end date."
- **A gap year's row names its paycheck deductions:** "less $Y tax, $D of paycheck deductions and what's saved". The warning for pay with no paycheck names whose pay it is ("Bo's pay has no paycheck ...").
- **The Maximize QCD help and the report's QCD note each gain a sentence:** "The gift sits on top of your Retirement budget; it is not paid out of it."
- **An account's eligibility note in the year 59½ falls reads** "Eligible from age 59½ this year — N of 12 months' draws penalized, through the month of 59½".
- **Performance's "Portfolio" tab and account quick-select read "All accounts",** and the Realized vs assumed card's help names "this page's All accounts return".
- **With no accounts entered, the Retirement page's notes say so** ("No accounts are entered yet, so this shows totals only. Add your accounts on the Portfolio page to see each one.") and point to the Portfolio page, instead of telling an Advanced-mode user to switch to Advanced tax mode. The Retirement table shows the brokerage contribution column when the Retirement brokerage takes overflow saving.
- **Simple mode's notes say it leaves out Portfolio savings,** the Brokerage page's annual increase included (Methodology and the Simulation bar's tax-mode tip). Simple mode's Simulation no longer repeats the notes about snapshot rows and contribution accounts not linked to an account.
- **The Retirement table's account tooltips list only accounts holding money or moving over $1 that year,** so idle empty accounts no longer show in retirement years. A working year's tooltip lists an account its gap draw emptied, and its year change lists that draw as "withdrawn".
- **The withdrawal explanation states each source's cost as tax per dollar drawn.** "Taxed at your 22% ordinary income rate" becomes "about 22¢ of tax per dollar drawn", with the reason after it. A cost that rounds to 0¢ reads as untaxed.
- **The Brokerage page's withdrawals tooltip is headed "Withdrawals"** (was "Goal Withdrawals") and lists each planned withdrawal under its label. The Planned Events card says what each planned withdrawal drew. It names one dated in retirement, which isn't drawn. "No Portfolio-category accounts found" shows only when no year of the plan holds Portfolio money.
- **The Projection table's and chart's "Unmet need" tooltips** read "penalty-locked money could cover $X" and "Portfolio money could cover $X", instead of "excluding … -$X". The two can overlap, and each can be the whole unmet need, so they are never added.
- **Every retirement year with a material unmet need counts it in the table row's warnings,** so plans that run out show warnings on years that had none. In a withdrawal-sized year, the amount shown is before tax, though it is worded as spending. No figure, verdict or success rate moves.
- **The Projection's setup notes count contribution accounts and snapshot rows that are linked to no account.** The Contributions banner reads "Unlinked contributions are projected as accounts of their own. Link each to its account to keep its balance and contributions together."
- **The Retirement page names each snapshot row it counts under another tax type,** and entry refuses a new one ("401k balances can't be saved as After-tax. Choose Traditional or Roth."). The Contributions page's sub-account tax-type controls list only the types the account holds. A row carried over unchanged into a new snapshot still saves.
- **A balance tooltip lists every account part,** two same-named ones included.
- **In the lump-sum picker, an account held as both a Traditional part and a Roth part lists each part separately,** labelled "(Traditional)" and "(Roth)" (Changes by year and the Brokerage page).
- **The Taxes section's conversion picker and both Bracket Ceiling pickers show every saved value as itself.** A saved 0, 35% or 37% ceiling showed as "10%"; a saved conversion rate of 0 now reads "Off (rate 0)". With no conversion rate saved, the picker shows "Same as Bracket Ceiling (N%)". Apply on the bracket recommendation sets the Bracket Ceiling only, unless a conversion rate is saved, so a saved rate of 0 stays off.
- **The IRMAA Roth-conversion warning names the tax year it read** ("IRMAA: the <year> Roth conversion of $X pushed <year> MAGI over the $C cliff — $Y/yr surcharge a person"). It labels its surcharge per person: a couple both 65+ pays twice.
- **A retirement year whose IRMAA surcharge reads a working year warns** with the amount, the tax year and the MAGI, and says to file Form SSA-44 when stopping work. Methodology's IRMAA paragraph says the first two retirement years read the last working years' wages.
- **The RMD shown for an owner whose spouse is over 10 years younger is lower, with its divisor** (e.g. 24.1 at 78/65, was 22.0). Methodology's RMD paragraph names the Joint Life table.
- **Tax Buckets reads each account type's early-access rule through the engine's own function,** so it can no longer show money the engine draws as locked. No current account type's figures change.
- **IRMAA and ACA help.** The IRMAA (65+) help, the Discretionary Withdrawal Order help and Methodology say the surcharge is charged for anyone 65+, with IRMAA awareness on or off. Awareness only stops Roth conversions below the next cliff. Methodology's cliff-checks step says IRMAA warns only when a Roth conversion crossed a tier. ACA warns when income crosses the 400%-FPL cliff while anyone is under 65, with ACA awareness on. Simple tax mode charges no IRMAA (it has no filing status).
- **The brokerage-first note shows whenever brokerage-first is the withdrawal order** (Taxes in Retirement and the Projection card's withdrawal panel), not only with ACA or IRMAA awareness on.
- **The Decumulation Methodology page's Defaults table** says percentage splits are scaled to sum to 1.0, and that the bracket target applies to Waterfall with the overlay on. Its Changes by year table says "a conversion rate of 0 turns conversions off; a bracket target of 0 converts the 0% bracket's room".

### Fixed

**Saved data this version can't read**

- **A snapshot row or contribution account whose saved account type this version doesn't know no longer crashes the Retirement projection and Tax Buckets.** Both leave it out and name it, with the row's amount. Net Worth keeps counting the row by its saved tax type. A contribution account of such a type is also left out of Contributions, Paycheck and the profile tools, with a note, and its net pay per check is never stored.
- **A Contribution Profile field or entry this version can't read is left out and named,** on the Contribution Profile editor (which shows its amount as "Missing"), the Contributions page, the relocation tool and the Projection's setup notes, instead of stopping every read. A save or patch keeps it, or refuses cleanly, naming it. A budget-linked edit or a match type change leaves it as stored. A linked budget item whose amount it holds shows "Missing", not "Not Set", and a push leaves it out and names it instead of pushing $0.
- **A job's net pay isn't stored while any household account's Contribution Profile entry can't be read.** The extra-paycheck routing saves refuse, naming the account or deduction.
- **A Contribution or Salary Profile entry with a newer Ledgr's key is read with its known fields, and the key is kept.** Before, one such key stopped the Retirement page loading.
- **A Salary Profile entry this version can't read is left out and named,** on the profile editor, the Contributions page and the projection's setup notes. That job has no salary in the profile, and a save keeps the entry. Finalizing the current year is refused while the active Salary Profile holds one, so its income isn't recorded as $0.
- **Copying a Contribution or Salary Profile this version can't read is refused, naming it,** instead of making an empty copy.
- **A saved active profile that's gone, or isn't an id, reads as none chosen, with a note** in Profiles and Plans and the Projection's setup notes ("The saved active <kind> profile is gone, so none is active."; for Retirement, the first one is used). The app no longer switches to the first profile on its own.
- **A saved withdrawal order or splits, or a saved Changes by year row, that names an unknown account type no longer breaks the projection.** That account type is left out, the rest runs, and the warnings name each one. A list it empties is removed. A lump sum aimed at a parent category this version doesn't know is left out the same way, with its amount.
- **One refused field in a saved Changes by year set leaves out only that field, lump sum or row,** with a note. Before, the whole set dropped from every projection while the editor still listed it.
- **Changes by year and the Brokerage page's planned events open and save when they hold such an entry.** The editors leave it out and say so, and a save keeps it. Deleting its row removes it with a note. The Brokerage page shows its projection again where the request used to fail.
- **Saving the withdrawal order or splits on the Taxes section keeps a newer Ledgr's entries** for account types this version doesn't know. One swap used to erase them.
- **A saved withdrawal order or splits of another shape read as the defaults, with a note,** instead of breaking or skewing the projection. So do splits holding a share that isn't a number from 0% to 100%, which drew NaN.
- **A saved spending strategy this version doesn't know runs as Fixed Real, with a note,** instead of breaking every projection. The strategy picker shows it as "Unknown (key)", with Fixed's inputs under it.
- **A saved withdrawal routing mode this version doesn't know runs as Bracket Filling, with a note.** Before, it ran as Waterfall while every page showed Bracket Filling.
- **A Retirement Profile's saved filing status this version doesn't know reads as Auto (this year's status), with a note.**
- **A saved debt kind this version doesn't know is judged as Other,** and the Debts card labels it 'Unknown kind "<kind>" (judged as Other)'. Before, it broke Milestones and the card.
- **An account whose saved owner is no longer among the household's people no longer fails the projection.** It runs with no person's age rules (early-withdrawal age, RMDs, QCDs), its money still counts in the household's figures, and a note names it: "Account "<name>" names an owner who isn't among the household's people. ... Set its owner so its age rules apply."
- **Two matched splits of one account are matched once and named,** in the Projection's setup notes and on the Contribution Profile's page, instead of breaking the read. A save that adds one is refused, naming them.
- **The strategy comparison, the Relocation tool, the claiming-age explorer, the stress test, the bracket optimizer, Tax Optimization and Coast FIRE show every setup note the projection shows.** Before, only the Retirement page did.

**Budget, utilities and tax tables**

- **A budget-app pull skips and names an item whose saved amounts have no linked column.** Before, it overwrote the item's last column, another scenario's amount (YNAB and Actual alike).
- **Saved budget amounts that aren't a list, or stop short of a column, read as $0 there, with a note.** Before, every budget reader threw, so the Budget page and the push failed for that profile. A stored empty column reads "no saved amount".
- **Adding or removing a budget column acts by column index on an item whose amounts stop short,** so no column shifts and no $0 is made up.
- **The push and pull previews show what the push and pull do.** An amount that isn't a number, or a linked item whose amount is unknown, shows as not pushed, never as $0, and the toast names it. An item the pull skips is named, not listed as a change. The push note says "no saved amount for this column" apart from "saved amount isn't a number".
- **Two utilities on one budget category no longer stop the utility cost pull.** Every other utility's costs are pulled and those two are named as not pulled; months pulled before stay as they are.
- **A withholding table save with a row below 0 is refused, naming the field,** and a table whose rows don't continue saves with a warning naming the row.

**Projection and engine**

- **The "tax data is behind" notice no longer flags next year's IRS and Medicare tables before Dec 31** (the year's withholding tables come out mid-December), nor the new year's poverty levels before Jan 31.
- **A plan run on a snapshot dated Jan 1 projects from that year.** West of UTC it started from the year before. A payday on the snapshot's date counts as paid, and the year's contribution caps count checks by calendar day in every time zone. A date-only field, such as a relocation's age on a Jan 1 snapshot, reads its calendar day too.
- **A mortgage paid off on Jan 1 ends its budget line the next year** in US time zones; before, it ended a year early.
- **A projection request's `avoidPenalizedWithdrawals` is applied** instead of ignored. Partial withdrawal splits are accepted in the sent defaults and saved settings, a category left out at 0%. A tax-preference key that names no account category is dropped, not refused.
- **With no retirement profile, the projection and the year-end withdrawal rate use the household member with the lowest person id,** if the primary person has no retirement-settings row. Before, the projection loaded nothing and the rate fell back to its default. With no primary person, the same lowest-id row is picked, not the first in database order.
- **With a Retirement profile, saving a person's retirement settings writes that person's own row.** It wrote only the settings row, so a second person ran on a copy of the first person's retirement age and Social Security. The save now makes a missing row, takes the Social Security amount and start age sent, and takes a changed retirement age. A changed end age reaches every person's row. A test household's second person goes from retirement age 62 and $3,100 a month to 60 and $1,200, the values their own settings hold. No migration runs: a data step can't tell a copied row from a deliberate edit. To repair a row saved before this release, enter the person's own benefit under Profiles → Retirement → Social Security (a value equal to the one shown isn't sent), or call `retirementProfilePeople.upsertPerson`.
- **The Simulation's spending-stability bands start at the first year that spends.** A household retired before the plan starts had its first band labelled with its retirement year (2019 at 68, where the plan starts in 2026 at 75).
- **A year that draws penalized money to fund its need no longer also warns that the need went unmet.**
- **The Projection table's warning for a year it can't fund states the year's own unmet need.** It no longer says "insufficient funds across all accounts" when money is only locked, or quotes routing's trial amount. It no longer blames a penalty in a year a paycheck is gone. For a retirement year, it says what penalty-locked or Portfolio money could cover: "$24,055.55 of this year's spending can't be funded. Penalty-locked money could cover $24,055.55 of it."
- **A draw whose account kind has no account to take from shows the shortfall warning,** instead of being skipped without a word.
- **In a year when only one of you works, the tax estimate no longer treats saving into a brokerage or an IRA as lowering taxable wages.** It leaves out HSA payroll money, as W-2 wages do.
- **On the Projection table, a working year with a gap and no per-account results shows its shortfall, withdrawal and reason in the contribution tooltip,** when no person is filtered. A run with no account rows no longer lists an HSA draw twice in the withdrawal total tooltip.
- **A Roth conversion in a year with a lump sum into a Portfolio account no longer counts that money toward the conversion or its tax.**
- **An amount spread over several accounts no longer takes a cent too many or too few.** A draw of $28,975.84 over four brokerages took $28,975.85. A $100.01 QCD over two equal IRAs took $100.02. $100 over accounts of $0, $1,000, $1,000 and $1,000 took $99.99.
- **A reinvested RMD excess spread over several Retirement brokerages no longer resets an account below $0 to $0.** With A at $30,000, B at −$1,000 and a $30,000 excess, the category gained $30,000 but the accounts $31,000. Now both gain $30,000, and B stays at −$1,000 until the year's clamp.
- **In the first plan year, each contribution's account gets what that contribution has left to save this year.** A brokerage's overflow past an IRS limit is no more than that year's contribution. A late-year cut comes off the contribution it belongs to. A spill the account settings don't place lands in the category's retirement accounts, not only in the totals.
- **A contribution over its IRS limit credits only its capped amount to its account,** each tax part keeping its own Portfolio share for the account cap and the rate ceiling, and a Portfolio contribution's overflow lands in a Portfolio brokerage (a projected one when there is none). An employer match that names no parent is Retirement money. No baseline household or demo profile has such a contribution.
- **Two joint accounts with no job are matched separately,** each by the account it pays into. Before, their employer match was pooled.
- **The bracket-filling sentence states the bracket's ceiling, the year's other taxable income and the room left,** as the engine measured them (the Projection table's account notes and the advisor report). Before, it rebuilt the ceiling from Social Security alone, so in a year with pay the ceiling came out low by the pay, and with no benefits it said no income had used the room. It now reads "Your other taxable income this year is $U: taxable Social Security, and pay in a year you still work. That leaves $X for Traditional withdrawals", or says the bracket has no room left. No figure moves.
- **The Retirement page's "How contributions & distributions are projected" table's Scaling column reads each row's own scaling,** as the engine grows it. A "Fixed dollars" row read "Scales w/ IRS limits" (or "Scales w/ salary" on a brokerage) and now reads "Fixed". A brokerage row on "Grows with limits" read "Scales w/ salary" and now reads "Scales w/ IRS limits". No figure moves.

**Accounts, lump sums, backups and Performance**

- **A Roth basis save writes only the figures you edited.** "Update all Roth basis" and Performance's basis form leave rows you didn't change as they were, and a carried-forward row stays marked not yet reviewed. A stored figure below $0 reads as $0, so a draw's tax split and its penalty agree; Tax Buckets and Performance show it as saved, in amber, with the note "Saved contribution basis -$500.00 is below zero, so it counts as $0 and the projection marks this basis estimated. Enter the real figure and save." A new save below $0 fails with "Must be zero or more".
- **A lump sum added to a Roth account lands in that Roth account and the tax-free bucket** (Changes by year or the Brokerage page). Before, it was counted pre-tax and spread over the Traditional accounts.
- **Saving a lump sum again keeps the account it was aimed at,** instead of dropping that link (Changes by year or the Brokerage page).
- **Restoring a saved version from before v0.11.1 converts saved lump sums** for a household with no portfolio snapshot (or no accounts), as importing a backup already did.
- **Restoring a saved version or importing a backup no longer fails when the backup links to a row it doesn't hold** (a spouse, an RMD excess target account, a Plan's profile). The link is cleared, as deleting that row would have done. The Versions page lists each cleared link.
- **A stored IRMAA table without the $500,000 / $750,000 top tier no longer treats its last row as the top tier** (a table edited by hand, or from a year before that tier existed). 2026 Single without its top row, grown to 2027 at 3%: MAGI $208,000 pays the third tier ($4,758.60), not the fourth ($6,545.86). Shipped tables don't change.
- **On PostgreSQL, a snapshot's rows are listed and summed in saved order** (finalized year, comparison, balance overview, brokerage summary, budget push). So they no longer depend on the database's scan order.
- **Finalizing a year stores Portfolio as the sum of its account-type categories.** Before, it also counted the Retirement rollup: a year with a $100,000 401(k)/IRA, a $20,000 HSA and a $50,000 brokerage stored $290,000, not $170,000. Rows finalized before this release aren't rewritten. Each finalize rebuilds Portfolio's lifetime from its categories, so an earlier doubled lifetime is corrected at the next finalize. A category's lifetime after a gap year carries on from its latest earlier row instead of restarting.
- **An account whose type changes in an open year leaves its old category with no flows,** so Portfolio counts its money once. An HSA account of $20,000 retyped to brokerage gave Portfolio $40,000.
- **A rollup row's and a built row's year figures are read-only on the Performance table.** An edit there vanished on reload.

### Smoke test

One line per change the release lets you see; "if any" marks what most households won't see. Run on prod after the deploy.

**After the upgrade**

- [ ] `/api/health` reports 0.11.1. Both containers' logs show migrations 0022, 0023, 0024 and no `"level":"error"`.
- [ ] Settings → People: a Spouse column (admin).
- [ ] The first Retirement page load recomputes once, then loads as before.
- [ ] Filing-status pickers list "Qualifying surviving spouse".

**Retirement page**

- [ ] Projection: the last row is the end age (95 for a plan to 95); Portfolio Survival's tooltip reads "funded from age … through age …".
- [ ] Retirement → Projection: a closed "What this plan doesn't include" list opens to 13 lines.
- [ ] The Projection's setup notes count unlinked contribution accounts and snapshot rows, if any. The Contributions banner reads as in Changed.
- [ ] Projection table, a year that can't be funded: the row's warning states the unmet need. The tooltip lines read "could cover $X". If any.
- [ ] A retirement year with Social Security above spending: "Social Security above spending, reinvested" in the brokerage tooltips and the chart. If any.
- [ ] A Roth account's note: one basis figure; a penalized draw names the dollars penalized. If any.
- [ ] A person filter: the Salary, savings rate, contribution and withdrawal cells are that person's.
- [ ] A retirement year that reads a working year's income for IRMAA warns and names Form SSA-44. If any.
- [ ] Profiles → Retirement → Taxes in Retirement: the Bracket Ceiling and conversion pickers show the saved values. Bracket filling's explanation reads "about N¢ of tax per dollar drawn". If chosen.
- [ ] Profiles → Retirement settings: the brokerage-first note shows when brokerage-first is chosen. The IRMAA help text reads "on or off".
- [ ] Changes by year and the Brokerage page's Planned Events open, save and project. A household with only known account types shows no amber notes.
- [ ] Lump-sum picker: "(Traditional)" / "(Roth)" options for an account held in both. If any.
- [ ] A plan retiring this year: year 0 splits at the job's end month, or the table's note says to set the job's end date.
- [ ] An RMD shows in each year from the owner's RMD age, working years included; a Portfolio IRA's share lands in a Portfolio brokerage.
- [ ] A gap year's row names its paycheck deductions, and its take-home matches the Paycheck page's net.
- [ ] Tax Buckets' "At Retirement" view loads (now server-computed) and matches the pre-upgrade figures.

**Other pages**

- [ ] Paycheck (a 27-payday year): "27 checks this year (salary ÷ 26 each)"; the 27th check deducts nothing for 401(k), 403(b) or HSA rows. If any.
- [ ] Contributions: the scaling select lists "Scales with salary", "Grows with limits" and "Fixed dollars".
- [ ] Brokerage page, a planned withdrawal: the year's balance falls by it, and the tooltip lists it under "Withdrawals". An annual increase is counted and named "Annual increase". If any.
- [ ] Performance: the all-accounts tab reads "All accounts"; rollup rows' year figures aren't editable; a category row no account counts shows "No accounts". If any.
- [ ] Tax Buckets and Performance: a saved Roth basis below $0 shows in amber with its note. If any.
- [ ] New snapshot form: a 401(k) row's tax-type choices are Traditional and Roth only.
- [ ] Budget page: every column's total is a number, and a budget-app push preview lists only what it pushes.

### Under the hood

**Counts (v0.11.0 → v0.11.1, at `8fe33b66e`, before this entry's own commits):** 715 commits (293 fix, 237 refactor, 60 test, 46 docs, 42 feat, 14 chore, 10 build, 1 revert, 1 perf, 1 ci, and 10 merges from main); `src/` 644 files, +26,171 / −15,207; copied code 20 blocks / 442 lines → 15 / 345; router procedures' `.transaction(` calls 53 → 50. Page budgets: re-set once for this release.

- **One balance record.** The engine keeps each account part's money as its only balance record. Categories and tax buckets are computed from the parts at each settled point, and every flow, draw and price reads the parts. The year-end reconcile, the basis sync and the run's switch for plans without parts are gone. Money with no part, and a debit from parts that hold nothing, now throw instead of taking nothing. Whose money a part holds is one rule.
- **A ledger proof runs in CI** (`tests/integration/ledger-proof.test.ts`): 18 test households and a Simulation, checking that every total is the sum of its parts. Property tests built from config and metamorphic properties run in CI, with a nightly 1,000-run job.
- **The Simulation's per-point refresh builds its keys once per run,** which brought the ledger merge's cost back near the old speed. The cfiresim benchmark's limit rose from 120 s to 180 s, and its default-preset test runs in a CI shard of its own, so other benchmark files no longer take its headroom.
- **Roth conversion five-year clocks:** each projected conversion is its own basis layer, judged on its own clock, oldest first. A stored conversion total still has one year, so a stored ladder waits for its newest conversion's clock until v0.11.2.
- **A conversion year's tax takes the brokerage basis its parts sold** on every track; no shown figure moves.
- **One birth year per person in the projection.** The engine reads each account owner's age from the household's people, and refuses an input whose ages disagree. The projection no longer sends a birth year with each account. No figure changes.
- **The engine takes its starting money once, as account parts,** and refuses two parts with one key. The account key is one identity for entry, rollup and Tax Buckets.
- **Split by stage, without moving a figure:** the retirement stage (stages, settlement, per-account rows), one solver trial, the spec-based routing path and overflow credits, the year's RMD and QCD, the Performance Retirement rollup, and the display labels (one file per area).
- **The Roth bracket overlay switch, the spouse link and each lump sum's account id are stored** (tags 0022–0024, above). The tax-data file's IRMAA tiers carry their Part B and Part D parts beside the total (data version 4). Older versions read the total.
- **A contribution scaling's growth is one config fact** (`lib/config/contribution-scaling.ts`), read by every place the engine grows a dollar row. One engine rule (`contributionGrowth`) says what each row grows with, and the Retirement page reads it from the projection.
- **The dual-income demo's brokerage history is a Brokerage row,** not a stored Portfolio row. No install's data changes.
- **Docs follow a writing standard** based on Simplified Technical English (RULES § Writing). A ratchet counts long sentences and two modal words in `docs/`, and those counts only fall. Answer-key citations were checked against their sources.
- **Tests:** the PostgreSQL router bridge takes only its own call's reply (a lost-wakeup race), the PostgreSQL known-failures list is empty, and router tests run app code on the app's database. The household matrix runs each age where a rule turns and each return status; every pure module with a runtime export is imported by a test file.
- **Tooling:** a commit may change at most 600 `src/` lines, and an engine or tax commit at most 12 code files. The engine hash is generated before each dev run, build and test run, not committed. `CALCULATIONS.md` tables print without column padding. The gate type-checks `scripts/`. `check-commit` names a pure-deletion hunk by the deleted function, and takes an owner's `Size-exception:` line for one commit.
- **Dependencies:** knip 6, vite 8 and the Playwright 1.65.2 image.
- **Node 26.13.1:** the Dockerfile, `.nvmrc` and `engines` all name it.
- **The group's 20 minor and patch bumps are in,** and minimatch 11.0.7 or later closes the quadratic compile-time alert.
- **One year-phase rule and one draw.** A year is working before the retirement year, and a retirement year splits at its earners' work months, year 0 included (`isWorkingYear`). One separation year serves Rule of 55 and the still-working RMD exception. A gap year runs the retirement year's draw (`runGapYearDraw`, 209 lines, is gone), and one list of an owner's parts that owe the year's RMD feeds every RMD site. The Simulation reads the engine's phase (`runPhases`), not its own retirement-age rule. The never-set `currentYearBonusAdjustment`, the engine's own payroll tax and its `payrollTax` input are gone.
- **A gap year's paycheck is the Paycheck page's one calculation.** The payload passes each earner's paycheck setup (`paychecks: { taxYear, byPerson }`), and the Paycheck page's data loading and a job's setup are services (`loadPaycheckData`, `jobPaycheckSetup`).
- **One function says what a plan year saves and when it goes in** (`yearSaving`, `lib/pure/retirement/year-saving.ts`, outside the engine's barrel): the plan pace line and Recommendations read it, so neither page bundles the engine.
- **Year-0 contribution share and a job's checks left are each one function** (`jobChecksLeft`; the engine and every page read it).
- **The engine's wording reads engine-side formatters** (`formatUsd`, `formatPercent`), so a display-only edit to `format.ts` no longer changes the engine hash.
- **Benchmarks:** a Trinity-style case draws exactly the years it names, and year 0's spending is now drawn, so the benchmark rates move with the cause: Trinity 50/50 at 4% 98.0% → 97.0%, at 6% 52.7% → 43.8%, 30-year 95.9% → 94.7%, 40-year 89.3% → 87.5%; the 75/25 cFIREsim-comparable 4% 95.8% → 94.5% (seed 42, 5,000 trials, v0.11.0 against v0.11.1). All assertions pass.
- **`check-commit` splits trailer scopes on commas outside braces,** so a brace glob such as `{el-h4,el-h6}` in a `Baseline-rerecord:` line is read whole.
- **The docs name what's still open** (RULES § Known Gaps; the calculation register's Gaps): Social Security's claim month is the month owed, not the arrears month SSA pays, and a birth on the 1st or 2nd is read as the cautious month; 59½ is judged by year of age in Tax Buckets; a QCD meets only the Retirement share of an RMD; a lump sum saved to a Roth part before v0.11.1 goes to the Traditional part until re-saved; a finalized year keeps the tax-type split recorded then; a Performance category row doesn't record where it came from; a household of three or more gets spousal Social Security and RMD Table II only once its spouse pair is chosen; the Roth bracket overlay switch and a job's salary divisor have no control in the app until v0.11.2; a stored ladder of Roth conversions reads one five-year clock until v0.11.2; a planned brokerage withdrawal's capital-gains tax is shown, not paid, it draws every Portfolio brokerage by balance, and one dated in retirement isn't drawn; a retired first year's tax is figured on the part year; two reads of stored data still throw on a reference to a gone row; a retired year 0 with no work months caps its continuing Portfolio rows alone, so a stopping row that shares their limit and paid before the plan isn't counted; the months before the plan count checks while the retired months count months, so such a year can put in up to a check more; a stopping row's unused part of a shared limit is reported over, not taken by the continuing row; and where the work months save other than their share of the year, the year records credited plus reported money, not one year's amount (CALCULATIONS ENG-05).

---

## [0.11.0] - 2026-11-12

> Rollup of everything since v0.10.0. For patch-level detail, see the v0.10.x entries below.

v0.10.1–v0.10.6 rebuilt Ledgr's code without moving a figure: one definition per domain fact, one home per kind of code, the engine in named stages, one structure for the screens, one word per meaning, and the stored data older versions left behind converted. v0.11.0 is the first release of the v0.11 line, **correct answers**: figures now move, each in its own change with its cause in dollars, checked against the answer key's hand-worked cases. This release corrects taxes (the senior deduction, the 65+ add-on on the Taxes page, gains sheltered by an unused standard deduction, HSA money paid outside payroll), take-home pay (a bonus is paid and taxed on its own check, and every year total is the sum of the year's checks), the IRS contribution limits (per employer, every job, part-year jobs, the Roth IRA worksheet, a married couple's IRAs), joint contribution accounts, and Coast FIRE's verdicts. It also makes backups and the database safer on both SQLite and PostgreSQL, keeps a non-admin's restore away from logins and credentials, hardens the public demo, and renames the last API paths that broke the naming rules: **v0.11.0 is the last release of the v0.11 line with breaking API changes.** A migration test on a copy of the maintainer's data taken at the release upgraded 0020 → 0021 with no refusal (and an older copy 0017 → 0021 in one start). Of the 131 read procedures compared on that data, 114 answer exactly as v0.10.6 did; the other 17 move for the reasons under Changed figures.

### Upgrading

- **This release changes the database: back up first.** Coming from v0.10.6, one migration runs on start (0021, below). Coming from v0.10.0–v0.10.5, the start also applies 0014–0017 (v0.10.2) and 0018–0020 (v0.10.6): **set `ENCRYPTION_KEY` to this install's key before upgrading**, and read v0.10.6's Upgrading notes, because those migrations can stop and name rows to fix in the version you're upgrading from. A rollback is the pre-upgrade backup plus the older image, never the image alone.
- **Tag 0021 removes Salary Profile pay saved for jobs that were deleted.** The Salary Profiles list's job count and salary total no longer count them. From now on, deleting a job removes its pay from every Salary Profile at once.
- **The migrator records each migration with its own release date,** so a migration dated after the server's clock can no longer run twice on start.
- **The first projection after upgrading recomputes, once** (the engine's cache key changed). The Simulation draws fresh samples the first time each is opened. Many projection figures also move for the reasons under Changed figures.
- **Everyone signs in again at the upgrade, and then every 4 hours.** A session now ends 4 hours after sign-in, however active (before: it renewed itself on every visit for 30 days). Authentik group changes take effect at the next sign-in.
- **Your filing status, once.** An install whose filing status was never saved sees a one-time prompt on Taxes and Paycheck (for an admin): confirm the status in use, or choose one when it came from a W-4. No figure moves until you do. New installs are asked in the first-run wizard.
- **Joint contribution accounts with no job take no percent.** A joint account with no job can't be given a percent-of-salary contribution or a percent-of-contribution match: a save that would is refused. One already saved reads $0 and is flagged as incomplete until it becomes a dollar amount or the account is tied to a job.
- **Public demo servers (`DEMO_ONLY`):** put a reverse proxy in front that supplies the client's address and set `TRUSTED_PROXY_HEADER` (OPS Install step 5). With none, every visitor counts as one and they share 5 demo profile activations a minute. A request with no demo profile chosen is refused ("Choose a demo profile to continue.") instead of reading the database's own tables.
- **API.** v0.11.0 holds every breaking API change of the v0.11 line. A script that calls `/api/trpc` or the backup routes should check each line:
  - **Renamed paths, 46 procedures** (no alias; inputs and responses unchanged):
    - `networth.*` → `netWorth.*` (all 11: `computeComparison`, `computeDetailedHistory`, `computeSummary`, `listHistory`, `listSnapshots`, `listSnapshotTotals`, `portfolioSnapshots.{create, createAccount, delete, getLatest, updateAccount}`);
    - `retirement.computeRelocationAnalysis` → `projection.computeRelocationAnalysis`;
    - `budget.listContribAccountsForLinking` → `budget.listContributionAccountsForLinking`;
    - `investments.suggestSnapshot` → `investments.listSnapshotSuggestions`;
    - `contributionProfile.compareData` → `contributionProfile.getComparisonData`;
    - `projection.analyzeStrategy` → `projection.computeStrategyAnalysis`; `projection.compareWithdrawalStrategies` → `projection.computeWithdrawalStrategyComparison`; `projection.projectTaxYears` → `projection.computeTaxProjection`; `projection.rothConversionWhatIf` → `projection.computeRothConversionWhatIf`; `projection.sweepSocialSecurityClaimingAges` → `projection.computeSocialSecurityClaimingSweep`; `projection.peekMonteCarloSummary` → `projection.getSimulationSummary`; `projection.computeCoastFireMC` → `projection.computeCoastFireSimulation`; `projection.computeMonteCarloProjection` → `projection.computeSimulation`; `projection.getMonteCarloProgress` → `projection.getSimulationProgress`;
    - `settings.jobs.{list, create, update, delete}` → `jobs.*`; `settings.people.{list, create, update, delete}` → `people.*`; `settings.earnings.{list, create, update, delete}` → `paycheck.earnings.*`; `settings.deductions.{list, create, update, delete}` → `paycheck.deductions.*`; `settings.contributionAccounts.{list, create, update, delete, setActive, setPriorYearAmount}` → `contribution.accounts.*` (22 procedures; the rest of `settings.*` stays).
  - **Refused input** (BAD_REQUEST): a year outside 1900–2100 or not whole, a date that doesn't exist or falls outside 1900–2100, or a month outside 01–12, on request fields (people, jobs, mortgages, savings, snapshots, expense comparison, extra-paycheck routing, planned transactions, Relocation, Tax Buckets, sync mappings); a dollar amount sent as a number beyond ±999,999,999,999.99; a Salary Profile entry (`salaryProfile.create`, `update`, `patchEntry`) for a job that doesn't exist; a "Changes by year" set (`retirement.projectionOverrides.save`) its kind's shape refuses (it stored any list before); a stored active Contribution or Salary Profile id that isn't a whole number ("pick the active profile again"); a percent-of-contribution match on a joint account with no job.
  - **Changed responses:** every procedure that returns a decimal column returns it in one text form on both databases (no trailing fractional zeros: `"300.00"` → `"300"`, `"0.500000"` → `"0.5"`; the number is unchanged). `performance.computeSummary` always returns `performanceLastUpdated` (null until stamped; the key was missing). `demo.activateProfile` refuses an unknown slug with zod's message (was "Unknown demo profile: <slug>") and is limited to 5 a minute per visitor. `savings.convertGoalToBudgetItem`, `recalculateAllocation` and `lockInAllocationPercent` with no budget profile answer BAD_REQUEST "No active profile" (was PRECONDITION_FAILED with their own messages).
  - **No profile named means the active one:** a paycheck or contribution summary, a projection or a Plan called with no Contribution Profile id now runs on the active profile (some read none and showed $0 contributions).
  - **Backup routes:** `GET /api/versions/export` and `POST /api/versions/import` answer 409 while a demo profile is active (they acted on the household's data). For a non-admin, an export leaves out `local_admins`, the `rbac_*` settings and connection credentials, and sets `householdOnly: true`; an import with `householdOnly: true`, or by a non-admin, keeps today's logins and access settings. An import's `restoredTables` counts the tables it took from the backup (was every versioned table). An import over 50 MB is refused (413) before the server reads it.
  - **Since v0.10.0** (details in each entry below): save and remove mutations answer `{ ok: true }` (v0.10.4), and connection tests `{ ok, … }` (v0.10.5); 23 queries renamed to `get`/`list`/`compute` (v0.10.5); contribution accounts return `employerMatchRate` (v0.10.2); a projection's per-account rows group their draw under `draw` and Roth basis under `roth` (v0.10.3); on PostgreSQL a stored JSON string returns as a string (v0.10.6).

### Changed figures

Each line is one corrected rule, with the case that shows it. Your own figures move only where your household has that case.

**Taxes**

- **The Taxes page counts each person 65+ on the return** (the 65+ add-on and, 2025–2028, the senior deduction), as do its summary and Living Costs: Single, 67, on $60,000 owes $4,054, not $5,020; married filing jointly, both 65+, on $100,000 owes $5,804, not $7,640.
- **The senior deduction phases out per person on the joint MAGI** (IRC 151(d)(5)(C)): two seniors at $200,000 MFJ get $6,000, not $9,000; at $250,000 or more, none (a 2028 projection year at $260,000: federal tax $37,338.42 → $39,076).
- **An unused standard deduction shelters long-term gains,** as Form 1040 does, and withdrawal routing counts that room as tax-free: MFJ 2026 with $120,000 of long-term gains and no ordinary income owes $0, not $3,165. Projections of retirees drawing from a brokerage pay less tax and keep more invested.
- **Gains are never taxed above what ordinary rates would charge on them** (Schedule D line 25): up to $57 less tax a year at 2026 MFJ tables ($28.50 Single); Single with $50,400 taxable income including $950 of gains owes $5,800, not $5,828.50. Conversion years included.
- **HSA money paid outside payroll comes off AGI on the Taxes page** (Schedule 1 line 13): Single on $104,000 with $4,400 to an HSA outside payroll owes $9,936, not $10,904. The Roth IRA MAGI is unchanged.
- **A year's MAGI is read to the cent:** where a projection year sits within a cent of an IRMAA tier or the ACA cliff, the result no longer depends on the order its incomes are added (a Roth conversion held exactly at an IRMAA tier edge: $56,000 → $0).

**Paychecks**

- **Year take-home takes a bonus from its own check:** $190,000 with a $30,000 March bonus was $1,860 high ($166,116.87 → $164,256.87); a part-year job's bonus was up to $3,100 high.
- **The bonus estimate charges Additional Medicare past $200,000:** a $10,000 bonus on $208,000 of pay: FICA $145 → $235, net $7,655 → $7,565.
- **Withheld so far includes a bonus already paid** (Taxes page, the dashboard's withheld year to date): $100,000 biweekly with a $10,000 March bonus, on July 2: federal $6,585.02 → $8,785.02, FICA $3,824.99 → $4,589.99.
- **Year to date sums the checks actually paid,** with Social Security at the full rate until the wage base: $300,000 biweekly on July 2 showed net $107,588.39, now $104,457.86.
- **The Projected year sums the year's actual checks:** a job started in July shows only its own checks. A $200,000 job with a $30,000 March bonus shows net $137,613.45, not $135,894.46 ($1,718.99 more, because the bonus check pays part of the Social Security), matching the dashboard's net annual.
- **The Year-end estimate sums the year's checks and charges Additional Medicare:** $300,000 monthly: Medicare $4,350 → $5,250, net $216,076.80 → $215,176.80. Other households move by a few cents at most.
- **A job that ends this year stops at its last day:** a $104,000 biweekly job ending June 5 shows $48,000 over 12 checks, not $104,000 over 26. A bonus dated after the job's last day is left out of the Bonus panel and the Household Income card ($60,000 job with a $6,000 bonus after it ends: $66,000 → $60,000).
- **A bonus dated before the year's first payday is paid on check 1,** not the last: $156,000 biweekly from January 9 with a $40,000 bonus dated January 5 counts it from January (year to date $0 → $40,000); a job started June 1 no longer counts that bonus as its own (year income $130,000 → $90,000).
- **A semimonthly bonus dated the 15th is paid on the 15th's check** (check 11 → 12 for June 15). The year's totals don't change.

**Contribution limits and contributions**

- **Limits use the age at Dec 31 of the tax year:** from Jan 1 to Apr 15, someone who turned 50 last year gets last year's $1,000 IRA catch-up (2025 room $7,000 → $8,000), and someone turning 50 this year gets the catch-up all year (2026 IRA $7,500 → $8,600). West of UTC, an age read from a date of birth no longer turns a day early (born 1960-01-01, on 2026-12-31: 67 → 66).
- **401(k) and 403(b) money is held to the annual-additions limit at each employer:** deferrals plus employer money stay within min($72,000, that job's pay), catch-up outside it. On $200,000 of pay with $60,000 of employer money, a $24,500 deferral is now $12,000 ($20,000 at 50+), and $10,000 of pay no longer keeps a $24,500 401(k). A save over it is refused.
- **Every job a person holds counts in the IRS-limit caps:** with a $5,000 and a $100,000 job and a $10,000 pre-tax 401(k), the IRA is no longer cut to $0 and its save refused; the full $7,500 fits. A What-If salary applies to the person's current job only.
- **A job started or ending this year is capped on the checks it pays this year:** $120,000 monthly from July 1 with $500 a check to an HSA keeps $500 a check (was cut to $366.67; net $45,077.28 → $44,514.48). A save that leaves this year's contributions over a limit, counting an earlier job's this year, is refused. In the Projection's first year, such a job puts in what its checks still pay this year, not a share of a year by months.
- **Roth IRA "Allowed directly" takes off this year's traditional IRA money** (Pub 590-A Worksheet 2-2 lines 9–11): a 50-year-old Single filer under the range with $5,000 in a traditional IRA is allowed $3,600, not $8,600; MFJ at MAGI $247,000 with $5,000 traditional, $2,500, not $3,750.
- **On a joint return the higher earner's IRA is held to their own pay** (IRC 219(c)): pay $5,000 / $3,000 with IRAs $7,500 / $500: the higher earner's IRA is capped at $5,000 (was $7,500); pay $5,000 / $1,000 with IRAs $7,500 / $1,000: $5,000 and $1,000 (was $5,294.12 and $705.88).
- **A joint account's yearly amount is figured one way on every page.** A joint per-check amount counts in the Projection when every job pays on one schedule ($100 a check, biweekly: $0 → $2,600 a year); with mixed schedules it reads $0 and is flagged. On the Budget page a joint percent contribution reads $0, not its value ÷ 12 (6% showed $0.50 a month).
- **A joint account's dollar match counts on the Contributions page:** $1,500 a year, was $0.
- **A joint account tied to a job counts once,** in that job's rows: the Contributions page's joint totals and the Budget page's estimate no longer count it a second time.
- **A joint account with no job and a percent-of-contribution match reads $0** and is flagged ($100 a month with a 50% match: $1,200 a year → $0 on Contributions and Budget; $1,800 → $0 in the Projection).
- **A budget-linked contribution follows the person's job:** a percent contribution on an account with no job of its own reads its owner's job pay (6% for a person paid $120,000: $0 → $600 a month), and a per-check amount for a person with no job reads $0 and is flagged ($108.33 → $0 a month), as on the Contributions page.
- **No Contribution Profile picked means the active one:** a page or Plan with none picked shows the active profile's contributions where it showed $0 (an invented test household's no-profile paycheck summary: net regular pay $221,516.28 → $194,137.05).
- **The Contributions page's year-to-date split applies a What-If salary to the current job only;** an ended job's rows no longer take the What-If pay.
- **The employer-match default switch reads one household figure on every page:** everyone's salary and bonus this year against the high-income line.
- **The IRS-limit cap pass reads a match value as every other figure does** (edge): text like "100abc" counts as 100, not as no match, so an HSA's room after the employer's money agrees between the cap and the figures.

**Retirement and Coast FIRE**

- **Retirement starts from the Retirement budget even when it equals the working one,** with one year of inflation per year from today's dollars: for a household whose Retirement budget equals its Budget, the first retirement year's need rises by one year of inflation (an invented household: $94,458.70 → $97,292.46), withdrawals and tax rise, balances fall, and a Simulation success rate can fall (that household: 80% → 70%). The same change moves a few figures the other way: a balance-sized withdrawal strategy delays its raises after the higher first year, so the Coast FIRE check's Simulation success and spending-stability rates can rise slightly; the bracket optimizer's and the Roth conversion tool's candidates show lower lifetime tax and a higher Traditional end balance (the extra need is drawn from Roth under the bracket cap, and RMDs shrink); and a raising strategy also moves in the first year when the post-retirement inflation rate differs from general inflation.
- **Coast FIRE judges the first retirement year against the stated need,** in the fixed-return and the Simulation verdicts: a plan whose first year doesn't cover the Retirement budget is no longer "Already ✓", and one that does is no longer called unreachable. A retiree whose plan fails sees "Not reachable" with "Already retired: the plan doesn't pass." (was "Already ✓"; the dashboard tile said "Already Coast").
- **Coast FIRE's today's dollars come from the engine's own price level:** the need at retirement no longer counts one extra year of inflation (an invented household: $61,800 → $60,000), and the end balance is deflated to the last year run (about 3% higher, e.g. $3,353,772 → $3,454,386).
- **The Retirement table's Today's $ Simulation median matches the headline;** it was deflated twice ($367,501 → $663,748 on the test run).

**Budget and savings**

- **A save or sync late on a month's last day keeps that month's extra-paycheck savings** (local time; e.g. after 18:00 in Chicago): a run at 23:30 on Jan 31 kept the test household's January goal funding ($1,828.08 and $824.05), which it used to delete for good.
- **A budget column, e-fund column or snapshot id stored as text ("1") reads as that number** everywhere it was read as column 0 ($30,000 → $37,200 a year on a two-column budget of $2,500 and $3,100 a month), the Budget page's selected column included.
- **Emergency fund on SQLite: a partly repaid self-loan counts as outstanding** ($1,000 loan, $500 repaid: $500, was $0).

**Since v0.10.0** (v0.10.x moved one figure): live contribution estimates apply IRS limits tied to pay for a person whose job ended after their last posted contribution (v0.10.5).

### Changed

- **Filing status is asked for.** The first-run wizard asks how the household files its tax return, and new jobs' W-4 box starts from the answer. An existing install whose status was never saved sees a one-time "Confirm your filing status" (or "Choose your filing status", when the status came from a W-4) prompt on Taxes and Paycheck.
- **Two current jobs:** a person with two current jobs gets the same job everywhere (the one started first): Paycheck, Contributions and the year-end figures no longer follow whichever row the database returned first. The Taxes page says which job's pay and tax are counted, and the Roth IRA section warns that only that job's pay is in its MAGI. Two jobs at once aren't modelled yet.
- **Contribution saves say why they're refused:** "over the IRS limit — set it to at most …" (an employer's annual-additions limit, a part-year job's checks, an earlier job's money this year), "more than taxable pay allows" (a married couple's IRAs), and "A joint account with no job has no pay to match a percent of: use a dollar match, or tie it to a job."
- **Employer match display:** a stored match type Ledgr doesn't know reads as no match, is logged once per account, and the Paycheck card says "Match type not recognised"; a percent match whose rate can't be read shows its value, not "0%"; an ESPP with a dollar match shows "Employer: $1,500.00/yr", not "1,500% discount".
- **Account labels are built from their parts** (owner, label, type, institution) wherever the owner is known, so renaming a person or an account shows everywhere those views read.
- **The relocation tool's "Savings Rate Impact" card reads "Left Over After Spending"**: salary minus spending, as a share of salary (contributions aren't counted).
- **The Expenses page's "Savings Rate" card reads "Left Over After Spending"**: net income minus actual spending, as a share of net income (contributions aren't counted; the Dashboard's Savings Rate is unchanged).
- **The Taxes breakdown shows "HSA paid outside payroll"** above AGI when there is such money, and the AGI help texts say so.
- **Restore and import notes for a non-admin** say that sign-ins, access settings and each integration's credentials stay as they are, and so do account links that still name the same accounts.
- **Exit Demo leaves the demo** on a household install (it stayed in it). On a demo-only server, a demo profile built today is kept for every visitor instead of rebuilt by each one; it rebuilds on a new day, after an upgrade, or if it's incomplete. On a household install, activating a demo profile still resets it.
- **On PostgreSQL, a year's accounts at one institution list by label, then owner,** as on SQLite; contribution accounts and budget items list in one stable order on both.
- **Since v0.10.0:** every dialog, row, header, tab and chart works from the keyboard and names itself to screen readers, and a failed load says why with Retry (v0.10.4); the screens use one word per meaning ("Projection", "Retirement budget", "Baseline", "Goals", "Simulation") (v0.10.5); only an admin sets up or manages an integration (v0.10.3, v0.10.5); a restore or import checks a backup's saved choices before writing (v0.10.4); `docs/SCHEMA.md` lists every table's real columns (v0.10.6).

### Fixed

- **Current Balances names each account that sends no holdings once,** under the daily list ("Not in daily changes (no holdings): …"), by its account's name, with its balance changes on hover. It was repeated on most daily lines again whenever its balance didn't change on one of them, and an account held in parts was named once per part.
- **An inline edit ends exactly once:** Escape then leaving the field no longer saves the cancelled value, and Enter then leaving it no longer saves twice (inline numbers, the Upcoming transactions table, every inline edit).
- **The restore dialog reports a failed pre-restore backup** ("The backup failed, so nothing was restored: …"; it silently did nothing), makes one backup per opening instead of one per retry, no longer shows the last failure when reopened, and the backup's description reads `Auto-created before restoring "<name>"`.
- **Backups across databases:** a SQLite backup restores on PostgreSQL (and the reverse) with its timestamps; a PostgreSQL import checks every foreign key before it commits; an export and a saved version read every table from one snapshot, so a backup taken during a sync is whole; the PostgreSQL pre-upgrade backup keeps each date's day on a server east of UTC; a restore writes a JSON null and a JSON string as themselves on both databases.
- **Jobs and Salary Profiles:** deleting a job removes its pay from every Salary Profile in the same transaction (an orphan entry broke the extra-paycheck base-pay refresh), a write for a job that doesn't exist is refused, and a Salary Profile write and a job delete can't race or deadlock on PostgreSQL.
- **Concurrent writes:** on SQLite a query from outside an open transaction waits for it to end (it could see and lose that transaction's uncommitted rows); on PostgreSQL Salary Profile, performance and budget read-merge-writes lock their row before they read, so a concurrent writer's change isn't lost; an app-setting merge inside a SQLite transaction can't hang.
- **Migrations:** a replayed SQLite rebuild skipped over a hand-added column is refused before it's recorded (it recorded a change it never made); an install whose migration table was dropped replays on the first start, not the second.
- **A profile id stored as text ("2") still names its profile** in the UI (the active-profile repair re-pointed it); the auto-version retention count reads a stored text count as that count, never under 1.
- **A "Changes by year" cap that isn't a number is left uncapped,** instead of failing the projection.
- **Each rate-limit tier counts apart:** signed-in dashboard requests no longer use up the public tier, so first-run and other public queries stop answering 429, `DEMO_ONLY` visitors no longer share one Simulation bucket, and a session carries its user's id, so limits key each person, not everyone behind one address.
- **An image built with `DEMO_ONLY=true` no longer ships 20 dashboard pages as a static "Database Unavailable" page.**
- **Error messages:** a budget-app error retold by Ledgr keeps what the service said; Savings' push with the budget app's connection missing says "Budget API client not available".
- **Since v0.10.0:** "Changes by year" that set only some categories are applied (v0.10.6); PostgreSQL reads a stored string once (v0.10.6); re-adding a SimpleFIN institution keeps each account's links and history (v0.10.2); Current Balances names a missing report and an institution that stopped updating (v0.10.2, v0.10.4); privacy mode masks the eligibility note (v0.10.3); an unknown saved withdrawal strategy no longer breaks Retirement settings (v0.10.4).

### Security

- **A non-admin's backup leaves logins, access settings and credentials alone.** Their export leaves those out; their import or restore keeps today's sign-ins, `rbac_*` settings and each integration's credentials, and keeps today's account mappings, skipped categories and linked profile and column where the target still exists with the same name (otherwise it takes the backup's). A backup made before connections were versioned keeps today's skipped categories and SimpleFIN last sync; a restored version that holds no connections still clears them. The Versions preview no longer shows a non-admin the access settings.
- **A finished onboarding stays finished through any backup,** so a restore or a command-line import can't reopen "Create the first admin".
- **Sessions end 4 hours after sign-in;** a page request with no session goes to `/login` at the proxy.
- **Backups and the demo:** import and export answer 409 while a demo profile is active (an import in demo mode overwrote the household's data); an import over 50 MB is refused before the server holds it.
- **The public demo:** a request with no demo profile chosen is refused (and no longer written to the error log); activating a profile is limited to 5 a minute per visitor; a profile's schema is rebuilt in one transaction under its own lock, so no visitor sees a half-built demo and two activations at once seed it once (the 10-schema cap is gone).
- **Applying a Plan writes a change-log entry** naming who applied it.
- **Outbound requests:** the tax-data download goes through the outbound URL check, its redirects only to GitHub's release-download hosts; ids stored for YNAB and Actual go into a request path as one segment, so a malformed id can't point a request at another endpoint.
- **The holdings checks load only for a viewer who may see the portfolio.**
- **Since v0.10.0:** one checked fetch for every outside service, `http` refused for SimpleFIN and Tiingo, redirects limited (v0.10.2); every stored credential encrypted (v0.10.6); an unknown demo cookie names no schema (v0.10.5).

### Smoke test

One line per change the release lets you see; "if any" marks what most households won't see. Run on prod after the deploy.

**After the upgrade**

- [ ] You're asked to sign in again (every session ends at the upgrade); a session then lasts 4 hours from sign-in.
- [ ] Settings → Salary Profiles: each profile's job count and total count only existing jobs (tag 0021).
- [ ] The first Retirement page load recomputes once, then loads as before.
- [ ] Taxes and Paycheck (admin): if the filing status was never saved, an amber "Confirm your filing status" (or "Choose your filing status") prompt shows; Confirm or a choice makes it go away and moves no figure.

**Taxes page**

- [ ] Someone 65+ on the return: federal tax, the summary and Living Costs' annual taxes include the 65+ add-on and (2025–2028) the senior deduction (lower tax). If any.
- [ ] HSA money paid outside payroll: a "HSA paid outside payroll" row above "AGI (wages)"; AGI, taxable income, federal tax and effective rate lower by it; "AGI from wages (est.)" on Taxes and the dashboard lower too. If any.
- [ ] Withheld so far (and the dashboard's Taxes withheld YTD) includes a bonus already paid this year. If a bonus was paid.
- [ ] A person with two current jobs: the breakdown names the job counted; the Roth IRA section warns its MAGI may be low. If any.
- [ ] Roth IRA "Allowed directly" / "Allowed today" (and the Roth recommendations) fall by this year's traditional IRA money. If any.

**Paycheck page and dashboard**

- [ ] Projected year: sums the year's actual checks; with a bonus that pays part of the Social Security wage base, net is a little higher and now matches the dashboard's net annual.
- [ ] Year-end estimate: sums the year's checks; pay past $200,000 shows Additional Medicare (net lower).
- [ ] Year to date (Paycheck and dashboard): sums the checks paid so far.
- [ ] Bonus panel: past $200,000 of pay the bonus FICA includes Additional Medicare; year take-home takes the bonus from its own check.
- [ ] A job ending this year: Projected stops at its last day; a bonus dated after it is left out (Bonus panel, dashboard Household Income card). If any.
- [ ] A bonus dated before the year's first payday is on check 1; a semimonthly bonus dated the 15th is on the 15th's check. If any.
- [ ] A contribution card whose stored match type is unknown reads "Match type not recognised"; an ESPP with a dollar match shows "Employer: $…/yr". If any.

**Contributions page**

- [ ] IRA, HSA and 401(k) limits include the catch-up for the whole year a person reaches its age; Jan 1–Apr 15, last year's IRA/HSA room includes last year's catch-up. If anyone is 50 or 55 this year or last.
- [ ] 401(k)/403(b) employee room: held to min($72,000, the job's pay) less employer money at each employer. If employer money is large or pay is low.
- [ ] Two current jobs: both jobs' pay counts for the IRA limit. If any.
- [ ] A job started or ending this year: its contributions are capped on this year's checks (no false "over the limit"); a save over a limit, counting an earlier job this year, is refused with "over the IRS limit — set it to at most …". If any.
- [ ] Married filing jointly: a higher-earning spouse's IRA is capped at their own pay ("more than taxable pay allows" on save). If one spouse earns little.
- [ ] Joint accounts: a dollar match counts; one tied to a job counts once (in the job's rows); a joint per-check amount with mixed pay schedules reads $0, flagged. If any.
- [ ] Year-to-date split with a What-If salary: only the current job takes it. If a What-If is set.
- [ ] Settings → contribution accounts: a joint account with no job refuses a percent-of-contribution match with the joint-account message.

**Budget page**

- [ ] Contribution lines: a joint percent row reads $0; a budget-linked percent on an account with no job reads its owner's job pay; a per-check line for a person with no job reads $0 and is flagged; the "PC" estimate no longer counts a job-tied joint account twice. If any.
- [ ] A budget column stored as text: the page and the server's totals use the same column (annual expenses, e-fund essentials). If the setting was ever stored as text.
- [ ] No Contribution Profile picked on a page or Plan: the active profile's contributions show, not $0.

**Retirement page**

- [ ] Projection: if the Retirement budget equals the Budget, the first retirement year's spending is one year of inflation higher; withdrawals and tax up, balances down; the Simulation success rate may fall a step. Compare with the "before" note.
- [ ] Projection years with long-term gains: tax lower where the standard deduction is unused (brokerage-funded retirees) and, at most $57 a year, where line 25 binds; balances a little higher.
- [ ] Retirement table, Today's $: the Simulation median column matches the headline (it was lower).
- [ ] Coast FIRE (card, dashboard tile, the Contributions note): the verdict judges the first retirement year against the Retirement budget, in both the average-returns and Simulation verdicts; a retiree whose plan fails reads "Not reachable" with "Already retired: the plan doesn't pass."; today's-dollar need about 3% lower and end balance about 3% higher than before.
- [ ] Projection's first year: a job starting or ending this year puts in its remaining checks, not a months share. If any.
- [ ] Tax optimization, Roth conversion near an IRMAA tier: the room above the edge is read to the cent. Edge only.

**Savings and net worth**

- [ ] Savings: a goal funded by an extra paycheck keeps this month's planned row after a save on a month's last evening.
- [ ] Emergency fund (SQLite installs): a partly repaid self-loan counts as outstanding. If any.
- [ ] Account labels show each owner's current name wherever the view resolves owners (a renamed person or account).

**Versions, demo and access**

- [ ] Versions → Restore as a non-admin `version` holder: the confirmation says sign-ins, access settings and credentials stay; the preview shows no `rbac_*` rows. A failed pre-restore backup says "The backup failed, so nothing was restored: …".
- [ ] Demo: Exit Demo leaves the demo on a household install; Import and Export with a demo active say "A demo profile is active. Leave the demo …".
- [ ] Inline edits (Performance figures, Savings' Upcoming transactions): Escape then click away saves nothing; Enter then click away saves once.
- [ ] Relocation tool: the third card reads "Left Over After Spending".
- [ ] Expenses: the fourth summary card reads "Left Over After Spending" with "$X left over"; the Dashboard's Financial Checkup still says "Savings Rate".
- [ ] Integrations: each budget app, SimpleFIN, Tiingo and SEC still connects and syncs.

**Operators**

- [ ] `DEMO_ONLY` server (the demo canary): visitors behind the proxy each get their own limits (`TRUSTED_PROXY_HEADER`); a sixth demo activation in a minute is refused; a page with no demo profile chosen goes to the picker.
- [ ] Any script calling `/api/trpc`: uses the new paths (CHANGELOG § Upgrading → API).
- [ ] Current Balances: each account that sends no holdings is named once, under the daily list ("Not in daily changes (no holdings): …"); no daily line names one; hover shows its balance changes.

### Under the hood

**Counts (v0.10.6 → v0.11.0):** 241 commits; `src/` 430 files, +7,683 / −4,967; copied code 25 blocks / 529 lines → 20 / 442. Since v0.10.0: 1,267 commits in v0.10.1–v0.10.6.

- **Figure changes are checked by CI:** a commit that re-records a pinned figure names its item, each figure it moves with its cause (`Figure-change:`) and the baseline's count of moved figures; an expected-failure flip names its case; a figure commit updates its `docs/CALCULATIONS.md` row; a breaking change carries an `API:` line; a tRPC path rename is proven by re-running its codemod.
- **Answer-key cases flipped** from "expected to fail" to plain passes with each fix that names them (tax, paycheck, limits, Coast FIRE); six hand-worked golden projections replace the engine snapshot's date check.
- **Tests run at one fixed instant** (a nightly run crosses the year in Chicago); every mutation runs on a real database; all 17 frozen release backups restore on PostgreSQL with matching figures.
- **One reader each:** stored integer settings (`storedInteger`), browser storage (checked, not cast), a budget item's column amount, the active profile ids, a contribution row's pay schedule and yearly amount, a person's checks this year, a year's take-home (`yearTotals`, the year schedule), the inflation path and price level, and `returnDeductions()` for the engine year and the Taxes page.
- **Decimal columns read in one text form on both databases.**
- **The soak gate is gone:** a release is green CI on main's merge commit.
- `check:migrations` refuses a journal whose dates don't rise and runs drizzle-kit's check on both dialects.
- **Page budgets re-set once for the release:** every page's budget is its measured size on the release build + 2 KB (26 rise by 1–2 KB, 1 falls, 11 unchanged; Retirement 513 KB, Paycheck 305 KB).
- **The docs name what's still open:** RULES § Known Gaps and the CALCULATIONS Gaps column name the v0.11.x release that carries each open item; FALLBACKS registers this release's fallbacks (no Contribution Profile named runs on the active one, incomplete contribution rows, HSA months unknown counted as the whole year, v0.1.0's zone-less timestamps read as UTC).
- **Since v0.10.0:** one definition per domain fact (v0.10.1); `lib/pure`, `server/data` and `server/services` homes and router splits (v0.10.2); the engine, the Simulation and long services in named stages (v0.10.3); one structure and shared pieces for the screens (v0.10.4); sweeps of names, comments, clocks and fallbacks, with ratchets that only fall (v0.10.5); stored data converted and readers simplified (v0.10.6).

---

# v0.10

## [0.10.6] - 2026-11-10

v0.10.6 finishes the structure work and converts the stored data older versions left behind. Code sits in the layer it belongs to: long router procedures moved whole into services, sync and projection plumbing out of the wrong layers, calculations out of config, and the UI's catch-all folders split by concept, all proven moved token for token. Three data migrations convert the old stored shapes every install may still hold (money, credentials and syncs, stored JSON), so the readers that tolerated them are gone; where a stored value has no exact equivalent, the upgrade stops before changing anything and says which rows to fix. PostgreSQL now reads stored text as text, as SQLite always did. `docs/SCHEMA.md` shows every table's real columns and stored JSON shapes, and every API procedure that does more than its name says is described. A migration test on a copy of the maintainer's data upgraded 0017 → 0020 in one start with no refusal. Every one of the 131 read procedures compared on that data answers exactly as v0.10.5 did.

### Upgrading

- **This release changes the database: back up first.** Three migrations run on start: 0018 (money), 0019 (credentials, syncs and links), 0020 (stored JSON). **Set `ENCRYPTION_KEY` to this install's key before upgrading**: the credentials migration needs it if any credential is stored unencrypted. A rollback is the pre-upgrade backup plus the older image, never the image alone.
- **The upgrade may stop and name rows to fix.** Each migration converts what it can convert exactly and otherwise stops before writing anything, naming row ids and field names (never values). The fix is always done in the version you are upgrading from:
  - **Extra-paycheck routing (M6):** routing still paying from a rule's saved net pay (saved before v0.6.2, in Savings mode, never reopened) stops the upgrade, naming the Salary Profile and job ids: start the previous version, make that profile active, and for each listed job clear its end date if it has one, open its extra-paycheck routing on the Savings page (which saves its base pay), then put the end date back; then upgrade again. Routings on deleted or speculative jobs are dropped (nothing read them).
  - **Salary Profiles (M14):** a Salary Profile stored with no entries as `null` is stored as `{}`, two retired bonus switches are removed from its entries, and one whose entries were stored as text is read as those entries: its salaries count where they read as $0 before, and an extra-paycheck routing inside it follows the same rule as above. If any entry holds a value Ledgr can't read, the upgrade stops and names the Salary Profile ids and fields: start the previous version, remove that job's pay in the listed profile and add it again, then upgrade.
  - **Joint contribution accounts (M4):** a joint contribution account no longer names a person. If a joint account has no job and a Contribution Profile sets it to a percent of salary, the upgrade stops with a message listing its ids and changes nothing: start the previous version, give each listed account a job or another contribution method, and upgrade again.
  - **Contribution Profiles (M15):** settings nothing reads, and copies of an account's own settings, are dropped. If a profile holds a setting that differs from its account, or a value outside the allowed choices, the upgrade stops and names the profile and fields: set those fields again in the previous version, then upgrade.
- **Credentials (M1):** every stored integration credential is encrypted at start-up; without `ENCRYPTION_KEY` the upgrade stops and changes nothing.
- **Budget-app account links (M3):** links that named a Ledgr account only by an old id form now carry its id, and a performance account linked that way is now also pushed to the budget app, which gains its transactions. A link naming an asset no asset matches, or holding a malformed id, is listed in the upgrade log by connection and position, and the sync skips it: re-map those rows on the Integrations page. Saving a link list that still holds such a row asks you to re-map it first.
- **Contribution account links (M2):** a contribution account with no linked performance account is no longer re-linked automatically at each start, and the Contribution Profile editor shows it under its own name; link it in Settings. Backups from older versions are linked once when restored.
- **Cached budget months (M13):** cached budget months are saved into savings history once and cleared, including any cached by a budget app that isn't the active one (switching to it later records history from its next sync). Until the first sync after upgrading, the budget page shows no budget-app actuals and "Sync from the budget app" asks you to sync first.
- **Performance categories (M8):** each account-year's stored category now matches its account; nothing you see changes.
- **Tax limits (M9):** the Roth IRA MAGI limit rows older versions saved, which nothing used, are deleted; limits you added yourself stay. Settings now refuses a limit key Ledgr doesn't know, and "Copy year" copies only the limits Ledgr uses.
- **After-tax deductions (M11):** a paycheck deduction saved before v0.9.0 as after-tax and FICA-exempt is no longer marked FICA-exempt: the paycheck math never applied it. Its box in the deduction editor shows unchecked, and a paystub check now counts it among the wages subject to Social Security and Medicare. No paycheck figure changes.
- **Operators:** `/api/health/detailed` no longer lists a `startup_tasks` job (the start-up route is gone).
- **Budget items saved short (M12):** budget items saved with fewer amounts than their profile's columns (by older versions or a restored backup) now hold $0 for each missing column, so every budget figure stays as it was. For such an item the budget sync's push and pull previews now show that column's own amount instead of the last stored one, and pulling a goal target writes it into the linked column itself.
- **Per-person retirement rows (M5):** a person with retirement settings in a Retirement Profile but no per-person row (from a restored older backup) gets one copied from their settings; nothing they see changes.
- **"Changes by year" caps:** if you set caps in "Changes by year" before this version, re-check them: the editor used to save every cap you left blank as $0. Caps already stored are kept as they are.
- **The first projection after upgrading recomputes, once** (the engine's cache key changed).
- **API:** on PostgreSQL, `settings.appSettings.list` and `upsert` (and any response carrying a stored JSON value) return a stored string as a string: `upsert({ value: "42" })` answers `"42"`, not `42`, as on SQLite. A value an earlier version wrote back as a number still reads as a number. `budget` active summary's `selectedColumn` must be a whole number of 0 or more.

### Changed

- **The Paycheck page's auto-max suggestion says "/paycheck"** for a per-paycheck amount, as the rest of the app does.
- **`docs/SCHEMA.md` lists every table's real columns,** each JSON column's shape and status, and the schema version; **`docs/API_ROUTERS.md` describes 362 of 396 procedures** (the rest are single-row writes their names describe).
- **Tax data:** the check and publish scripts refuse a file every install would refuse; a fetched or stored tax-data file is checked before use.
- **Settings → Contribution & Tax Limits:** a limit is saved only under a name Ledgr uses; "Copy year" copies only those, and a household's own rows stay in their year under "Not used by Ledgr".
- **Integrations:** a budget-app link list that still holds a row the upgrade couldn't map asks you to re-map it before saving; a performance account linked by an old id now also pushes to the budget app.

### Fixed

- **Saved "Changes by year" that set only some categories are applied.** A saved year with one tax split or one withdrawal tax preference (or only some accounts' splits or caps) was silently ignored by the projection; it now applies, and relocation reads the same saved years the same way. The editor now saves only the caps you enter.
- **PostgreSQL reads a stored string once,** as SQLite does: turning auto-sync off now sticks, a single selected account on Performance stays selected, and a PostgreSQL version restore puts string settings back as they were (it could fail on one). Deleting a Contribution or Salary Profile that is active is refused even when its id was stored as text (both databases).

### Smoke test

One line per change the release lets you see; everything else should look as before. Run on prod after the deploy.

- [ ] Retirement → "Changes by year": save a row with only one tax split (e.g. 401k Roth 50%) or one withdrawal tax preference; reload; the projection reflects it. Edit such a row without saving: the projection updates instead of failing. Save a row capping one account (e.g. IRA $3,000): the other accounts keep contributing (or withdrawing).
- [ ] Paycheck → a fixed-per-paycheck 401k contribution, auto-max off: "→ $X/paycheck"; the amber box reads "Current: $X/paycheck ($Y/yr)" / "Auto-max: $X/paycheck ($Y/yr)"; auto-max on: "Set to $X/paycheck ($Y/yr toward $Z limit)".
- [ ] (PostgreSQL installs) Integrations → turn auto-sync off, reload: it stays off. Performance → pick one account, reload: it stays selected.
- [ ] Budget → sync previews on an item: amounts unchanged.
- [ ] After upgrading: each budget app, SimpleFIN, Tiingo and SEC connection still connects and syncs (credentials re-encrypted only if any were plain). Run a budget sync: actuals return and savings history keeps every past month.
- [ ] Settings → Contribution & Tax Limits → Copy from a year holding a "Not used by Ledgr" row: every Ledgr limit copies; the household's own row stays only in the source year.
- [ ] Paycheck: figures unchanged; a pre-v0.9.0 after-tax FICA-exempt deduction (if any) shows its box unchecked and the paystub-check SS/Medicare note counts it.
- [ ] `/api/health/detailed` (admin): no `startup_tasks` job listed.

### Under the hood

**Counts (v0.10.5 → v0.10.6, at the release tip):** 155 commits over v0.10.5; `src/` 550 files, +10,508 / −7,709. Unregistered fallbacks 394 → 364; type assertions 820 → 792; impossible-state guards (typed lint) 181 → 179; copied code 27 blocks / 578 lines → 25 / 529; known layer breaks 43 → 29; PostgreSQL router known failures 88 → 7; undocumented procedures 135 → 34 (new count); abbreviations 339 → 1,387 (the W8 set's 1,064 newly counted, the rest fell by 16); owner-question ids in comments 12 → 8 (new count). Routers: procedures over 100 lines 27 → 11.

- Structure: 13 long router procedures moved whole into services; the projection pipeline, SimpleFIN/tax-data/SEC sync and the pure builders in their layers; `lib/db` sorted into `shapes/`, `migrate/`, `backup/`; NIIT, Social Security multipliers, balance accessors and `resolveTaxParams` out of config; one name per folder (`net-worth`, `debts`, `tax-buckets`); homes for the Profiles and contribution UI; the projection components split into `simulation/`, `overrides/`, `table/`. Known layer breaks 43 → 29.
- Readers: one stored-shape reader; credentials, budget cache, tax-data files and "Changes by year" read through their shapes, not casts.
- Checks: `Comments-only:` commits proven by code tokens; renames may change comments by exactly their names; owner-question ids and a second abbreviation set counted; undocumented procedures counted; the PostgreSQL router suite compares decimals by value (known list 88 → 11 → 7); the engine invariants run on a fixed seed.
- Page budgets re-set once on the combined build (owner W9): budgets are each page's measured size + 2 KB. 3 rise by 1 KB (Contributions 291, not-found 188, demo 189), 13 fall (Tax Buckets 252 → 232, Dashboard 336 → 331, Brokerage 246 → 243, and ten by 1 KB), 22 unchanged.

## [0.10.5] - 2026-11-09

v0.10.5 tightens what the code says and how it is checked, without changing what Ledgr shows, with one owner-approved correction. Every request now reads the date once and passes it down; every place that asked "is this an HSA or an IRA?" now asks what the account type does; the per-person contribution and paycheck stages moved into pure code; and the words on screen settle on one word per meaning ("Projection", "Retirement budget", "Baseline", "Goals"). Only an admin can now set up an integration, matching the admin-only Integrations page. New checks hold the line: copied code, abbreviations, clock reads, fallbacks, query names and page budgets in bytes each have a count that only falls. A real-data comparison against v0.10.4 found 131 of 131 procedures identical on the release tip, 19 of them compared across a rename.

### Upgrading

- **Pull the new image and restart.** No database changes.
- **The first projection after upgrading recomputes, once.** The engine's cache key changed (the clock, the account-type fields, the formatter modules and the wording all touch files it reads): cached projections are recomputed and the Simulation draws fresh samples the first time each is opened. No figure changes except the one fixed below.
- **API:** the connection tests (`sync.testConnection` for YNAB and Actual, `sync.fetchYnabBudgets`, `simplefin.testConnection`, `tiingo.testConnection`, `sec.testConnection`) now answer `{ ok: true, … }` or `{ ok: false, error }` instead of `{ success, … }`, the same shape as every other result. A client that read `success` reads `ok`. **API: 23 queries renamed** so the name says what they answer (`get` reads one stored item or current state, `compute` derives, `list` returns rows); inputs and responses are unchanged. A script that calls `/api/trpc` by an old name must use the new one: `settings.firstRunState` → `settings.getFirstRunState`; `settings.isOnboardingComplete` → `settings.getOnboardingStatus`; `settings.testOidcConnection` → `settings.getOidcStatus`; `settings.taxData.sectionSources` → `settings.taxData.listSectionSources`; `settings.taxData.status` → `settings.taxData.getStatus`; `settings.taxDataSync.preview` → `settings.taxDataSync.computePreview`; `settings.taxDataSync.status` → `settings.taxDataSync.getStatus`; `budget.mortgageItemChoices` → `budget.listMortgageItemChoices`; `contribution.highIncomeLine` → `contribution.computeHighIncomeLine`; `debts.summary` → `debts.computeSummary`; `milestones.firstReached` → `milestones.getFirstReached`; `utilities.previewBudgetApiFeed` → `utilities.computeBudgetApiFeedPreview`; `version.importDataLoss` → `version.listImportDataLoss`; `version.restoreDataLoss` → `version.listRestoreDataLoss`; `investments.getHealth` → `investments.computeHealth`; `investments.getComparison` → `investments.computeComparison`; `investments.getYearReturnRanges` → `investments.computeYearReturnRanges`; `investments.getAccountInsights` → `investments.computeAccountInsights`; `investments.getSavingsThisYear` → `investments.computeSavingsThisYear`; `investments.getSnapshotFlows` → `investments.computeSnapshotFlows`; `investments.getBuyingMonths` → `investments.computeBuyingMonths`; `investments.suggestBasis` → `investments.listBasisSuggestions`; `investments.suggestPerformance` → `investments.listPerformanceSuggestions`.
- **Permissions:** only an admin can set up an integration (see Changed). A user with the Sync permission keeps every sync they had.
- **New optional setting:** `LEDGR_ALERT_WEBHOOK_URL` gets a small JSON POST when a nightly job starts failing, once a day while it stays failed, and when it recovers.
- **Rotating `ENCRYPTION_KEY`:** `pnpm encryption:rotate` (from a checkout, with Ledgr stopped) re-encrypts saved connection credentials and their copies in stored versions; see OPS § Rotating `ENCRYPTION_KEY`. Backups made before a rotation still need the old key.

### Changed

- **Only an admin can set up an integration.** Connecting, testing or removing YNAB, Actual Budget, SimpleFIN, Tiingo or SEC, choosing the active budget app, and changing account links, mappings, skipped categories and name syncs all match the admin-only Integrations page (27 procedures). A viewer with the Sync permission can still run a sync from the header, push a portfolio snapshot again, and refresh SEC fund facts.
- **Pull requests fail on a known high-severity vulnerability in a production dependency,** and a weekly check watches for new ones.
- **The screens say one word per meaning** (GLOSSARY § Ledgr terms): the projection card's "Active Plan" is "Baseline"; "Plan Health" is "Projection Health"; "Decumulation Plan" is "Retirement budget and strategy"; Savings' "Plan" tab is "Goals"; "Plan Through" is "Projection Through"; the report says "projection" where it meant the forecast; "MC" is "Simulation"; "customize" and "Override" are gone from the screens. The strategy guide and methodology copy say what each strategy family does with the Retirement budget, the RMD age per law (73, or 75 if born 1960 or later), Vanguard Dynamic's real floor (about 5.3%), and cite Morningstar's 2025 report for what it says. Full list in the smoke test. "Per check" and "Per Period" are "Per paycheck"; the funding bars have a screen-reader name; a failed load says "Couldn't load <what>. Try again." with Retry on every page and card.
- **Advice text states what is true:** the rosy-return callout, the strategy suggestion ("A common starting point"), the Guyton-Klinger and Vanguard Dynamic rationales, the contribution-order warning (account labels instead of raw keys), the stress test's long-run scenario.
- **The Assets page total says "Non-Portfolio Assets",** since it leaves out the portfolio; the Net worth total is unchanged.
- **The Financial Independence card's unused "Expense Scenario" picker is gone** (nothing read it).
- **A profile switch that names a deleted profile now shows a warning** in the projection's input warnings (it was skipped silently), and **a year whose tax data lacks an IRS limit an earlier year had is named** there too (the limit still reads $0 until v0.11).
- **A snapshot draft saved before this version isn't offered after upgrading** (drafts now carry a version stamp).
- **The detailed health check (`/api/health/detailed`, admin) shows each scheduled job's last result,** and `/api/health` reports "degraded" when the app's server code fails to load.
- **`pnpm release` refuses a release less than 24 hours after the last one** unless `--hotfix "<reason>"` is given (the reason goes in the CHANGELOG).
- **Backups:** the export, import and migrate scripts load `.env`; the export fails (writing nothing) when a table can't be read instead of writing `[]`; backup files are written readable only by their owner (a mount that refuses chmod no longer stops an upgrade); the import names its target database first; the PostgreSQL sample keeps pre-upgrade backups on a volume.
- **`pnpm seed`** loads one invented demo household into an empty dev database.

### Fixed

- **Live contribution estimates apply IRS limits tied to pay for a person whose job ended after their last posted contribution** (Contribution Summary's live estimate, savings this year, the Dashboard pace). The job is now judged on the same posted day as the contributions. Example (invented): $90,000 salary, 30% to a 401(k), job ended Oct 15 after a Sep 30 contribution: employee pre-tax $27,000 → $24,500 (the employee limit), per contribution $1,142.31 → $1,046.15, still on its way $10,280.77 → $9,415.38, year-end $14,434.61 → $13,569.22. Where no limit binds, nothing changes.
- **An unknown or crafted demo cookie no longer names a demo schema** (it reads as no demo, the same as having no cookie).
- **A JSON-null saved contribution profile no longer breaks net pay or the account-limit check** (it reads as empty, as before this release's stored-shape checks).
- **73 form fields that had no accessible name now announce one to screen readers** (year, value and note fields in tables, goal and fund editors, Simulation bounds, the portfolio mapping, From/To pickers). Nothing on screen changes; 32 remain for a later release.

### Smoke test

One line per change the release lets you see; everything else should look as before. Run on prod after the deploy.

- [ ] Contribution Summary's live estimate, savings this year and the Dashboard pace, for a person whose job ended after their last posted contribution: the IRS limit tied to pay applies (the one owner-approved figure change).
- [ ] A profile switch naming a deleted profile, and a year whose tax data lacks an IRS limit an earlier year had: each is named in the projection's warnings.
- [ ] A snapshot draft saved before the upgrade isn't offered afterwards.
- [ ] Retirement: the projection pill reads "Baseline", the tab "Projection Health", the heading "Retirement budget and strategy"; "Plan Through" reads "Projection Through"; the guardrail marker reads "Withdrawal rule".
- [ ] The Retirement report says "projection" throughout, "Post-retirement raise" and "none of the 9".
- [ ] Dashboard: "Projection Health", pace "Target met" / "Projected by now"; the Contributions card and Paycheck snapshot say "Per paycheck".
- [ ] Savings' "Plan" tab and card read "Goals"; Specific months reads "Editing May 2026".
- [ ] Assets: the summary card and total row read "Non-Portfolio Assets".
- [ ] Plan health's assumed-return callout, the strategy suggestion ("A common starting point:"), the Guyton-Klinger and Vanguard Dynamic rationales, the ACA subsidy tip and the stress test's long-run scenario read their new text.
- [ ] Methodology and Settings > Debug say "Simulation", not "MC".
- [ ] Pickers: "Semimonthly", "Married filing jointly", "Head of household", "After-tax", and employer match "No match" / "% of contribution" / "$ match" / "Fixed annual".
- [ ] The budget app is named "Actual Budget" (Dashboard Net worth footer, a linked Savings fund).
- [ ] With the server stopped, a page and a dashboard card show "Couldn't load <what>. Try again." with Retry.
- [ ] Performance's chained return caption reads "Simple Dietz returns"; the RMD-Based guide's strength reads "Self-correcting from RMD age…".
- [ ] Contributions: a person with no pay period shows $0, not ∞; the period choice moves with the arrow keys.
- [ ] A screen reader names the year, value and note fields in House, Utilities and Versions tables, the goal and fund editors, the Simulation bounds and asset classes, the portfolio mapping and the From/To pickers.
- [ ] As a user with Sync but not admin: syncs still run from the header; the Integrations setup stays admin-only.
- [ ] The first projection after the upgrade recomputes once, then loads as before.

### Under the hood

**Counts (v0.10.4 → v0.10.5, rechecked at the release tip):** abbreviations 1,892 → 339 (first recorded this release); clock reads 137 → 39; identity-predicate imports 17 → 0; retired UI words 6 → 0; query names off-prefix 24 → 15; copied code 32 blocks / 757 lines → 27 / 578; fallbacks first recorded at 329, re-baselined once at 398 for `rec[k] ?? 0` → 394; history comments 254 → 0; comments over three lines 2,144 → 0; JSX IIFEs 30 → 4; hand-guarded divisions 63 → 48; type assertions 884 → 820; `no-unnecessary-condition` 185 → 181; functions over the length limit 261 → 255; raw buttons 561 → 559; config reach-through recorded at 21; page budgets in bytes, re-set once at measured + 2 KB; `src/`: 1,006 files changed, +15,293 / −25,499 lines (the comment sweep included). Unlabeled controls 105 → 32; axe violations on the measured pages 60 → 53.

- Every request reads its date once (`ctx.scope`); write stamps go through `writeStamp()`; `localDateStr` is gone.
- Account-type behavior fields: `paysMedicalExpenses`, `rothIncomeLimited`, `fundChoiceOpen` (required on every entry); `isHsaCategory`/`isIraCategory` only in Tax Buckets until v0.11.
- Per-person contribution and paycheck stages in `lib/pure` behind structural row types; `buildLiabilityBracketInput` throws a domain error the service maps to the same `BAD_REQUEST`.
- Stored shapes parsed once on read with today's behavior as fallback (contribution active fields, strategy key, cached budget months, Salary Profile entries); `docs/FALLBACKS.md` registers every kept fallback; v0.10.6 migrates the old shapes.
- RULES: every rule names its guard; a public `docs/DECISIONS.md`.

## [0.10.4] - 2026-11-08

v0.10.4 gives Ledgr's screens one structure: every dashboard page is a thin server page over its `<route>-content` component, components sit in feature folders, and dialogs, popovers, tabs, option groups, charts and loading states each come from one shared piece instead of a copy per screen. The screens look the same: a test records the text of 17 pages for three households, and it holds through the release. What changes is at the keyboard and for screen readers: every dialog closes with Escape and keeps Tab inside it, the rows, headers and cells that only answered a mouse click now take Tab, Enter and Space, tabs and option groups move with the arrow keys, form labels name their controls, and every chart has a spoken summary. A page whose data fails to load now says why and offers Retry, where it showed a skeleton that never ended. A restore or import checks a backup's saved choices before it writes anything, and an unknown saved withdrawal strategy no longer breaks the Retirement settings page.

### Upgrading

- **Pull the new image and restart.** No database changes.
- **The first projection after upgrading recomputes, once.** A shared formatting file the engine reads gained the date presets, so the engine's cache key changed: cached projections are recomputed and the Simulation draws fresh samples the first time each is opened (a Simulation's median can differ slightly from the last cached run). No figure changes.
- **API:** every mutation that only saves or removes something now answers `{ ok: true }` instead of `{ success: true }` (58 results in 19 files). Connection tests (`testConnection` for Tiingo, SEC, SimpleFIN and the YNAB or Actual connection, and the YNAB budget list) can fail, so they keep `{ success, … }`. No value changes. A script that calls `/api/trpc` and reads `success` after a save must read `ok`.

### Changed

- **Every dialog renders through one dialog piece,** with one backdrop above toast messages. Escape closes it, focus moves into it when it opens, Tab and Shift+Tab stay inside it (Shift+Tab right after opening goes to its last control; a Tab from outside goes back in), and closing returns focus to the control that opened it when that control is still on the page. This covers the budget push, pull and recalculate previews, the confirm and prompt dialogs, Performance's past-year edit, account notes and finalize-year dialogs, Savings' fund timeline, Edit Month, Link to API Category and default-contribution dialogs, the Versions page's create, delete, restore and import dialogs, Retirement's "Full report not ready" dialog, quick search and the first-run wizard (which keeps its own look and layer).
- **A dialog can't be closed while its write runs:** the budget push preview while it pushes, the finalize-year dialog while it finalizes, and the Versions restore and import dialogs while they run (Escape does nothing and Cancel is disabled).
- **Some backdrops are a little lighter, and those dialogs now sit above toasts:** Edit Month (was 60% black) and the fund timeline and Link to API Category dialogs (were 50%) are 40%, as is quick search (was 30%). Ctrl+K quick search now opens above the first-run wizard, where it opened hidden underneath.
- **Rows, headers and cells that only took a mouse click now take the keyboard.** Tab reaches them with the site's focus ring, and Enter or Space does what the click does:
  - the chevrons that expand a row: Expenses group rows, the Budget summary's paycheck and savings rows, and the Portfolio snapshot rows;
  - the five Portfolio snapshot column headers, which sort and tell a screen reader their direction;
  - the editable figures in the Performance table, and the editable fund, date, description and amount cells in Savings' upcoming transactions;
  - the contribution account header rows, the Budget "API" badges, each Budget mode's column header (a screen reader hears which is active), each reading's month on Utilities (unlocked) and each open debt's name on Liabilities (for an admin);
  - the `?` help tips, which show their tip on focus as on hover (Escape or moving focus away hides it; Enter or Space toggles it).
- **Enter or Space on a button inside a clickable row acts on that button, not on the row.**
- **Tabs and option groups move with the arrow keys.** On the Profiles page, the scenario bar's view mode, the tax-data year bar, Settings, both Savings strips, contribution profiles, Tax buckets and Tax optimization, arrow keys, Home and End move between tabs, Tab stops once on each strip, and screen readers announce them as tabs. Every option group (the bonus and extra-paycheck destinations, the contribution period and the tray-style groups) does the same and is announced as a named radio group.
- **Form labels name their controls.** Clicking a label focuses its control, and a screen reader names it, across the mortgage and refinance forms, contribution accounts and profiles, savings and transaction forms, relocation, Versions, retirement settings, Net Worth, the dashboard, budget, settings, paycheck and performance forms. Controls with no visible label get a screen-reader name. Unnamed controls went from 279 to 105.
- **Every chart has a screen-reader summary.** Each chart is announced as an image, by name, with one sentence on what it plots (only values the chart shows); a contribution's funding bar and the report's risk band chart too. The net worth chart's help names each line by its style as well as its colour.
- **A failed load says why and offers Retry.** On every page and dashboard card, a query that fails shows its message and a Retry button (it reads "Retrying…" and waits while the retry runs), where pages showed a skeleton that never ended, "Failed to load", an empty table or an empty state. A load still running after 20 seconds adds a "Still loading…" line under its skeleton. On Retirement, its dashboard card and Brokerage this includes a failed profile list, settings or saved-changes load.
- **Buttons moved onto the shared `Button`** (the tax-data editors' Add, Copy and Delete, the jobs and people forms, the settings tables' Add and Savings' Add transaction) look the same at rest, show its focus ring and a short hover colour fade, and ignore clicks while disabled.
- **On a full page load the sidebar's data line, the header's profile pickers and the page sections reading them arrive with the first HTML** instead of a moment later; Current Balances' loading card no longer flashes when no SimpleFIN connection is set.
- **A restore or import checks the backup's saved choices before it writes anything.** A value this Ledgr doesn't know (a withdrawal strategy, an account type, a filing status and the like) was inserted as it was and could break the page that reads it. Now a value in a column with a stated default takes that default: a withdrawal strategy, withdrawal routing mode, savings target mode, a contribution or portfolio account's parent category, the five tax-table origins (which become "user", so the backup's figure stays out of the reconcile) and a budget item's sync direction (which becomes "pull", so nothing is written to the budget app). Any other column refuses the whole restore or import, naming each table, column and value, and writes nothing. The Versions page lists every defaulted value under the result, and the server log records each original value once. A refused restore says "Restore another version, or update Ledgr and try again."; a refused import says "Update Ledgr, or correct the backup, and try again." A backup made by a Ledgr that has these values brings in the same data as before.
- **After a refused import, picking the same (corrected) file again retries it,** on the Versions page's Import Backup and the first-run wizard's Restore from Backup.

### Fixed

- **An unknown saved withdrawal strategy no longer breaks the Retirement settings page.** A restored backup could carry a strategy this Ledgr doesn't have, and the page that is the only way to pick a valid one threw. It now shows the strategy picker with nothing selected and a one-line note naming the saved strategy; the sections that depend on a strategy show nothing until you pick one, and picking saves as it does today. The two strategy pickers also gain a screen-reader name, "Strategy".
- **Current Balances says a no-holdings exclusion once while a report is pending.** When the latest day's close was still waiting on an institution's report (for example "Fidelity and Voya changes not in yet"), an account with no holdings was listed again on every daily line. It is now said once under the list, as in v0.10.2. No figure changes.
- **An upcoming-transactions cell saved with Enter and then left by Tab or a click saves.** The second save was skipped.

### Smoke test

One line per change the release lets you see; everything else should look as before. Run on dev after the deploy.

- [ ] Every page from the sidebar loads and looks as before (Historical, House, Liabilities, Net Worth, Paycheck, Savings, Settings, Tools, Utilities and Versions are now thin server pages); a full load of the dashboard shows the sidebar's data line and profile pickers filled in at once.
- [ ] Any dialog (a delete confirmation, the budget push preview, Performance's past-year edit, account notes and finalize-year, Savings' fund timeline, Edit Month, Link to API Category and default-contribution, Versions' create, delete, restore and import, Retirement's "Full report not ready", quick search): Escape closes it; focus moves in, stays on Tab and Shift+Tab (Shift+Tab right after opening goes to its last control), and returns to the opener on close.
- [ ] Savings' Edit Month, fund timeline and Link to API Category, and quick search: the backdrop is a little lighter and the dialog sits above any toast. Ctrl+K over the first-run wizard opens quick search on top.
- [ ] Start a budget push, a year finalize and a Versions restore or import, and try to close each dialog while it runs: it stays open until done.
- [ ] The first-run wizard: Tab stays inside it; it looks as before.
- [ ] Tab to, then Enter and Space on: an Expenses group chevron, a Budget summary paycheck or savings chevron, a Portfolio snapshot chevron and its five column headers (sorting), a Performance editable figure, an upcoming-transactions cell, a contribution account header, a Budget "API" badge, a Budget mode's column header, a Utilities month (unlocked) and an open debt's name on Liabilities: each shows the focus ring and acts as a click does.
- [ ] Edit an upcoming-transactions cell, press Enter, then Tab or click away: the value saves.
- [ ] A `?` help tip reached with Tab shows its tip; Escape or Tab away hides it.
- [ ] A button inside a clickable row, focused, with Enter or Space: the button acts, the row doesn't.
- [ ] Arrow keys, Home and End on the Profiles, Settings, Savings, contribution profile, Tax buckets and Tax optimization tabs, the scenario bar's view mode and the tax-data year bar, and on an option group (bonus destination, contribution period): the choice moves; Tab stops once per strip.
- [ ] Click a form label (a mortgage field, a transaction form field, a retirement settings select): its control takes focus.
- [ ] A shared button (tax-data Add, the jobs form's Create, Savings' Add transaction): looks as before; a short hover fade; disabled ignores clicks.
- [ ] The net worth chart's help text names each line by style and colour.
- [ ] With the server stopped (or the network throttled), open a page and a dashboard card: a failure shows its message and Retry; a load past 20 seconds shows "Still loading…".
- [ ] Current Balances, with the latest day's report pending: a no-holdings account is said once under the list.
- [ ] On a copy whose saved withdrawal strategy is unknown: the Retirement settings page opens with an empty picker and a note naming it; picking one saves. A normal strategy shows no change.
- [ ] Import or restore a backup with an unknown value in a column with a default (a strategy, a tax-table origin, a sync direction): restored, with the notes list naming each value changed. One with an unknown value elsewhere: refused with the table, column and value, nothing written, and the restore or import wording above. Pick the same file again after correcting it: it retries.

### Under the hood

- **Every dashboard page is a thin server `page.tsx`** rendering a `<route>-content.tsx` component: Historical, House, Liabilities, Net Worth, Paycheck, Savings, Settings, Tools, Utilities and Versions moved.
- **Components sit in feature folders:** `retirement-projection/`, `dashboard/`, `debts/` (the mortgage and liabilities cards), `help/` and `methodology/`; the seven top-level cards moved beside their features. A hook lives in one of three homes (beside its route, in its feature's folder, or `lib/hooks/` when two features share it); the `hooks/` folders are gone.
- **Shared pieces:** `Modal` for every dialog, `Popover` for a floating menu, `Tabs` and `SegmentedControl` (today's looks kept as named variants), `ChartFrame` for every chart, `QueryBoundary` for every loading and failed state, and `asButton`, `ExpandRowButton`, `SortableHeader` and `CellButton` for the keyboard. `formatDate` gained the presets the hand-rolled date formats printed. DESIGN § Layout Patterns lists them.
- **Long components split:** the contribution profile manager (2,041 lines, now `components/contributions/profile-manager/`, with one field table driving its three views), the projection card, the retirement card, the first-run wizard, the salary profile manager, the Brokerage and Tax buckets pages, the portfolio page and its snapshot table, the Simulation assumptions, the overrides panel, the What-If tab's sections, Savings' transactions tab, fund card and extra-paycheck editor. JSX that ran inline functions (IIFEs) moved into named functions, components and view models (the accumulation and decumulation rows, the Simulation bar).
- **Parts shared instead of copied:** the tax-data editors' add-year and delete-year parts, the methodology tables' heading row, the SimpleFIN and Tiingo connect forms, the jobs and people forms' submit row, the year-end table's column links, and one location pie.
- **Mutation hooks are named for what they mutate,** in full words, and the integration sections take the writes they call instead of a whole `mutations` object. An acknowledgement is one `Ack` type beside `ProbeResult` (`lib/http/probe-result.ts`), and a lint rule fails a new one that says `success: true`.
- **Tests and guards:** a screens baseline (17 pages, three households) records what each page shows; an axe accessibility baseline per page that only shrinks; E2E specs for a dialog from the keyboard and for a page load with no hydration error; smoke tests for the nine pages and nine tables and dialogs that had none; pins for the engine paths no baseline household reaches, the year-finalize paths and the Simulation and Coast FIRE text. New lint ratchets, shrink-only, at their first counts: raw buttons, unlabeled controls, clickable elements without a key path, hand-written tab lists, hand-formatted dates and raw chart containers, plus known lists for client pages, hook folders and skeleton returns (all three now empty). `check-commit` proves a UI cut (an IIFE into a function, a JSX run into a component) and lets a moved comment be reworded within three lines.
- **Page budgets** (gzipped first-load JS, `scripts/check-bundle-size.ts`) rose for the shared pieces, with the owner's OK: up to +3 KB per page as a standing OK, then +4 to +5 for Tabs and the form labels in the shell, then up to the measured size within +8 KB. Over v0.10.3, in KB:
  - Budget 351 → 359 and Profiles 351 → 359 (+8);
  - Savings 393 → 399 (+6);
  - Retirement 505 → 510 (+5);
  - Net Worth 372 → 376 and Paycheck 296 → 300 (+4);
  - the dashboard 330 → 333, House 221 → 224, Portfolio 380 → 383 and Tax optimization 235 → 238 (+3);
  - Benchmarks 419 → 421, Expenses 352 → 354, Utilities 343 → 345, Contributions 286 → 288, Recommendations 283 → 285, Performance 274 → 276, Settings 258 → 260, Liabilities 232 → 234, Help 230 → 232, Decumulation methodology 230 → 232, Historical 227 → 229, Taxes 228 → 230, Versions 222 → 224, Benchmarks methodology 216 → 218, Analytics 214 → 216 and Mortgage 214 → 216 (+2);
  - Brokerage 242 → 243, Tax buckets 248 → 249, Assets 221 → 222, Retirement methodology 221 → 222, Accumulation methodology 219 → 220, the demo page 185 → 186 and the not-found page 184 → 185 (+1).

Counts: raw `<button>` 598 → 561; unlabeled controls 279 → 105; JSX IIFEs 87 → 30; hand-built overlays 19 → 1 (the mobile sidebar's backdrop); clickable elements without a key path 27 + 29 → 9 + 10; UI functions over 150 lines 214 → 178, over 500 lines 43 → 32; lint suppressions 4,256 → 4,792 (the new ratchets recorded 969 at their first count, 5,225 → 4,792 since); type-aware lint suppressions 191 → 185; `src/` 7,564 code lines larger.

## [0.10.3] - 2026-11-07

v0.10.3 cuts Ledgr's longest functions into named stages, each in a file named for what it does: the projection engine's retirement and working years, the engine's input build, the Simulation, and the long services behind Performance, the sync preview, net-worth history, contributions and paychecks. No figure in the app changes: the test that records every figure the app shows keeps every value through this release. Two permission changes close what v0.10.2 left open (below): only an admin manages a YNAB or Actual connection, and a backup restored or imported by someone who isn't an admin keeps the installation's connection credentials.

### Upgrading

- **Pull the new image and restart.** No database changes.
- **The first projection after upgrading recomputes, once; reload any open Retirement page.** The engine's code changed, so cached projections are recomputed and the Simulation draws fresh samples the first time each is opened (a Simulation's median can differ slightly from the last cached run). A Retirement page left open across the upgrade shows no per-account draws or eligibility notes until it's reloaded. From this release on, a change to the engine's comments alone no longer resets the cache.
- **API:** a projection's per-account rows group the year's draw under `draw` (`withdrawal`, `penaltyFreeAmount`, `penaltyExposedAmount`, `eligibilityLocked`, `allowPenalizedWithdrawals`, and `reason`, which replaces the `eligibilityReason` text with what decided it: its kind and the age, year or basis behind it) and the tracked Roth basis under `roth` (`basisRemaining`, `contributionBasisRemaining`, `conversionBasisRemaining`, `basisDrawn`, `basisUncertain`, which were `rothBasisRemaining` and so on). A projection's per-person settings (`perPersonSettings`) no longer carry `withdrawalRate`, which nothing read; the household's `settings.withdrawalRate` is unchanged. Every value is the same.

### Changed

- **Permission change: only an admin manages a YNAB or Actual connection.** Saving, testing, deleting and editing a connection, and listing a YNAB token's budgets, now need an admin; in 0.10.2 anyone with the sync permission could, though the Integrations page was already shown to admins only. Actual's Server URL is used as saved, LAN addresses included, so this keeps who can point Ledgr's requests at a host on its network to admins. Running a sync, account and category mappings, and names stay with the sync permission.
- **Permission change: a backup import or restore by someone who isn't an admin keeps the installation's connection settings.** A user with the backup (version) permission still brings back the household's data, but each YNAB, Actual, SimpleFIN, Tiingo and SEC connection keeps today's credentials and Server URL (and its budget app's sync position), so a backup file can't bring in a connection or a Server URL. Its account mappings, skipped categories, linked budget profile and last sync time come from the backup, with the rows they point at, so SimpleFIN's next sync fetches what the restored history is missing; a connection the backup doesn't have keeps its credentials but loses those links and its last sync time, and one only the backup has isn't added. An admin's import and restore carry the connections whole, as before. The restore and import confirmations now say so to someone who isn't an admin, where they said a restore replaces all current data.

### Fixed

- **Privacy mode hides the dollar figures in the Retirement table's eligibility note.** The note on a Roth account before 59½ (its basis available penalty-free, its growth locked) showed the real amounts with privacy mode on, because the server wrote them into the text. The browser now writes the note, so they're masked like the rest of the row. With privacy mode off it reads as before.

### Under the hood

- **The engine in named stages.** The retirement year (1,494 lines) is now the order of its stages, each in its own file: the year's RMDs, the QCD and RMD enforcement, the tax tables and standard deduction, the need and the withdrawal that meets it, the draw routed and followed to each account, the tax settled in today's order, the unmet need, the IRMAA and ACA checks, and the year's close. The working year is cut the same way (contribution target, limits and slots, credits, goal draws, year-end accounts). Per-account tracking is `individual-accounts/` (ledger, contributions, withdrawals, reconcile), withdrawal routing is `withdrawal-routing/` by mode, the post-withdrawal checks are Roth conversion, IRMAA and ACA modules, the senior deduction lives with tax in `return-deductions.ts`, and the withdrawal solver says whether it met the need or how much it fell short.
- **Four undecided rules have one home each:** year-0 proration, retiring mid-year, the RMD top-up and what pays a Roth conversion's tax are each named where their code is, with today's behaviour written down; changing any is its own decision. The engine's map (`lib/pure/engine/ARCHITECTURE.md`) lists the stages and these homes.
- **The engine's input build** reads its data in one named load step and builds the tax year, budget summaries, starting accounts and capped contributions as stages.
- **The Simulation** runs its setup, trial loop, bands and end figures as stages, always from a stated seed, and names today's blended return and shown volatility for what they are (a weighted geometric rate and a class-weighted volatility), so a later fix to either has its own name.
- **Long services into stages:** the Performance summary and year finalize, the budget sync preview, net-worth year-end history, and the contribution and paycheck summaries each became a service with its calculations in `lib/pure`; `milestones.ts` and `paycheck.ts` split by concept.
- **Withdrawal eligibility is a structured reason,** worded in one place (`describeEligibility`), instead of text the Retirement table searched.
- **Guards the types prove dead are gone:** checks for values that can't be missing, which the type-aware lint counted 688 times, now 191; a guard stays wherever data stored by any earlier version can still reach it.
- **Comments say what is true now:** the engine's and the stages' history notes are rewritten, and each declaration has one docblock.
- **Tests and guards:** new behaviour pins for the sync preview, the rows year finalize writes and the engine's text and flags, on SQLite and PostgreSQL; the commit check proves a stage cut moves code unchanged; the engine's cache key ignores comments; tests sit at their modules' paths; `docs/API_ROUTERS.md` lists each procedure by the path a client calls.
- **Building the image no longer compiles `better-sqlite3`:** it loads its prebuilt binary, so the image build and CI install no compiler.
- `pnpm release` checks that CI passed for the merged commit instead of running the suite on the release machine.

Counts: functions over 150 lines 299 → 296, over 500 lines 55 → 50; lint suppressions 4,437 → 4,256; type-aware lint suppressions 688 → 191; `src/` 2,280 lines larger.

## [0.10.2] - 2026-11-06

v0.10.2 gives every piece of code one home by what it does: pure calculations in `lib/pure/<area>/`, shared database reads in `server/data/`, and composition that needs the database in `server/services/`, with the largest routers split by concept. The test that records every figure the app shows stays identical through every change in this release. Two behaviours change: Actual uses its Server URL as saved in Settings, and a SimpleFIN account re-added under a new id keeps its row instead of counting twice (below). Two more things change for self-hosters: every outside request is now checked when it is sent, and four data migrations run at start-up.

### Upgrading

- **Take a database dump before upgrading.** The start still writes its own pre-upgrade backup; the dump is what a rollback restores.
- **To roll back, restore the pre-upgrade database dump; never swap the image back.** The v0.10.1 image can't run on a database v0.10.2 has migrated, and it can't restore a backup taken on v0.10.2, so anything changed after the upgrade is lost on rollback. From v0.10.2 on, a database a newer Ledgr upgraded is refused with a message instead of rewritten.
- **The first Simulation load after upgrading is slow, once.** The engine's code changed, so cached projections and Simulation runs are rebuilt the first time they're opened. This is not a regression; later loads are as fast as before.
- **Four migrations run at start-up:** 0014 moves a contribution account's custom name from its old stored key (`displayNameActive`) to `displayNameCustom`; 0015 drops the holding history's never-written performance link and ten settings no version of Ledgr used; 0016 adds the employer match rate as a fraction (50% is stored as 0.5); and 0017 finishes that move: where 0016 stored a rate, the old whole-percent value is cleared, so the rate is the only copy. A dollar or fixed-annual profile override that had no amount of its own first gets the amount it was using, and a value 0016 couldn't convert is kept and read as before. Each runs again cleanly, and restoring an older backup runs them in order.
- **A profile's own percent match no longer follows a dollar account.** If a Contribution Profile sets its own percent match on an account whose match is in dollars, the profile now keeps the percent it read when you upgraded (or when you last edited that profile): a later change to the account's dollar amount no longer changes the profile's percent, so set the profile's match again if you want it to follow.
- **API:** contribution accounts and profile entries now return `employerMatchRate`, and `employerMatchValue` is empty on percent matches. A percent match above 200% is refused when it is set.

### Fixed

- **Re-adding an institution in SimpleFIN keeps each account's links and history.** SimpleFIN gives a re-added institution's accounts new ids; Ledgr used to add them as new, unlinked accounts beside the old ones, so their money counted twice. Now an account keeps its row, links and history once its old id has gone unreported for a day, and a duplicate already created is merged on the next sync after that. Anything Ledgr can't pair one to one (two accounts with the same name, a renamed account) is left alone; you can merge it yourself from SimpleFIN settings, right away, where a new account offers "Looks like a re-added account: merge into …?".
- **Current Balances says which report is missing.** A daily change that leaves an institution out used to say "Voya change not in yet" even when the close it waited on had passed with no report, and only "excludes Voya" on older closes. It now names the days with no report ("no Voya report Nov 2–4"), keeps "not in yet" for the latest close's report that can still come, and adds one line with the account's move across the missing days ("Voya: −$5,821.75 Oct 30 → Nov 5 (no daily reports Nov 2–4)").
- **An account that sends no holdings no longer shows a market move of +$0.00.** When its balance changed between two closes, its row shows "—" with the balance change on hover ("Balance −$137.25; Voya sends no holdings, so market and deposits can't be split"). The daily total stays the market's move only and leaves it out, said once under the list when it's out of every close shown ("Excludes Sam HSA (Voya): no holdings reported"), otherwise on the closes it's out of. One whose balance didn't change, like true cash, keeps +$0.00.
- **A SimpleFIN institution that stopped updating is named.** When SimpleFIN keeps listing an account but its balance date falls more than two days behind your other institutions', Current Balances and SimpleFIN settings say "Voya hasn't updated since Nov 1: reconnect it in SimpleFIN Bridge".

### Safer outside requests

- **One checked fetch** for YNAB, Actual, SimpleFIN, Tiingo and SEC. Actual uses its Server URL as saved in Settings (by anyone with the sync permission), LAN addresses, Docker service names and `.local` names included. YNAB, SimpleFIN, Tiingo and SEC are checked to be public both when a request is sent and at the address actually connected, so a DNS name that points at the LAN, or one that changes between the check and the connection, is refused. **SimpleFIN and Tiingo now refuse `http` URLs.**
- **Redirects**, for every service, go at most three hops, and only to the same origin or from `http` to `https` on the same host, so a credential header never reaches another host. No error message includes a response body or a URL's user name and password.

### Migrations and backups

- **The migrator refuses what it can't upgrade safely, with nothing changed:** a database a newer Ledgr upgraded is told to restore its backup or run the newer image, and a database at no known release's schema is told to restore, not to install v0.8.15.
- **SQLite migrations run with foreign keys off and check them before commit,** so a table rebuild can never delete another table's rows through a cascade; a replayed rebuild runs as one unit and keeps a newer release's column.
- **Data conversions run inside their migration,** in the normal path, both squash replays and the restore of an older backup, and each writes only where its value is still empty, so it never converts twice.
- The migrator imports the code it used to carry pasted copies of, and its migration list comes from the journal.

### Under the hood

- **One home per kind of code.** The calculators and the projection engine moved from `lib/calculators/` to `lib/pure/<area>/`, their types beside each calculator; `server/helpers/` is gone, its reads now in `server/data/` and its composition in `server/services/<area>/`. Routers no longer import functions from other routers.
- **Big routers split by concept:** savings, budget, performance, net worth, retirement, sync, SimpleFIN and the paycheck settings, each into a folder of parts, one concept each.
- **Shared composition gets one path:** the paycheck, contribution, savings and budget summaries, the milestone inputs, profile create, duplicate, delete and switch, and every projection procedure's run set-up each live in one service that every caller uses, so their figures can't drift apart. Each request shares one read of the people across its summaries.
- **The dashboard's Retirement tile** reads a small Simulation summary (about 1–5 KB) instead of the full result (up to 360 KB); its figures are the same.
- **Demo:** the demo schema build accepts only a known demo profile, and every demo profile fills what its pages read.
- **Guards and CI:** every `src/server/` file belongs to a declared layer; ratchets and the behaviour baseline are checked against the merge base; commit rules run on push; the gate runs the type-aware lint; CI runs in parallel jobs with sharded tests, and a docs-only push skips the heavy steps.
- **The calculation register** covers `lib/pure` only, and names seven more of its functions, with a new row for other liabilities.

Counts: functions over 150 lines 304 → 299; lint suppressions 4,550 → 4,441; type-aware lint suppressions 698 → 688; `src/` 862 lines larger.

## [0.10.1] - 2026-11-04

v0.10.1 reshapes how Ledgr's code knows things: each domain fact now has one definition that the rest of the code reads, instead of copies that can drift apart. No figure in the app changes; a test records every figure the app shows and stays identical through every change in this release.

### Upgrading

- **Pull the new image and restart.** No database changes.
- **The first projection after the upgrade recomputes.** Cached projections and Simulation runs are now keyed by the code that computes them, so every release that changes that code starts with fresh results once. A Simulation's median can differ slightly from the last cached run (a new random draw), and the dashboard tile shows the projection's figure until the Retirement page runs the Simulation again.
- **A filing status Ledgr doesn't recognise now stops the projection with an error** instead of computing with no withholding table. Ledgr only ever saves MFJ, Single or HOH, so this can only come from a hand-edited database or a restored backup with a bad value; fix the status on the Retirement Profile or the Taxes page.

### Under the hood

- **Lists defined once.** Account types, filing statuses, tax treatments, budget apps, pay periods, dollar views and permissions are each declared in one place and read everywhere; adding an account type no longer means editing hand-written copies of its list (a test adds a made-up type and checks it reaches the projection, Tax Buckets and every derived list).
- **Filing status and ages:** the W-4 box and this year's return are separate types, and the W-4 stands in for the return in one named place. Age rules (catch-up, 65+, QCD, Medicare) live in one table with today's measures.
- **One year's income and MAGI:** the projection reads income streams and each rule's MAGI (IRMAA, ACA, NIIT, senior deduction) from one definition.
- **Contributions:** one yearly-amount function, one percent conversion, and three named states for a year's saving (contributing, paused, stopped) in place of a 0 that meant all three.
- **Requests:** each request reads "now" once, and the projection and budget procedures take one profile selection instead of per-page tier objects.
- **Budget apps:** YNAB and Actual are entries in one registry, and one test suite runs against both.
- **Guards:** a new hand-written copy of a closed list, or a new plain-text field for an account type, category, tax type or filing status, now fails CI; commit rules (prefix, reason, size) block instead of warn.

Counts: functions over 150 lines 306 → 304; lint suppressions 4,511 → 4,550 (4,367 without the 183 plain-text fields the new guard counts, so −144); `src/` 1,537 lines smaller.

## [0.10.0] - 2026-11-03

> Rollup of everything since v0.9.0. For patch-level detail, see the v0.9.x entries below.

v0.10.0's own work is structure: checks that stop the code from drifting, a test that records every figure the app shows, and unused features removed. No figure in the app changed in v0.10.0 itself; the figure changes below came in v0.9.1–v0.9.10.

### Upgrading from v0.9.x

- **Pull the new image and restart.** v0.10.0 itself has no database changes. Coming from an earlier v0.9.x, the start applies the migrations from v0.9.2–v0.9.7 that you don't have yet, after its usual pre-upgrade backup. It upgrades from any v0.9.x.
- **Self-hosting with the sample Docker Compose files:** your settings file must set `NEXTAUTH_SECRET`, `CRON_SECRET` and `ENCRYPTION_KEY` (and `POSTGRES_PASSWORD` for PostgreSQL). Ledgr refuses to start and names the one that's missing.
- **Behind a reverse proxy that doesn't set the visitor's real address, or with no proxy,** set `TRUSTED_PROXY_HEADER` so sign-in and rate limits see each visitor's real address.
- **Rotate your budget and market-data keys** if you ran a version before v0.9.5: until then the change log stored saved API keys and tokens in plain text. The upgrade scrubs them, but rotate the Actual and Tiingo keys and revoke any YNAB token you connected.
- **Expect retirement figures to move** if you're coming from v0.9.4 or earlier: Social Security now grows with inflation and its taxable share is taxed, each person's RMD, raise and ages are their own, years with one paycheck draw from your accounts, and the Simulation follows your own inflation. The sections below say how.

### Installing and signing in

- **The sample Docker Compose install starts, signs in and runs with no extra setup.** A new install offers "Create the first admin" on the sign-in page, then opens the setup wizard; finish it before you expose Ledgr publicly. Local admin is the default sign-in and Authentik is optional.
- **Ledgr ships its Simulation presets** (Default, Aggressive, Conservative), so a new install, a reset and the demo can run the Simulation; installs that already have presets keep theirs. A new install also gets its first Retirement profile the first time you save retirement settings, so "Save as a new Plan" works.
- **When something can't run, it says why:** the Simulation names what's missing instead of reporting "unreachable", projections ask for a return rate first, and "Save as a new Plan" says why it's disabled.
- One disclaimer on every advice and projection page; "Print Advisor Report" is now **"Print Full Report"**.
- A new install and operations guide in the docs covers installing, backups, upgrading and rolling back.

### Retirement projections

- **Each person is their own person.** The plan runs from each person's own age and retirement date instead of the couple's average age, and reads in years (hover a year for everyone's age). Each person's RMD comes from their own accounts on the year-end balance, each salary grows at its own raise rate, and the employer match follows the pay of the person whose account gets it.
- **Years with one paycheck.** When one person retires first or a job ends early, you choose whether to keep saving and whether to withdraw what pay doesn't cover; the projection marks those years. Jobs count from their start date to their end date, and contributions get catch-up room as people age (from 50, the larger one at 60–63).
- **Social Security gets its cost-of-living raise, and its tax is charged.** Benefits grow with your inflation rate, the taxable share is taxed (counting brokerage gains and taxable Roth growth, as the IRS formula does), and the projection table shows that tax on its own line.
- **New spending strategy: Variable Percentage Withdrawal (VPW)**, matching the published table. Constant Percentage, Endowment, Vanguard Dynamic, RMD Spending and VPW each have a switch for whether Social Security comes out of the amount or on top of it; older profiles keep their behaviour.
- **The mortgage ends in the projection** — pick the budget line that pays it and spending drops the year after payoff.
- **A bracket target is a preference, not a spending limit:** withdrawals go past it to fund your spending and say so; your own caps stay hard.
- Guyton-Klinger judges the portfolio's own withdrawal rate (spending less Social Security) and carries through years Social Security covers. Withdrawals never take the whole balance to cover taxes; a year's 0% contribution rate pauses contributions; Roth basis at retirement reflects gap-year draws; dozens more two-person, RMD, QCD and HSA fixes.

### The Simulation

- **It follows your inflation.** Trials vary around your own inflation and post-retirement raise (keeping your gap between them), inflation varies year by year inside each trial, and each trial's today's dollars use the inflation it ran with.
- **Presets mean the same thing everywhere:** the preset you pick sets both the Simulation and the strategy comparison, and Coast FIRE uses the same returns and limits.
- The projection chart's tooltip shows each year's assumptions (plan return, the Simulation's return and spread, inflation, Guyton-Klinger's anchor).

### Taxes and paychecks

- **This year's tax return has its own filing status** (Taxes page), separate from a Retirement Profile's. A profile can be set to Auto to follow it, and with nothing set Ledgr assumes Single rather than married filing jointly. The Roth IRA check and household tax use it, not the W-4.
- **Paychecks match payroll more closely:** a bonus is withheld at 22% on its taxable amount, Additional Medicare shows on each check past $200,000, a job started this year is paid from its start date, and the pay-stub check compares bonus checks.
- **Two tax tables held the wrong year's figures** (2025 capital-gains brackets and 2026 IRMAA brackets) and are corrected; a figure you changed yourself stays yours.
- **Every tax figure links to its source document**, tax data is one file per year with contributor tooling, and new years are checked strictly: a table identical to last year's is rejected as an unupdated copy.
- **The answer key:** about 650 test cases worked by hand from IRS, SSA, CMS and HHS publications, and a public register of every calculation Ledgr does with its source and known gaps. Cases Ledgr gets wrong today are recorded with the correct figure for a later fix.

### Budget-app and data-feed sync

- **Ledgr checks what Actual, YNAB, SimpleFIN, SEC and Tiingo send before using it.** A broken or changed answer used to be stored as $0 or blank — a debt shown as paid off, a balance zeroed — with the sync reporting success. Now the sync stops, nothing changes, and you're told what was wrong. Failed syncs and pushes say what happened and what was written.
- **Actual transactions carry their category and payee names**, so Expense year-over-year fills in on Actual, and testing an Actual connection really asks Actual.
- **Debts can follow a budget account**, and a mortgage servicer's SimpleFIN feed can be your loan's balance. One budget account can't be counted in two places.
- **Budget targets follow one rule in every integration:** a monthly push replaces only a monthly target; others are left alone and reported as skipped.
- **Market prices are kept in the database**, so each close is fetched once and Tiingo is asked far less; fund history keeps every sync.
- Many SimpleFIN, snapshot-push and goal-push fixes: partial failures no longer leave half-written results, pending transactions aren't counted twice, and one unreadable account no longer stops the others.

### Insights

- **Current Balances replaces the Live Balance card**: the most accurate figure per account, moved to the latest market close, with daily movement from each fund's own price change and money paid in or out shown beside it.
- **New milestones:** "Save your raises (60/40)", "Always Be Buying", Money Guy's 20/3/8 car rule and student loans against first-year pay. Milestones remember when they were first reached, and your own goals can count invested money without cash.
- **Milestones, Recommendations and Benchmarks read as one set**, recommendations lead with one line saying what to do, and your plan is shown where it's used (Net Worth, Benchmarks, Budget, Contributions, the mortgage).
- Benchmarks shows what fund costs take from your balance over 10, 20 and 30 years; Money Guy's Goldilocks rule paces large lump sums; the high-income line follows your filing status and can be set.

### Keeping your records straight

- Finalizing a year works on SQLite, Performance's lifetime totals keep their history, past dates use the loan's schedule, and savings transfers stay paired.
- Deleting a person, account, debt or profile cleans up what pointed at it, and "Reset all data" clears the settings that pointed at the wiped data.

### Removed

- **The Settings → API tab.** It listed the server's internal calls for admins; the same list is in the project's documentation. If it was your saved tab, Settings opens on General.
- **The in-app test runner** (Settings → Debug). It could never run in the Docker image, which ships no tests; the Diagnostics switch stays.
- **The 30- and 90-day balance change** behind the old Live Balance card. No screen has shown it since Current Balances replaced that card in v0.9.5, so nothing on screen changes.

### Security

- Saved credentials no longer land in the change log (and old entries are scrubbed); backup previews need the Backups permission and never show credentials.
- Failed local-admin sign-ins are rate-limited, two people can't both create the first admin, restoring or resetting can't reopen "Create the first admin", Dev Login exists only in development builds, and rate limits use the address the proxy saw.
- The scheduled-job endpoints share one secret check and refuse anything but a valid secret.
- The container runs on Node.js 26.13.0.

### Under the hood

- **Your figures can't move by accident.** Every figure the app shows is recorded for 17 sample households, on SQLite and on PostgreSQL, along with the rows a YNAB or Actual sync writes and a fixed Simulation run. A change that moves any of them is stopped before release.
- **PostgreSQL is tested on every change**, as SQLite already was: installing from empty, upgrading, backup and restore, and the same figures as SQLite.
- **The sample Docker Compose install is tested on every change:** it must start on an empty volume and let a first admin sign in, on both databases.
- **Nothing is deployed without passing all of that.** Code-quality checks only ever tighten: file sizes, rule exceptions and the boundaries between parts of the app can't grow, and every calculation must be listed with its source.
- Unused code was removed and the oldest changelog entries (v0.7.11 and earlier) moved to their own file in the docs.

---

# v0.9

## [0.9.10] - 2026-11-03

The answer key: about 650 test cases worked by hand from the IRS, SSA, CMS and HHS publications, each with its working and source beside it, and `docs/CALCULATIONS.md`, the register of every calculation Ledgr does. No figure in the app changed.

### Added

- **The answer key** (`tests/**/answer-key-*.test.ts`), by area: tax 75 passing / 24 expected failures; paycheck 26 / 19; contribution limits 84 / 13; retirement rules 112 / 20; engine 7 / 20; spending strategies 45 / 14; Simulation 9 / 6; household math 62 / 10. A case Ledgr gets right today guards against regressions. A case it gets wrong is an expected failure holding the correct figure, naming the v0.11 item that fixes it, with today's figure pinned beside it. About 100 cases Ledgr can't take yet (an input it has no field for, or a function that doesn't exist) are listed as to-dos.
- **Published-table checks:** every shipped tax table cell for 2025 and 2026 (brackets, standard deductions and the 65+ add-on, capital-gains thresholds, Pub 15-T withholding), every IRMAA cell, the poverty guidelines for households of 1 to 8, and all 49 cells of the RMD Uniform Lifetime table are compared with figures typed in separately from the publications (`tests/fixtures/irs-published/`). CI fails for a shipped tax year without them.
- **`docs/CALCULATIONS.md`:** 271 calculations, each with its function, the law or source it follows, its tests, which answer-key cases cover it (generated from the test titles, kept current by `pnpm docs:update`) and its known gaps. Every row that follows tax law records the tax year it was last checked against the law.

### Changed

- **Tax-data files are checked more strictly** (`pnpm tax-data:check`, CI, and community tax-data updates). A table that's identical to the prior year's (withholding, capital gains, IRMAA thresholds or surcharges, poverty guidelines) is rejected as a copy not yet updated. A section's `exception` now counts only when it's the year's own, or when it carries through a repeat or jump that lasted several years; one copied along with a whole file doesn't. The shipped files pass unchanged; a tax year that really repeats a table needs an exception with its reason and source.
- **A new tax year needs a law check, not just new figures.** CI fails a new year's tax-data file until every tax-law row in `docs/CALCULATIONS.md` is checked for that year and the year has hand-worked whole-return cases for each filing status. `pnpm tax-data:new-year` also writes the blank published-figures file to fill in. Steps in `tax-data/README.md`.
- Mislabelled and weak tests fixed (a "2026 wage base" test that checked 2025's, a "no warning" test that asserted a warning, withholding checked only as "over $600", a cost-ranking test on a bracket table one row off). No app behaviour changed.

## [0.9.9] - 2026-11-03

Fresh installs and integrations: the sample Docker Compose install starts, signs in and saves a Plan with no extra setup, the Simulation runs on a new install, and Actual budgets get their category and payee names.

### Upgrading

- **Self-hosting with the sample compose files:** your `.env` must set `NEXTAUTH_SECRET`, `CRON_SECRET` and `ENCRYPTION_KEY` (and `POSTGRES_PASSWORD` for the PostgreSQL file). Compose now refuses to start and names the one that's missing, and passes every other variable in `.env` to Ledgr. `pnpm setup` fills the secrets for you.
- **Behind a reverse proxy other than one that overwrites `X-Real-IP`** (or with no proxy at all), set `TRUSTED_PROXY_HEADER` so sign-in limits and rate limits see each visitor's real address. Leaving it unset keeps today's behaviour.

### Added

- **Create the first admin from the sign-in page.** A new install shows "Create the first admin" until one exists, then signs you in and opens the setup wizard. Finish this before you expose Ledgr publicly: whoever reaches a new install first becomes its admin.
- **Ledgr ships its Simulation presets** (Default, Aggressive and Conservative, with their asset classes and how holdings count toward them). A new install, a "Reset all data" and the demo run the Simulation and simulated Coast FIRE on them. Installs that already have presets keep theirs exactly, so their figures don't change.
- **A new install gets its first Retirement profile, "Current Retirement",** the first time you save retirement settings, so "Save as a new Plan" works. An install that saved retirement settings before this release is set up the same way on its next save.
- **One disclaimer on every advice and projection page:** "Estimates from the figures and assumptions you entered. Not financial, tax or legal advice." (Recommendations, Milestones, the Checkup, Plan Health, Retirement, the claiming-age explorer and the printed report).

### Changed

- **Local admin is the default sign-in.** Authentik is optional: without it, the sign-in page offers the local admin form only, and the Authentik button shows only when Authentik is configured on the running install (it used to depend on how the image was built).
- **Failed local-admin sign-ins are limited:** after 5 failed attempts from one address, or 10 for one email, that address or email waits up to 15 minutes. A successful sign-in clears the count.
- **When the Simulation can't run, it says why** (no presets, no asset classes, no glide path, or a glide path that doesn't add up to 100%) instead of running on 0% returns and reporting "unreachable".
- **Projections ask for a return rate first** when none is set, with a link to where it's set, instead of failing.
- **"Save as a new Plan" says why it's disabled** when a profile kind isn't active.
- "Print Advisor Report" is now **"Print Full Report"**.
- **Actual: Expense year-over-year fills in.** It was empty on Actual because Ledgr didn't have category names. Income categories (salary, starting balances) are left out, as they already were on YNAB. Split transactions and closed accounts are still not counted on either app; that's planned.

### Fixed

- **The sample Docker Compose install starts.** The database setup step couldn't load SQLite in the image, compose didn't pass `ENCRYPTION_KEY` or optional settings, and the app refused to run without Authentik.
- **Actual transactions carry their category and payee names** (they were blank, or showed an id). A payee with no name shows blank, never an id.
- **Five milestones now record when reached** (savings rate and the contribution steps); they were judged on $0 contributions. Each gets the date you next visit Milestones.
- **The setup wizard no longer dead-ends** on its Admin step after a reload or once an admin exists.
- **The public demo shows "Choose a demo profile again"** when its demo session has ended, instead of loading forever.
- **SimpleFIN:** testing the connection counts against SimpleFIN's daily request limit, stops at it, and sends one request instead of up to three; "Sync Now" right after a test says when Ledgr last asked SimpleFIN, instead of "synced moments ago".
- **YNAB setup:** loading your budget list checks YNAB's answer and shows a plain message on failure, never YNAB's raw reply.
- **Tiingo:** a saved key that can't be decrypted (saved with a different `ENCRYPTION_KEY`) says so and asks you to enter it again, instead of "Couldn't reach Tiingo".

### Security

- **Restoring, importing or resetting can't leave the sign-in page offering "Create the first admin" to anyone** while a local admin or Authentik remains to sign in with.
- Two people creating the first admin at the same moment can no longer both succeed (PostgreSQL).

---

## [0.9.8] - 2026-11-03

A safety release: nothing a budget app, SimpleFIN, SEC or Tiingo sends is used until it has been checked, and a sync or push that fails says what happened and what changed.

### Fixed

- **Ledgr checks what your budget app and data feeds send before using any of it.** A changed or broken answer from Actual, YNAB, SimpleFIN, SEC or Tiingo used to be stored as $0 or a blank — a debt shown as paid off, a savings balance zeroed, a balance stored as "NaN" — with the sync reporting success. Now the sync stops, nothing is changed, and you're told what was wrong (for example "Actual sent something Ledgr doesn't understand").
- **Failed syncs and pushes say what happened and what changed**, instead of "Something went wrong on our end": an expired sign-in says to reconnect, a push that stopped partway says how many targets it wrote, and a failure before any write says nothing was changed. The Settings cards show the same words.
- **Retirement withdrawals never take the whole balance to cover taxes.** In some plans the tax gross-up overshot and withdrew everything in one year, so the plan failed the next. It now finds the withdrawal that covers the need, within a cent.
- **Pushing goals to your budget app reads every target before writing any**, so a failed read no longer leaves some targets updated and others not.
- **Snapshot pushes to your budget app:**
  - A snapshot dated after your Actual server's "today" posts once, instead of again on every retry, and its adjustment uses balances as of the snapshot's date.
  - A resync checks every account before removing the old adjustments.
  - An adjustment whose confirmation was lost is found and removed when the push is rolled back.
  - A YNAB resync of an unchanged balance posts again; it was blocked by the deleted adjustment's import id.
- **SimpleFIN:**
  - One unreadable account no longer stops the others; a holding or transaction it can't read leaves that account's holdings as last known, and its balance still updates.
  - Balances, loan balances and today's snapshot are saved together.
  - A pending transaction is dated by when it happened, not as 1970, so it isn't counted twice once it posts.
  - An account that misses a sync no longer loses that stretch of transactions.
- **Actual goals:** a category note that won't load stops the sync instead of showing that goal as unset.
- **Testing your Actual connection really asks Actual.** The Test button always said "Connected".
- **Adding a fund or confirming a stand-in** says what was saved when SEC can't be reached.
- **The public demo works again**, and its profiles show sensible figures (match caps, linked jobs, income and portfolio size).
- **Database upgrades never record a failed migration as applied.**
- **Restoring a backup from the command line works on SQLite again.**

### Security

- **Dev Login is available only in development builds**, never in production or the demo, and sign-in tokens without a sign-in method are rejected.

### Changed

- Ledgr runs on Node 26.13.0 everywhere (the image, CI and local development).

## [0.9.7] - 2026-11-01

### Fixed

- **Current Balances shows money the balances already show going in.** "Paid in" comes from the transactions your institutions send, which arrive several days late, so a recent day's figure was missing deposits. Each close's figure now includes money the balances already show, marked "~" until it's reported; hover for the breakdown.
- **A backdoor Roth contribution waiting to be converted is no longer called pre-tax money.** The pro-rata check read today's traditional IRA balance as Dec 31's, so a monthly backdoor deposit a few days before its conversion warned that the backdoor was mostly taxable. For someone going the backdoor route, that deposit is after-tax money; the Roth IRA card names it and says to convert it before Dec 31.

- **Finalizing a year works on every install.** It failed outright on SQLite. A category with no yearly row now gets one, so a year can't stay half-finalized or be finalized twice.
- **Performance's lifetime totals keep their history.** The Retirement row now starts from what its categories have on record, and a category with no stored row in a finalized year no longer resets to zero. **Your Retirement lifetime figures may rise** if your history was imported.
- **Past dates use the loan's schedule, not today's balance.** Finalizing an earlier year could store today's balance as Dec 31's, and Net Worth's mortgage change read $0 between two dates this year.
- **Saving a snapshot that pulls balances from your budget app** now updates Performance and Net Worth together.
- **A family HSA is sized at the family limit** in Contribution Profiles, and the limit always matches the coverage shown, including with two HSA rows.
- **A person born on January 1 keeps their birth year** on servers behind UTC. The same fix covers year-end and loan dates.
- **Raises on the active Salary Profile update extra-paycheck transfers**, instead of leaving them at the old pay.
- **Savings transfers stay paired.** Editing one side moves the other, deleting one side deletes both, and a transfer to the same fund is refused. Bulk savings changes now save all or nothing.
- **Deleting things cleans up after itself.** A person with retirement settings can be deleted (the primary person can't while others remain), and deleted accounts, debts, loans, assets and deductions leave no budget links or profile values behind.
- **Reset all data** clears the settings that pointed at the wiped data, in one step.
- **Budget and fund safeguards.** A deactivated fund's target is no longer pushed to your budget app, and two funds can't share a category. Extra-paycheck rules can't overlap or run backwards, and fund percentages stay between 0 and 100.
- **SimpleFIN:** a whole account is no longer suggested beside a part already linked, Current Balances' recent activity lists only counted accounts, and a day missing a fund's value no longer reads as selling it.
- **Performance vs snapshot check** works for evening updates; utilities year-over-year compares the same months.
- Cost basis edits save correctly, budget sync handles large budgets in batches and flags missing mapped accounts, the Strategy retirement lever re-runs the plan with the new age, and settings follow the active retirement profile.
- **Setting a year's contribution rate to 0% pauses contributions** until you change it, along with any match that depends on them; flat employer money keeps coming. It used to mean "no limit", so contributions carried on.
- **Stress tests keep your gap between general and post-retirement inflation.**
- **Roth basis at retirement reflects gap-year draws**, read from the projection itself, so early access no longer looks better than it is.
- **A new loan or card feed isn't counted as money.** An unlinked feed that owes money stays out of Current Balances and is flagged for linking.
- **A SimpleFIN feed linked to one part of an account compares with that part,** not the whole account.
- **Your purchase vs estimated home value choice stands.** Budget pulls update the value and no longer switch it.
- The prior-year contribution editor shows only to those who can save it, and warnings no longer show a raw person number.
- **Budget targets follow one rule in every integration.** A monthly push replaces only a monthly target (or none). A yearly, weekly or dated target is left alone and reported as skipped, as Actual already did; YNAB used to overwrite it. A fund taken to $0 now clears the target it had.
- **Turning a fund into a budget item keeps its monthly funding**, and tells you if the fund had met its goal.
- **A joint account set per paycheck with no job** is flagged when your pay schedules differ, rather than using whichever job came first. Attach a job or use a monthly amount.
- **Labels name the budget app you actually connected.** House and Brokerage always said YNAB, even with Actual Budget connected.
- **With no active retirement profile set**, the plan says which profile it's using instead of choosing silently.

### Added

- **A mortgage servicer's SimpleFIN feed can be your loan's balance.** Link it under Settings > SimpleFIN. It replaces the balance from your budget app for that loan, its date shows on the House page, and it stays out of Current Balances.
- **The projection chart's tooltip shows each year's assumptions:** plan return, the Simulation's return and volatility, inflation with its spread, how far prices have moved across the runs, and Guyton-Klinger's anchor rate with its range.

### Changed

- **Simulation inflation now varies year by year inside each trial**, through spending, Social Security, tax brackets and today's dollars. Trials used to run at one average rate. Expect small changes: on a real plan the success rate held and the median moved under 1%, with a slightly wider range mid-plan.

### Security

- Rate limiting uses the address the proxy saw, not one the client can claim.
- Removed an unused way to save integration settings that stored credentials unencrypted.

---

## [0.9.6] - 2026-11-01

### Upgrading

- **Projections move, for every two-person household.** The plan used to run on the average of the two ages, a spreadsheet leftover. It now runs from each person's own age and retirement date. For a couple four years apart who both retire at 55, withdrawals start when the younger one retires, the working person keeps their pay and contributions until then, and the plan runs two more years, to the last person's end age. The yearly return rate now follows the primary person's age, so results depend on who is primary.
- **Years with one paycheck now draw from your accounts.** If one person retires first, or a job ends before its holder retires, the shortfall between your budget and what's left of your pay comes out of your accounts. The plan used to assume the remaining paycheck covered everything. Balances in and after those years are lower than they were reading, and a year that can't be funded now fails the plan.
- **Saved Custom clamp bounds now apply.** If you set them, Custom simulations change.
- **SQLite installs:** saving anything that wrote in a transaction, backup import included, used to fail. It works now.

### Changed

- **The plan reads in years.** The retirement graph and table, hero cards, the dashboard, Plan comparison, Milestones and the report show years, since an age means something different for each person. Hover a year in the graph or table to see everyone's age.
- **Coast FIRE names whose age it is**, for example "2035 (Alex, 48)", and its input is labelled with the primary person's name.
- **A bracket target is a preference, not a spending limit.** Waterfall withdrawals now use your other accounts first, then go past the target to fund your spending, and say so that year. Your own caps stay hard. Bracket filling already spent past the target; now it says so too.

### Added

- **You choose how years with one paycheck work.** In Retirement Profile → Timeline: keep saving as planned or stop, and withdraw what pay doesn't cover or spend only what's coming in. The projection marks these years, and hovering one shows the money.
- **The mortgage ends in the projection.** Pick the budget line that pays your loan on the Liabilities page, and the plan stops spending it the year after payoff, before or after you retire. Taxes and insurance stay, and retirement spending you typed in as a figure stays as entered.

### Fixed

- A household where only one person has a job no longer stops that person's work early because of the other's retirement age.
- Percentage withdrawals no longer lose money a Traditional or Roth cap cuts: it moves to the next account, or shows as unmet.
- The last-resort withdrawal counts what the year already drew against your caps.
- Roth money past 59½ now ranks as free when choosing what to draw, ahead of brokerage gains.
- Withdrawal comparison: Legacy and the average, lowest and highest figures are each in that year's own today's dollars (Legacy read about twice too high).
- Budget: a yearly contribution shows as a twelfth a month ($6,500 showed as about $14,083).
- Savings: Settle all works with both sides of a transfer.
- Paycheck: take-home counts the 0.9% Additional Medicare withholding (about $900 a year at $300k).
- Custom Simulation clamp bounds are saved.
- Restoring a version or backup no longer fails when a budget line is linked to a contribution account.

---

## [0.9.5] - 2026-10-31

### Upgrading

- Profiles from before this version keep Social Security coming out of the portfolio-sized strategies' amounts, so those projections don't change. Turn the switch off on a strategy to use the published definition.
- If one budget account is pulled into two places, saving your mappings asks you to keep one — and the same for two budget accounts pulled into one debt, loan or asset.
- **Two-person households:** each person's RMD now comes from their own accounts and is figured on their year-end balance after growth, so RMDs run higher and per-account balances can change. A new warning can appear when an RMD can't be met from Retirement accounts. Each salary now grows at that person's own raise rate, so the employer match and fixed savings that scale with pay can move when raises differ.
- **Rotate your budget and market-data keys after upgrading.** Before this version the change log kept each saved API key and token in plain text (Settings → Data Browser could show them, and database backups carry them). This version stops that and scrubs the old entries, but rotate the Actual and Tiingo keys and revoke any YNAB token you once connected, since they were readable until now.
- **Projections with Social Security move.** Benefits now grow with your inflation rate and their taxable share is now taxed. Over a long retirement the raise is usually the larger of the two, so most plans last longer; early years show more tax, and plans with little in the portfolio or with no tax table (a flat rate) can run out sooner. Claiming-age and bracket recommendations can change.
- **Simulation results move.** Trials now vary inflation around your own rates instead of the Simulation preset's 2.5–3% mean, so a plan whose inflation differs from the preset's reads differently — and changing your inflation now changes the Simulation. Simulation assumptions set only the spread; a saved inflation mean is ignored. Cached results recompute.

### Added

- **IRMAA in your budget or on top of it.** With IRMAA awareness on, Healthcare lets you choose whether the surcharge sits inside your budget (the default, so nothing changes) or on top of it. It covers only the income-based surcharge; put standard Part B and D premiums in your budget.
- **Money Guy's Goldilocks rule for lump sums.** Adding money in Retirement's "Changes by year" or on Brokerage now says how big it is against what you'll have invested then: under 10%, invest it at once; from 10%, spread it over 5 months, one more for each further 5%, up to 12. The uninvested-cash recommendation paces a large amount the same way.
- **"Save your raises (60/40)" milestone.** Money Guy's rule: at least 60% of each raise goes to saving and investing. For each finalized year with a raise, Milestones compares the change in what you contributed yourself (every account, employer money left out) with the change in household salary, and lists every raise judged. Bonuses aren't judged; years with estimated contributions are marked.
- **"Always Be Buying" milestone.** Two checks of Money Guy's rule. Month by month where SimpleFIN shows deposits: a month without one breaks the streak, while a month no feed reported is left out. Year by year: in each year your investments lost money, did your own contributions hold at 90% of the year before? The Milestones page shows the months and the losing years.
- **Variable Percentage Withdrawal (VPW).** A new spending strategy, the Bogleheads method: each year withdraw a percentage of the portfolio set by your age (the younger spouse's, for a couple) and your stock share, which comes from your allocation glide path. It spends the portfolio down by age 100, stops growing at 10%, and matches the published VPW table to the tenth of a percent. Social Security comes on top.
- **Social Security with the portfolio-sized strategies is your call.** Constant Percentage, Endowment, Vanguard Dynamic, RMD Spending (from the RMD age) and VPW each have a switch, "Social Security comes out of this amount". Off, the published methods' definition: the amount is what leaves the portfolio, tax comes out of it and Social Security comes on top. On, the amount is your spending and Social Security pays part of it (how Ledgr ran them before). Profiles from before keep "on", so their projections don't change; new profiles and VPW start "off". Coast FIRE, the Simulation's starting income and the projection table read what you actually spend in either mode.
- **Debts can follow a budget account.** In the integrations mapping, any budget account (on-budget included) can map to a debt, the same way a mortgage's loan balance does: each sync stores the balance, Liabilities shows "synced from budget <date>", and net worth, snapshots and milestones use it. The balance you typed stays and comes back if the mapping is removed. A debt whose synced balance reaches zero counts as paid off.
- **Two borrowing milestones (new "Borrowing" group).** Money Guy's 20/3/8 car rule: each open car loan with at least 20% down and a term of 3 years or less, and all car payments together under 8% of gross pay. Student loans against first-year pay: each person's total borrowed against their first full year of salary on record. Debts gain a purchase price and a term for these.
- **Current Balances replaces the Live Balance card.** It shows the most accurate figure for each linked account: what the institution reported or, when your snapshot is newer, your snapshot, then moved to the latest market close where the holdings can be priced (marked as an estimate, never saved). Each balance now shows the market close it's really from and when it was reported. Ledgr works that out by matching each fund's reported price to its market closes, and from each institution's own pattern where it can't; some institutions' evening reports are a market day behind. Your portfolio snapshot is always taken as the most accurate figure: an institution's report replaces it only when it's from a later market close. Every figure on the card is at one market close — the latest every fund has a price for — and each account's move into that close, plus **Daily movement** for the last five closes, comes from each fund's own price change, so a sync that runs a day late can't put a move on the wrong day and deposits never read as market gains (money paid in or out is shown beside the move). Funds with no ticker are priced from the institution's own reported value ÷ shares; until that close's price arrives the account shows "—" instead of a guess. Net Worth shows the same current-balances estimate under its total.
- **Milestones, Recommendations and Benchmarks read as one set.** The three Insights pages open with the same kind of card and share one layout: rows read name, value, when and source, with a colored edge for status; cards stay put when you open a row; and the pages link to each other. Milestones leads with what you've reached, Recommendations with what to do. On Benchmarks each account folds to one line with its mix and blended fee.
- **Your plan, shown where it's used.** Net Worth shows where the plan expected your accounts by now, from your last finalized year, and what defines it. Benchmarks puts your real return beside the return your projections assume, marks each past year against the range the Simulation expects, and can chart each Simulation preset's target mix, marking the active one. Budget says what your projection spends before and in retirement, following your withdrawal strategy. Contributions shows the Coast FIRE result for your active plan. The mortgage says how the projection treats the payment after payoff. Milestones says its dates come from your projection, and a recommendation with a yearly amount shows what it could be worth by retirement.
- **Market prices are kept, and Tiingo is asked less.** Daily closes are stored in the database (migration 0010), so each is fetched once and a restart or a Tiingo outage keeps every price already fetched; Tiingo is asked only for a missing close, at most every half hour per fund. A rate limit is no longer retried (each retry spent another of the free plan's 50 requests an hour): Ledgr waits for the next hour instead. Distributions and splits come from the stored raw closes, so a new distribution can't change past days' moves.
- **Fund history keeps every sync.** A feed that reports a market day late used to have each Friday-evening sync written over by Saturday's, losing a day of fund values every week; every report is now kept (migration 0009, index only).
- **Milestones remember when they were first reached.** A milestone reached from now on shows "New" for 30 days and "First reached <date>" in its details. Ones already reached keep the year the history dates them, if any. Ledgr judges this itself on your active profiles, so a What-If on screen never records one.
- **The high-income line follows your filing status, and you can set it.** At or above it the employer match is left out of the savings rate by default. It's $200k married filing jointly and $100k otherwise, by this year's filing status (by household size when none is set), and admins can set their own beside the match switch on the Dashboard and the Contributions page. Every savings rate, the Checkup and the Milestones use the same line, and they wait for it instead of briefly showing the $200k result.

### Fixed

- **Simulation presets mean the same thing everywhere.** The preset you pick now sets both the Simulation and the strategy comparison, and the comparison says which one it used; the choice is saved. Coast FIRE's Simulation now uses the Default preset's return overrides, your saved asset-class changes and its return limits, and the strategy comparison uses its preset's returns, volatility, glide path and limits, so their numbers can change. The year-by-year projection's stock share (for VPW) and the glide-path check read the Default preset instead of Custom.

- **Social Security gets its cost-of-living raise.** Benefits stayed at today's amount for the whole projection while spending and tax brackets grew with inflation, so a benefit lost about 40% of its value over 20 years and plans read as worse funded than they were. Benefits now grow with your Inflation rate; in today's dollars they stay what you entered. The help text said they followed the Post-Retirement Raise, which was never so.
- **Tax on Social Security is charged.** The taxable share raised your tax rate, but nobody paid the tax on that share itself — on $60k of withdrawals and $40k of taxable benefits, $4,584 of a $7,640 bill. It's now part of the year's tax. A benefit above your spending pays it first, and a withdrawal covers the rest. The projection table shows it on its own line, apart from the rate on withdrawals.
- **How much Social Security is taxable counts brokerage gains and taxable Roth growth,** not just Traditional withdrawals, as the IRS formula does.
- **Guyton-Klinger ignores Social Security's raise.** Benefits are compared in today's dollars, so only one starting or stopping moves the starting rate.
- **API keys and tokens no longer land in the change log.** Every saved credential (budget, SimpleFIN, Tiingo) was logged in plain text with the change that saved it. They're replaced before logging now, and the upgrade scrubs the ones logged before.
- **Backup contents need the Backups permission.** Any signed-in user could open a backup's table preview — admin sign-ins and connection settings included. Previews now need the same permission as making and restoring backups, and the tables that hold credentials show only their row count.
- **A sync can't zero your balances.** When Actual didn't return one account's balance, that account came back as $0 and the sync wrote it into everything mapped to it — a debt read as paid off, the mortgage balance zeroed, cash gone. A missing balance gets one more try; still missing, the sync stops and says which account, keeping the last good figures.
- **Cash keeps each account's sign,** so an overdrawn checking account takes from cash instead of adding to it, and cash from mapped accounts reports how old the synced figures are. With a budget app but no account detected as cash, the cash you entered is used rather than $0.
- **A failed transaction fetch stops the sync.** A sign-in failure, timeout or network error on one Actual account quietly saved an incomplete transaction list. The sync now stops and names the account; an account that no longer exists is still skipped.
- **Pulling budget amounts writes to the connection's column,** matching the preview and push. It no longer zeroes items whose budget category has no goal, and no longer breaks on items with no amount columns.
- **Recurring extra mortgage payments from the 29th–31st keep their schedule.** They land on the last day of shorter months and return to the original day, instead of drifting and dropping a payment.
- **Portfolio accounts are push only.** Set to pull, one would have been written as an extra asset and counted twice in net worth. Settings no longer offers it, saving refuses it, and the sync skips it.
- **The default retirement profile can't be deleted.** With no profile explicitly chosen, deleting the one in use was allowed and the projection silently switched.
- **Vanguard Dynamic says its limits are nominal.** Its 5% ceiling and 2.5% floor are before inflation, like every percentage-based strategy's floor; nothing changes in the numbers. The published method applies them to inflation-adjusted spending, so results won't match its 4.7% figure exactly.
- **Saved Brokerage lump sums stay put.** After a reload, the first add or delete replaced or cleared the events you'd already saved.
- **Fixed contributions taken from bonus checks keep their amount.** An HSA or other fixed monthly or annual payroll contribution also taken from bonus checks came out as infinite and was capped to $0 in the summaries and the projection.
- **Deleting a budget profile can't zero retirement spending.** If the profile chosen for retirement is gone, the plan uses your active budget profile instead of $0, and deleting a profile clears the retirement and budget-app settings that pointed at it.
- **Each person's RMD comes from their own accounts.** It was enforced as one household total, so a 78-year-old's RMD could go untaken when routing drew from a spouse's account. Moving a draw to the right person adds no income, and a shortfall stays that person's rather than falling on a spouse.
- **RMDs use the year-end balance.** In two-person households each person's RMD left out that year's growth, about 6% low at a 6% return.
- **Each person's raise rate counts.** Everyone's salary grew at the primary person's rate, so a second person's own rate saved but changed nothing.
- **An HSA withdrawal doesn't count toward an RMD,** and doesn't shrink a reported RMD shortfall or its penalty.
- **The employer match follows each person's own pay.** With different raises, a match grew with the household's pay; it now follows the pay of the person whose account gets it, and so does a fixed saving that scales with pay.
- **A sole earner who isn't the primary person uses their own raise and salary changes.** Their rate and year-by-year salary changes saved but did nothing.
- **An IRA with no owner counts for the primary person's QCD,** as it already did for their RMD.
- **The projection and the report show each person's raise** when they differ.
- **HSA withdrawals say how they're treated.** Projections count them as non-medical: ordinary income, plus a 20% penalty before 65. Settings showed HSA at 0% and the methodology called it tax-free and always last, none of which matched the numbers. The numbers don't change. Medical spending from an HSA isn't modeled, so the projection may overstate that tax.
- **One person's QCD no longer reduces a spouse's RMD,** and a household whose older person has no Traditional money no longer forces an RMD on a younger spouse.
- **Traditional accounts with no owner now count toward the primary person's RMD,** with a warning, instead of having no RMD at all.
- **The report dates an IRMAA surcharge to income two years earlier.**
- **The Simulation follows your inflation.** Each trial's inflation varied around the Simulation preset's mean and replaced both your inflation rate and your post-retirement raise, so your own figures never reached the Simulation. Trials now vary around your rates, one shock moving both so your gap between them holds, without the 0% floor that nudged inflation up. Coast FIRE's searches use your saved spread too, as the Simulation does.
- **The Simulation's today's dollars use each trial's own inflation.** Bands, end balances, the depletion note, the assumptions panel and the dashboard's simulated nest egg deflated every trial at your fixed rate, erasing the inflation each one drew. Each trial is now deflated by the inflation it ran with before the percentiles are taken. The penalty-gap shortfall was in retirement-year dollars while labelled today's; it's in today's.
- **The advisor report's worst case is in today's dollars,** as it says — it printed the future-dollar balance.
- **Guyton-Klinger through years Social Security covers.** When Social Security paid all of spending, the guardrails kept judging against the starting rate from before it, and once spending passed Social Security again every small withdrawal read as a raise — a raise a year on a flat portfolio. The starting rate now carries through those years and is rescaled the first year the portfolio pays again.
- **Student loans: a second job doesn't make a year "partial".** The first full year of pay is a year some job ran through January and December — a second job taken mid-year, or one job following another, no longer skips it. The what-if speculative job isn't pay on record.
- **Student loans with no owner are said** when someone else's loans are judged, instead of dropped.
- **Always Be Buying judges each feed.** A month without a deposit breaks the streak only when every feed that takes deposits reported through it; one feed going quiet no longer reads as a missed month because another kept reporting.
- **The high-income line waits for your saved line,** and if it can't load, the Checkup, Contributions and Milestones show an error instead of loading forever.
- **Duplicate-pull messages name your accounts,** not internal ids.
- **A synced mortgage balance no longer outlives its mapping.** Removing the mapping, or deleting the budget connection, now drops the synced balance, so the mortgage goes back to its own figure. Debts behave the same way.
- **A budget account can no longer be counted twice.** Saving mappings refuses one account pulled into two places (say, as a credit card and as a debt). Mappings saved before this rule existed count it once, against the debt or loan.
- **Guyton-Klinger's guardrails judge the portfolio's withdrawal rate.** The rate is what the portfolio pays (spending less Social Security) over its balance, as Guyton and Klinger define it. It was spending over the balance, so once Social Security started the rate read high and the guardrails cut spending the portfolio could afford. A raise or cut is 10% of that portfolio draw (it was 10% of all spending, over-correcting for households mostly on Social Security), and Social Security starting moves the starting rate with it instead of reading as a market gain. Guardrails projections with Social Security change.
- **The Simulation's "stays within budget" check compares your spending with the budget.** It compared the gross portfolio withdrawal, which leaves out Social Security and includes tax, so it read low once Social Security started.
- **RMD smoothing sizes future RMDs from what leaves the portfolio.** It counted spending that Social Security pays as Traditional withdrawals, underestimating future RMDs; households using smoothing may see a little more converted.
- **The strategy comparison shows what each strategy has you spend.** "Spend yr 1" and "Spend avg" sit beside the withdrawals, which aren't comparable once some strategies put Social Security on top.
- **Editing the glide path refreshes the projection,** not only the Simulation — VPW sizes by it.
- **The glide-path warning reads stocks from the asset classes' bucket mapping,** the same rule as the holdings view, instead of matching class names.
- **Recommendations say their amounts in words.** The unlabeled figure beside "Go" is gone; a rebalance names one amount for the move (it could read $107k in the sentence and $108k beside it), and paying off high-interest debt says what the interest costs a year.
- **The holdings check no longer alarms on money between trades.** A deposit waiting to be invested is in the balance but in no fund, which read as "holdings add up to 100% less". The warning now waits until a gap has lasted over a week, and says how long.
- **The strategy analyzer keeps a suggested setting within the range its editor allows.**
- **The retirement report shows the strategy's own settings.** It looked them up by the wrong name and only ever showed RMD Spending's multiplier.
- **Demo households on Vanguard Dynamic and RMD Spending** now use the published methods' definition: Social Security comes on top of the withdrawal.

## [0.9.4] - 2026-10-29

### Added

- **What fund costs add up to over time** — Benchmarks → "What it costs" shows what today's fund costs take from your balance over 10, 20 and 30 years, at your current mix's expected return, with no new money added.

### Changed

- **Contributions get catch-up room as people age in the projection.** Each year is capped at the IRS limits at that year's ages (room from 50, the larger catch-up at 60–63, the smaller one again from 64) — for the active Contribution Profile, a profile used as a switch in "Changes by year", and a relocation's profile from the move year. A switch profile was held to this year's limits for good. At 64, money over the smaller catch-up is now cut, as payroll stops it, instead of going to brokerage. Saving a switch profile warns with the years it's over.
- **The Retirement page loads less** — the methodology write-ups load when you open one.
- **The Taxes page says when a bonus isn't counted.** A job ending this year whose bonus has no month leaves the bonus out of this year's income, since it may be paid after the last day — the Taxes page now names it and says to give it a month.

### Fixed

- **Help no longer says the Paycheck page computes state tax** — it computes federal withholding and FICA only; the README's Relocation line no longer claims a tax comparison either.
- **A job is current from its start date to its end date.** A job whose last day is later this year shows its paycheck again (it disappeared once an end date was set), and this year's income and the Paycheck page's year-end estimate count its checks up to that day. A job that hasn't started shows when it starts instead of a paycheck, and its pay isn't counted yet.
- **Someone who retires before the household stops contributing.** Their pay already stopped in the projection, but contributions set as a fixed amount kept going until the household retired.
- **The Paycheck page's year-end estimate for a job started this year** counts its checks from its start, as this year's income already did.
- **The projection holds an IRA to the owner's pay.** In a two-person household the pay limit on IRA contributions (or the couple's combined pay, filing jointly) was never applied in projected years.
- **The projection follows job dates.** A job with an end date stops — no salary, contributions or match after its last year — and one that hasn't started counts from the year it starts, not from today. A year a job starts or ends in counts as a whole year; the projection says so under its chart.

## [0.9.3] - 2026-10-28

### Changed

- **"Retirement taxes" is now "Tax buckets & basis"** — the page shows where your money sits by tax treatment and holds the basis you enter, so the Basis link from Data sources lands on a page whose name matches.
- **Reference Data links every figure to its document.** IRS limits show the notice each figure comes from; the tax-bracket, capital-gains, IRMAA and poverty-line tables show their source for the year. Each opens the document.
- **A Retirement Profile's filing status can be Auto** — it then follows this year's filing status (the Taxes page setting, else the W-4). Ledgr no longer assumes married filing jointly when nothing says: it uses Single (the highest tax and no spousal Social Security, so a projection is never flattered) and asks you to set it. Profiles keep the status they have; choose Auto on one to have it follow this year's. The Taxes page shows the filing status even when no one has a paycheck.
- **The pay-stub check compares a bonus check too** — choose Bonus check to compare the bonus's own figures.
- **Data sources shows tax data as current**, with the years it covers and when the next ones are due (it said "Not connected").
- **Add a utility from the Utilities page** — pick gas, water or electric, who bills you and the unit, then type its bills or pull them from your budget. The page no longer starts as a dead end.
- **The ACA household size goes up to 12** (it stopped at 6). A household over 8 uses HHS's own per-person step above 8 instead of the 8-person poverty line.
- **A Contribution Profile used as a future switch is checked against the IRS limits when you save it** — over this year's limit, it saves with a warning naming the year it's used from (the projection holds it to that year's limit).

### Fixed

- **This year's income counts every job you had in it.** A job started this year counts from its start date, and one that ended this year counts up to its end — the household tax, the Roth IRA income check and every this-year income figure. If no earlier job is recorded, the Taxes page says pay before the start isn't counted.
- **A bonus is withheld on its taxable amount.** The flat 22% supplemental rate applied to the whole bonus; it now applies after the pre-tax 401(k) or HSA money the bonus check takes, as payroll does.
- **Each check includes Additional Medicare once your year's wages pass $200,000**, as employers withhold it — net pay per check, "withheld so far" and the pay-stub check include it.
- **Saving a Retirement Profile setting no longer resets its filing status** to the W-4's (or MFJ) when the filing status wasn't part of the change.
- **The year-to-date projection for a job started this year** counts its checks out of the ones it pays this year, not a full year's.
- **"Withheld so far" includes a job that ended this year** — on the Taxes page and the dashboard's year-to-date taxes, even when no one has a job now.
- **Simple tax mode is tax-free throughout.** With a filing status set, the one pot's gains were still taxed on the capital-gains brackets (plus NIIT), and the Medicare IRMAA surcharge and ACA check still ran.
- **Live Balance's breakdown lines up** — a long account name wraps in its own column, and the balances and changes stay aligned down the card.
- **The Contributions card's totals line up** — a label that wraps ("Total (retirement only)") no longer pushes its figures below the others.

## [0.9.2] - 2026-10-26

### Changed

- **Recommendations are shorter and say what to do.** Each one leads with a single line (what to do, who or which account, how much), with the how and the figures in the small line under it. "Start here" items aren't repeated in the area cards below.
- **A Roth IRA's route can be set where the account is.** Portfolio → Account & Contribution Settings now shows "Gets to the Roth: Direct / Backdoor" on a Roth IRA contribution (it saves to the active Contribution Profile, the same setting as Paycheck), and the contribution's summary shows which. The "Switch … to the backdoor Roth" recommendation's link goes to the contribution elections on Paycheck, and its detail says which setting to change.
- **The filing status picker shows names, not codes** ("Married filing jointly", not "MFJ"), and its help says what it sets.
- **This year's tax return has its own filing status**, set on the Taxes page. This year's tax, the Roth IRA check and the IRS limits use it; retirement years keep the Retirement Profile's status, so a profile that plans for a different status later doesn't change this year. Unset, it follows the Retirement Profile's (then the W-4) and says so. The Roth IRA panel notes that married filing separately isn't modelled.
- **The Expenses page loads about 430 KB less JavaScript.** It pulled in the server's budget-sync code, and a browser copy of Node's crypto with it, for one list of category names.
- **Tax data is one file a year, with tooling for contributors.** `tax-data/us-federal/` holds `index.json` and a file per year (installs still download one signed file). `pnpm tax-data:check` checks it in seconds without a database; `pnpm tax-data:new-year YYYY` starts a year with every figure blank, so nothing carries over unnoticed; generated JSON Schemas give editors autocomplete; the README lists every key and the conventions, and CONTRIBUTING.md says how to send figures.
- **Every tax figure links to its document.** Each citation now names a document only and links to it (IRS notices and Revenue Procedures, Publications 15 and 15-T, the Code, the OBBBA, CMS, HHS); CI refuses a citation without a link. Several figures cited the wrong document (2026 HSA limits cited the retirement-plan notice; they come from Rev. Proc. 2025-19).
- **CI blocks on page weight.** The bundle check now measures what each page downloads on first load and fails a page over its budget. It used to add up every page's code and failed every build without blocking anything.

### Fixed

- **The Roth IRA check and the household tax use the household's filing status.** Both read the first earner's W-4 status, which is a withholding choice, so a married couple withholding at the Single rate was judged against the Single Roth IRA phase-out. They now use this year's filing status (above); the W-4 only fills in when nothing else is set. The Roth recommendation names the filing status it used instead of asking about married filing separately.
- **The IRS limits no longer drop the married rules when no Retirement Profile is set up.** With no filing status set, they now follow the W-4 like the rest of the app, and stay unknown (never assumed married) with no job either.
- **Two tax tables held the wrong year's figures.** The 2025 capital-gains brackets were 2024's (now Rev. Proc. 2024-40: 0% up to $96,700 married filing jointly, $48,350 single, $64,750 head of household), and the 2026 Medicare IRMAA brackets were 2024's thresholds with estimated surcharges (now CMS's 2026 figures: from $218,000 jointly / $109,000 otherwise, $1,148.40 a year per person at the first tier). Installs pick up the corrections on their next start; a figure you changed yourself stays yours. Retirement projections with IRMAA awareness move slightly.
- **A job started this year is paid from its start date.** The year's pay schedule started every job on January 1, so Social Security looked like it stopped a few checks early, and "withheld so far", the year-to-date paycheck totals, the Contributions page's expected-so-far figure and missed-contribution check, and the pay-stub check's Medicare wages counted checks from before the job began. A bonus dated before the start no longer counts as paid.

## [0.9.1] - 2026-10-26

### Added

- **Your own goals can count invested money alone.** A new "Invested (no cash)" target leaves cash out — for a goal like an invested millionaire — with the year you reached it and when you're on pace to. The existing "Liquid investments" target is now labelled "(incl. cash)"; goals already set keep working.

### Fixed

- **"Investments save harder than you" and "Money works harder than you" count what actually happened.** A past year now counts when its recorded gain (from Performance) beat that year's saving, employer money included, or that year's pay. Before, every year was judged on a napkin 8% of the balance, so a strong year could be missed and a weak one counted. This year can't count until it's over: it shows as on pace until it's finalized in Performance. Later years still use the 8% napkin math, and a milestone you reached stays reached after a weaker year.
- **Spouses with their own self-only HSAs each get their own HSA limit** in Milestones (Financial Order of Operations step 5) and the IRS-room recommendation. Both HSAs were held to one shared limit, as if the household had family coverage. The paycheck's "Covered via" note for an HSA now shows only when the spouse's coverage is family.
- **Privacy mode hides amounts in hover tooltips too.** A tooltip built from something you typed (an account or goal name with an amount in it) could still show the amount while "Hide amounts" was on.

---

## [0.9.0] - 2026-10-26

> Rollup of everything since v0.8.0. For patch-level detail, see the v0.8.x entries below.

### Upgrading from v0.8.x

- **Upgrade from v0.8.14 or v0.8.15.** v0.9.0 folds the v0.8 migrations into one starting schema, so it can only upgrade a database that already has every v0.8 change. On anything older it stops before changing anything and says so: update to v0.8.15 first, start it once, then update to v0.9.0. A new install isn't affected.
- Pull the new image and restart. The upgrade writes a backup first, then applies v0.9.0's changes. It is all or nothing: if any step fails, nothing is changed and the container doesn't start, so the previous image still runs against the database.
- **Going back to v0.8.15 needs the backup taken before the upgrade**, restored together with the v0.8.15 image. Swapping the image back alone isn't enough.

### Tax data

- **Tax data ships as one reviewed file, and updates never overwrite your changes.** Every yearly figure (IRS limits, withholding tables, capital-gains and Medicare brackets, poverty levels) now comes from `tax-data/us-federal.json`, each with its source. Each start brings the database in line with it: new years are added and corrected figures replace old ones, but a figure you changed in Settings stays yours. Installs seeded before the 2026 withholding correction get the corrected tables.
- **Reference Data shows whether tax data is current.** A notice appears when a year's figures are overdue, and the sidebar's Data indicator says so too. "How tax data updates work" explains where the figures come from and when they arrive.
- **Add year in one step.** "+ Year" copies the latest figures forward into every section as _carried forward_. A checklist lists them to confirm, and a Ledgr update with the real figures replaces the ones you haven't edited.
- **Tax data updates between releases (optional).** Turn on in Settings → Integrations (new installs are offered it during setup; existing installs stay off). Once a week Ledgr checks the project's signed tax-data release on GitHub — nothing about your household is sent. A newer file is verified against a key built into Ledgr and checked like the shipped file, then waits in Reference Data showing each figure's current and new value with its source; an admin applies or dismisses it. Figures you changed are never touched, and a newer Ledgr release always wins. `LEDGR_TAX_DATA_SYNC=off` turns it off for a server.
- **Fixed by law.** A new Reference Data section lists the figures set by law that don't change with inflation (investment income tax, when Social Security becomes taxable, catch-up and withdrawal ages, penalties), each with its citation, so everything the calculators assume can be seen in one place.
- **Reset to shipped.** A shipped figure you changed shows the value Ledgr ships, and Reset to shipped hands it back. Shipped figures and years can't be deleted.
- **IRS limits have readable names.** The "Custom" group is gone: every limit sits in a named card (Standard deduction, Social Security & Medicare, Roth IRA eligibility, …). Figures Ledgr no longer reads are listed as "Not used by Ledgr".
- **The IRS-limit growth rate moved to IRS Limits** ("Growth in future years"), out of Return Rates. The retirement plan's assumptions show the rate you set and link to it, instead of a fixed "~2%/yr".
- **Each yearly tax table now comes from its own year.** A new year's IRS limits can arrive before that year's withholding, capital-gains, Medicare (IRMAA) or poverty-line tables. Projections used to pair the new limits with missing tables: withholding fell back to no tax at all, and the others to tables built into the app. Each table now comes from its own newest complete year and is grown forward from that year. IRMAA and poverty-line tables used to grow from a fixed year in the code, which over-inflated newer tables and under-inflated a profile pinned to an older year. A database with no withholding tables at all now stops the projection with a message, instead of taxing every withdrawal at a flat default rate.
- **No built-in tax tables.** Capital-gains, Medicare (IRMAA) and poverty-level tables lived in the code as well as in the tax data, and a filing status a table didn't have was quietly priced at a guessed 15% / 20% / $0. The tax data is now the only source: a projection without a complete table stops with a message, and every table grows from its own year. LTCG and IRMAA tables saved in Settings must have the shape the tax math relies on (an open top bracket, thresholds and rates that only go up).
- **The QCD limit was $4,000 too high.** Charitable distributions from an IRA were capped at $115,000 a person, labelled the 2026 figure; the real 2026 limit is $111,000 (IRS Notice 2025-67). It's now in the tax data with its source, shown under IRS Limits, and grows with inflation in later projection years.
- New reference figures: Roth IRA income phase-outs, the Additional Medicare Tax thresholds you owe on, HDHP minimum deductibles and the IRS total-additions limit. The 2025 standard deduction follows OBBBA ($31,500 married). Tax tables stay current after a restore, an import or a reset, and demo profiles get every table.

### Taxes and paychecks

- **IRS contribution limits are enforced everywhere.** A 401(k), 403(b), IRA or HSA contribution above its limit counts only up to it in the paycheck, budget, contribution summary and every projection year. Saving one over the limit is refused with the most it can be, and it's a top recommendation until fixed.
- **Taxes page** (Planning → Taxes): this year's household tax line by line, with a **Roth IRA check** — your MAGI against the phase-out, direct vs backdoor, and a pro-rata warning. Tell Ledgr whether your Roth IRA money goes in directly or by the backdoor, and the check advises on what you actually do.
- **Paycheck matches your pay stub:** each deduction says how your stub lists it (before-tax Section 125, before-tax retirement, after-tax); other pay and taxable benefits (e.g. imputed life insurance); and **Check against a pay stub**, which compares any figures from a real stub with Ledgr's and names the likely reason for a mismatch.
- **Bonus checks:** each payroll contribution has its own "Also taken from bonus checks" switch; "Bonus goes to" is part of the Salary Profile; annual tax, Household Income and Living Costs count the bonus.
- **Contribution figures agree everywhere** — one rule for bonus-check money and one savings-rate calculation across the paycheck, Contributions, the Retirement card and the projection; the employer match and savings-rate switches (include match, include Portfolio) are shared by every page.
- Fixed: FICA on payroll HSA money, Social Security past the wage base, Additional Medicare on combined wages, the effective tax rate (federal tax ÷ AGI), and bonus 401(k) money counted twice.

### Profiles and Plans

- **Each profile is its own world**, and the active one of each kind (Salary, Contributions, Budget, Retirement) is what every page uses. A **Plan** is a saved set of profiles; applying it makes them active for the household. The header is one "Profiles" panel and a labelled "View" switch.
- **Profiles page** (Planning → Profiles): every profile kind, the What-If sandbox, and up to three Plans side by side. One salary editor, the same as the Paycheck page's. Budget columns are spending levels, and Plan names are unique.
- Older Plans' salaries become Salary Profiles of their own on upgrade.

### Retirement

- **Retirement projections use only retirement money.** Portfolio accounts no longer size spending, absorb contributions over the IRS limits, widen simulation bands or keep a plan from running out. FI milestones and net-worth benchmarks still count every account plus cash.
- **One verdict for "does this plan work"** — simulation success, Coast FIRE, Social Security claiming, tax optimization, relocation, stress tests and the report all use the same rule, and say how a plan fails.
- **The dashboard shows the simulated nest egg** when the Retirement page has run one, and the dashboard and Retirement page describe the same plan (same inputs, same saved "Changes by year", one baseline nest egg).
- **Bridge to penalty-free money** on the Retirement card for anyone retiring before 59½: the years until locked money opens, whether reachable money covers them, and the tightest year.
- **Social Security PIA and claiming-age comparison**, spousal benefits included.
- **Roth & conversions** (was Tax Optimization): a Roth conversion explorer, a withdrawal-strategy comparison and IRMAA alerts, on the same engine as the Retirement page. Withdrawal routing, order and splits are saved profile settings.
- Choose where unspent required withdrawals are reinvested; each brokerage carries its own cost basis.
- Fixed: withdrawals reach money left untouched (bracket filling past the target, emptied accounts' shares, the tax gross-up); the Rule of 55 only for someone who retires at 55 or later; a Roth conversion penalty-free from 59½; Coast FIRE really stops contributions; saved "Changes by year" apply everywhere and the first edit no longer wipes them.
- **Return rates: one entry per run of equal rates.** A row with the same rate as the row before it changes nothing, so it's merged into that row whenever the table changes. Single ages read "20", not "20–20". Projections are unchanged.
- **Return rates are read the same way everywhere.** The relocation calculator averaged the table's rows instead of its years, so a table with gaps between ages (every demo profile) gave a different rate than the same table listed age by age. Monte Carlo without asset classes used 7% for any age without its own row. Both now apply each row's rate until the next row, as projections always have.

### Debts and liabilities

- **Debts list on Liabilities.** List student and car loans, cards you carry a balance on, and personal or medical debt — each with its rate, what you pay each month and the date its balance is as of. Ledgr estimates when each is paid off (or flags a payment that never covers the interest), keeps paid-off debts as history, and counts open ones in net worth alongside your typed "other debts, not itemized" figure and any credit cards mapped from your budget.
- **High-interest debt is judged.** Financial Order of Operations step 3 checks each listed debt against Money Guy's line for its owner's age (student loans above 6% / 5% / 4%, car and other loans above 10% / 9% / 8%, any card balance you carry) and names the ones to pay off first; step 9 estimates the year you're debt-free across the mortgage and every other debt, and paid-off debts appear on the Milestones timeline.
- **Net Worth's other-liabilities figure counted credit cards twice.** Saving it wrote the total — including credit-card balances mapped from the budget — back into the typed figure, so the cards were added again. The card now edits only the typed part ("Other debts, not itemized"), shows it even at $0, and lists the debts list and mapped cards separately.
- **Liabilities' totals ignored other debt.** The summary showed only with a mortgage, "Total Liabilities" was the mortgage alone, "Other Liabilities" was always $0, and two labels said YNAB for Actual users.
- **"Debt-free" said on track with a mortgage alone**, ignoring any other debt.

### Milestones and recommendations

- **Milestones** (Insights → Milestones): Money Guy's wealth milestones, the Financial Order of Operations, the wealth formula, income-multiple checkpoints (Money Guy's or Fidelity's), housing and Bogleheads rules, r/personalfinance's rules, your own goals and a checklist — each with when you reached it, when you're on pace to, and the next step.
- **Recommendations** (Insights → Recommendations): what to do next, ranked by urgency and dollars a year, built from Ledgr's own data — the account and rate that gets the full match, room per paycheck left, where to save first, dollars to an emergency fund, extra principal for a paid-off home, rebalancing that costs no tax, cheaper funds, uninvested cash, tax-loss harvesting, Roth IRA and pro-rata items, and data to bring up to date. Admins can snooze or dismiss one with a note.
- Wealth score tiers follow The Millionaire Next Door, on gross pay. Savings rates are judged to whole percents.

### Investments and performance

- **Investments from SimpleFIN:** holdings, transactions and fund details from linked accounts fill snapshots, Performance and cost basis (you confirm), with transfers between your own accounts recognized. Live balance and recent change for the household and each account.
- **Benchmarks:** your mix against a target-date fund or a blend, a current glide path of your own, rebalancing in dollars, **Holding history** per account (per part for accounts held in parts), and **"Your mix, in index funds"**. Fund costs and account fees are named apart.
- **Performance checks, notes and corrections:** each row flags figures that don't fit together; notes, estimated figures and accepted gaps; past years can be corrected with a preview of everything the change moves, without resetting lifetime totals. "Realized vs assumed returns" moved here.
- Tiingo connection for historical prices.

### Utilities

- **Utility costs from your budget.** Upkeep ▸ Utilities can fill each month's gas, water and electric cost from YNAB or Actual Budget: pick the budget category each utility is paid from and how many months after the service month bills are paid, then pull. A month's cost is its bills less refunds (bills split across categories count their utility part). The preview lists every month it would fill or refresh, flags months with two bills, and leaves any cost you typed alone; months it filled show the budget's name. Usage is still entered by hand.
- **Utilities cost per unit** counted every month's cost against only the months with a meter reading, overstating it (e.g. $5.08/ccf instead of about $1). It now uses only months with both.

### Finding your way around

- **Links land on the data:** a link opens the page in the right tab or view, opens a collapsed section, and scrolls to and outlines what it's about — from the dashboard, Recommendations, Milestones, Financial Checkup and Data Sources.
- **Quick search** (Cmd/Ctrl-K) jumps to any page by name or by what's on it.
- **Privacy mode** hides every amount on the page, including amounts in names and notes you typed.
- The dashboard combines related cards (Budget & Spending, Household Income with taxes, Net Worth with the mortgage, a wide Retirement card); plainer page and setting names; the edit lock says "View only" or "Editing".
- Accessibility and print: color is never the only cue for a gain or loss, keyboard focus is visible, progress bars are announced, charts clear contrast minimums, and printing is always light.

### Budget-provider sync

- **Actual Budget syncs recover after an Actual upgrade**, and a request that creates a transaction (YNAB or Actual) is never sent twice.
- Snapshot pushes to your budget app are an explicit **Sync** button; a link to your budget app sits in the sidebar.

### Security

- Runs on **Node.js 26.12.1** (the October 2026 security release).
- Stored settings of connected services can no longer be read by any signed-in user — admin-only, and never with credentials.

### Under the hood

- **v0.9.0 migration squash.** The v0.8 line (the v0.8.0 baseline plus 12 migrations) is now one `0000_v9_initial_schema` per dialect, generated from v0.8.15. v0.9.0's own changes follow as four separate migrations. The migrator refuses databases older than the baseline, replays a squash in one transaction that checks every table and column afterwards, and labels each backup with the schema it actually came from.
- The PostgreSQL schema is split into one file per domain (`src/lib/db/pg/`), with the SQLite schema generated from it file by file. The data model is unchanged.
- `scripts/test-migration.sh` checks the migration journal, every column and the row counts, and can run against an existing empty database without Docker.
- A household time zone (Settings → General) sets "today" for every server-side date.

---

# v0.8

## [0.8.15] - 2026-10-25

### Added

- **Links land on the data, not the top of a page.** A link opens the page in the right tab or view, opens a collapsed section, and scrolls to and briefly outlines what it's about. From the dashboard:
  - the early-retirement bridge's verdict (Retirement taxes at retirement, or the first short year in the projection);
  - Simulated success and Coast FIRE (Plan Health);
  - Readiness (your checkpoint milestone);
  - Tax-advantaged room and the Contributions card (Paycheck contributions, opened);
  - a savings goal (its card);
  - the mortgage line (the loan);
  - the Roth IRA line (Taxes this year → Roth IRA);
  - a plan that runs out (that year in the projection).

  Recommendations, milestones, Financial Checkup and Data Sources land the same way. Fund, cash and fund-cost items now go to Benchmarks, where those figures are; they used to go to Portfolio.

- Links that already opened a section (Savings → Paychecks & Growth, Portfolio → Account settings, Holding history) also work when you're already on that page.

### Changed

- **Early-retirement bridge** (Retirement card) reads at a glance like Readiness and Growth: a Covered/Short verdict, the years until locked accounts open, the tightest point, and the year chips. Where the money sits, when each person's accounts open, how Covered is judged and the caveats are in its help tip; a short year shows one line on what helps.

### Fixed

- Financial Checkup's "recommendations →" link didn't open, and its rows reloaded the whole page.
- Clicking a fund in the Savings chart did nothing; it now opens that goal.
- **Privacy mode hides every amount on the page.** That now includes amounts in names and notes you typed ("Deck ($20,000)"), milestone labels ("Your first $100k") and tax notes ("about $15 more is due"). Ratios like "per $1" stay readable.
- **Brokerage → By Account** showed another brokerage account's budget link (Long Term Brokerage labelled "R Brokerage"). The label and YNAB balance are now matched to each account itself, not its account type. The links themselves were always saved correctly.
- Two admins dismissing or snoozing recommendations at the same time no longer lose one of the changes. Each change is now merged on the server.
- The dashboard and the Retirement page now show the same baseline nest egg. They could differ by a few cents because they added up the year's balances differently.
- Pages no longer redraw on load because the server and browser saw different data. The server now loads what the sidebar and header load on every page (saved settings, data freshness, profile lists). A page load counts once against the request limit, however many queries it prefetches, so moving quickly between pages can't run out the limit. Seen on Benchmarks (the "Compare with" description) and Performance (the "Basis updated" date).

## [0.8.14] - 2026-10-25

### Added

- **IRS contribution limits are enforced everywhere.** A 401(k), 403(b), IRA or HSA contribution set above its IRS limit now counts only up to the limit in this year's paycheck, budget and contribution summary. The retirement projection holds each person to the limit every year (limits grow over time); anything a percentage contribution carries past it is still saved in a Retirement brokerage, as before. Employer money that counts toward a limit is included, a married couple's family HSA limit is shared, an IRA can't exceed earned income, and a joint account is held to the household's remaining room.
- **Over-limit contributions are an error to fix**: saving one is refused with the most it can be ("set it to at most 20.41% of pay"), the row shows how far over it is, and it's a top recommendation until fixed. An account with no owner, or an HSA with no coverage type, gets a prompt to set one.
- **Performance checks.** Each account row flags figures that don't fit together — a gain that doesn't add up, a year that doesn't start where the last one ended, money moved between tracked accounts with one side missing, an ending that differs from the year's last snapshot — with what usually causes it. The year shows a count, and Finalize lists them before you lock a year.
- **Notes, estimates and accepted gaps on Performance rows.** Add a note to an account's year, mark figures still estimated (a SimpleFIN fill marks the ones it worked out from your paycheck setup), and accept a gap that's on purpose with a reason — it stays quiet only while the gap is the one you accepted. Finalize lists what's still estimated; finalizing never clears it.
- **Correct a past year with a preview.** Past years' figures (and every year's beginning balance) can be edited in the Performance table; saving shows everything the change moves — the row, next year's beginning (with the option to start next year at the new ending), and each year's totals — before it's saved.

### Changed

- **Update Performance speaks plainly**: fields are "You added", "Paid out to you", "Moved between accounts", "Fees & taxes withheld", each with help, plus tips for the account type (ESPP purchases at market value, IRA conversions aren't contributions, HSA refunds, statement totals at year end). The beginning balance is shown and editable, with "Last year ended at … — use that" when a year doesn't continue the last.
- A row that added up before an edit still adds up after it: when you change a figure and not the gain, the gain follows. A row with a gain entered on purpose keeps it.
- A finalized year's latest snapshot can be corrected; its Performance figures stay as they are.
- **Tell Ledgr how your Roth IRA money gets there** — direct, or the backdoor (a traditional IRA contribution converted to the Roth) — on the Roth IRA account in the Contribution Profile or on Paycheck. The Roth IRA check then advises on what you actually do: nothing to decide when you use the backdoor (it works at any income); a warning to act now when you contribute directly close to or over the limit; no more "Direct now" nudge when you haven't contributed yet.
- **Bridge to penalty-free money** on the dashboard's Retirement card, when you retire before 59½: the years until locked retirement money opens, the spending to cover after Social Security, whether the money you can reach without the 10% penalty covers it (and the tightest year), where that money sits (taxable brokerage, Roth contributions, a workplace plan under the Rule of 55), when each person's locked money opens, and — if it falls short — why and what helps. At your assumed returns.
- **Recommendations say exactly what to do, using what Ledgr already knows:**
  - **Employer match** names the account and the rate that gets the full match ("raise to 6% of pay (now 4%)").
  - **IRS limits**: room filled through payroll is spread over the paychecks left this year; IRA/HSA room says it's open until the filing deadline.
  - **Savings rates** say where to start — a missed match first, then the account with the most IRS room.
  - **Emergency fund** shows the dollars to add.
  - **Paid-off home** gives the extra principal a month that pays it off by the target age.
  - **Rebalancing** says where a sale costs no tax (inside a 401(k)/IRA/HSA) or, when it's all taxable, to steer new contributions instead of selling.
  - **Fund costs** say to switch funds where you choose them (IRA, taxable) and to check the plan's menu in a workplace plan — and don't repeat a fund the "cheaper equivalent" item already names.
  - **Uninvested cash** says which under-target classes investing it would rebalance.
- **Budget & Spending bars are readable.** Every bar in the card shares one scale sized to the largest share or range (e.g. 0–40%, labelled on top) instead of 0–100%, so a 13% category no longer hugs the left edge and bars compare across the card. The count reads "at or under range" (being under a spending range counts).
- **Every recommendation says what it's about on its own** — fund costs and expense ratios named, rates say what they measure, savings checkpoints say what's counted, and rebalancing, housing, mortgage, emergency-fund and checklist items name their subject.
- **Two kinds of cost, named apart.** Benchmarks' "What it costs" now shows **fund costs** (expense ratios, taken inside the funds' prices — already in your returns) and **account fees** (charged to the accounts and recorded in Performance) on separate lines, with a year of both together. Performance's fee column and lifetime card say "account fees"; the lifetime card no longer claims to include expense ratios.

### Fixed

- **Correcting a finalized year no longer resets lifetime totals.** An edit to a locked year now moves that year's totals and every later year's lifetime totals by exactly what changed; before, it could recompute lifetime totals from scratch and lose history from before tracking began.
- Yearly Performance totals are rebuilt by account type, rollovers included; editing an account no longer rewrites a finalized year or stores a stray "Retirement" total.
- A snapshot dated earlier in a year than its latest no longer overwrites that year's ending balances, and a snapshot in a finalized year leaves its figures alone.
- **Actual Budget syncs recover after an Actual upgrade.** The first request after the Actual connection starts (when it upgrades and opens the budget) now runs on its own; before, several at once broke the budget's loading and every retry repeated it.
- **Budget syncs never create a transaction twice.** A request that creates something (YNAB or Actual) is no longer sent again after a timeout or server error — it may already have gone through; the next sync picks it up instead. Reads and updates still retry.
- **"Uninvested cash" no longer asks you to invest $0** for a nearly empty all-cash account (such as a traditional IRA emptied by a backdoor Roth conversion): it now needs at least $100 over your target mix.
- **The Rule of 55 isn't granted to someone who retires before 55.** The projection assumed a still-active job ended in each future year, so retiring at 50 made the workplace plan penalty-free at 55; the job now ends at the person's own planned retirement. The Tax Buckets page agrees.
- **A recent Roth conversion is penalty-free once you're 59½** — the 5-year conversion penalty applies only under 59½; the projection kept that money locked.
- Renaming a Contribution Profile no longer wipes its contribution values.
- A resumed portfolio snapshot draft restores every row of an account held in several parts.
- Dividends that stay in an account are no longer counted as paid out (they're already in the balance).

### Internals (no user-facing changes)

- Database migration adds Performance notes, estimates and accepted gaps (runs automatically; older backups restore with none).

---

## [0.8.13] - 2026-10-23

### Security

- **Runs on Node.js 26.12.1**, the October 2026 security release. It fixes high-severity issues in certificate hostname checks (IP addresses written with leading zeros or fullwidth digits could pass as a different address), DNS lookups that cut a name short at a hidden character, and a Brotli decompression flaw that could crash the server or worse; plus updated root certificates and dependencies.

---

## [0.8.12] - 2026-10-21

### Changed

- **"Why trust these numbers?"** on the Retirement page and the validation page describe the testing behind the projection without quoting test counts that had gone out of date.

### Internals (no user-facing changes)

- Runs on Node 26.12; a development type package updated.
- Developer documentation brought up to date with the code (rules, design, testing, engine architecture, README).

---

## [0.8.11] - 2026-10-21

### Added

- **The dashboard shows the simulated nest egg** when the Retirement page has run a simulation for your current plan: the simulated median, its middle range, and the fixed-return baseline alongside. Without a simulation it shows the baseline, labelled as such, with a link to the Retirement page to run one. The Retirement page's hero follows the same rule, and a person filter shows the baseline (the simulation covers the whole household).
- **Choose where unspent required withdrawals go** (Retirement settings → RMD Handling → Reinvested into): when your RMDs are more than you spend and you reinvest the rest, pick which Retirement brokerage receives it, or leave it spread across them. It stays retirement money — never a Portfolio account; with no Retirement brokerage the projection adds a "Retirement brokerage (projected)" that holds it, along with any 401(k)/IRA contributions past the IRS limits (shown once it holds money). Set per Retirement Profile; deactivating the chosen account or moving it to Portfolio clears the choice.
- **A note when a brokerage has no cost basis.** Each brokerage now carries its own cost basis through the projection, and a basis of $0 means everything drawn from it is taxed as a capital gain. When an active brokerage holds money with no basis entered, the Performance page says so (with where to enter it), and so does the projection's warnings list.

### Changed

- **"Realized vs assumed returns" moved to the Performance page,** next to the returns it reads. The Retirement page is for the plan; how past years compare with the plan's assumed return is a performance question.

### Fixed

- **Retirement projections use only retirement money.** Accounts tagged Portfolio (savings outside the retirement plan) are never spent in retirement, but they still shaped the plan. Now:
  - Balance-based spending strategies (Guyton-Klinger, Constant %, Endowment, Vanguard Dynamic, RMD-based) and the rate-seeded first year size spending from retirement accounts only. A large Portfolio account made the withdrawal rate look low, granting raises the retirement money couldn't support.
  - Contributions over the IRS limits go to a Retirement brokerage (with none, a projected one — never a Portfolio account). They also no longer show up two or three times in the per-account balances. Retirement lump sums with no account named do the same.
  - Brokerage goals draw only from Portfolio brokerages, never retirement money.
  - The yearly per-account balance correction takes from or adds to retirement accounts, not Portfolio ones.
  - The Brokerage page's yearly increase and lump sums stay in Portfolio accounts, even when only a Retirement brokerage has a contribution set up.
  - Simulation balance bands, the median and ending balances count retirement money only — a Portfolio account no longer widens the "nest egg" a simulation shows.
  - Simulations in Simple tax mode start from retirement money only. Simple pooled every account, Portfolio included, and added Portfolio savings, brokerage goals and Portfolio lump sums. The simulation assumptions' starting balance and yearly contributions now show retirement money in both modes.
  - "Runs out" means your retirement money runs out. A Portfolio account that's never spent in retirement kept the plan from ever running out; depletion ages (projection, strategy comparison, Social Security and withdrawal-bracket optimizers, stress tests, report) now follow retirement money, and nest eggs at retirement (dashboard, Plan Health, relocation, stress tests, Coast FIRE, tax optimization) count retirement money. FI milestones and net-worth benchmarks still count every account plus cash (liquid net worth).
- **One verdict for "does this plan work."** Simulation success, Coast FIRE, Social Security claiming, tax optimization, relocation, strategy comparison, stress tests, the report and every "runs out" display now use the same rule: a plan fails in the first retirement year that leaves spending unmet or runs retirement money out. Simulation success no longer counts a trial as a success because accounts it can't spend (Portfolio money, penalty-locked money) still hold a balance. Where a plan fails, Ledgr says how: runs out, falls short because money is locked behind early-withdrawal penalties, or can't fully fund spending.
- **Withdrawals reach money that was left untouched.**
  - Bracket filling now draws Traditional money above your target bracket once Roth, brokerage and HSA money is gone, instead of leaving spending unmet beside a full 401(k).
  - Percentage withdrawals place an emptied account's share on the other accounts instead of dropping it.
  - The tax gross-up covers the tax on what can be withdrawn when an account runs short, and includes the 3.8% Net Investment Income Tax.
  - Money held before 59½ that no tracked account accounts for (for example Roth 401(k) contributions before that account has a balance) is no longer drawn as if penalty-free — the projection only draws what your tracked accounts can give without a penalty.
- **The dashboard and the Retirement page describe the same plan.** They built their projection inputs separately: the dashboard ignored the snapshot you picked and your saved withdrawal routing (it sent the defaults), and both fired their first projection before settings loaded (briefly showing $0 contributions). One shared input now waits for your settings, so the dashboard reads the Retirement page's own runs.
- **End Balance shows the simulation again.** With a simulation run, the Retirement page's End Balance showed only the fixed-return baseline: it looked for the simulation's figure one year past the last projected year. It now shows the simulated median and its middle range at the end age, with the baseline alongside, the same way Nest Egg at Retirement does.
- **Editing "Changes by year" right after opening the Retirement page no longer wipes the saved ones.** The first edit started from an empty list instead of your saved changes: deleting one row removed all of them, and adding one saved only the new row.
- **Saved "Changes by year" apply everywhere.** The dashboard, strategy comparison and stress tests ignored them (only the Retirement page sent them), so they described a different plan for any household with saved changes. Every projection now uses your saved changes unless the Retirement page is showing unsaved edits.
- **Brokerage cost basis is each account's own.** Ledgr shared your total brokerage basis between Retirement and Portfolio by balance (and counted accounts missing from the latest snapshot); a retirement brokerage withdrawal was taxed at that blended ratio. Basis now follows each account through the projection, so a withdrawal's capital gains use the basis of the account it comes from. Tax Buckets' "at retirement" view reads the same per-account basis instead of its own estimate (which missed lump sums and contributions over the IRS limits).
- **Coast FIRE (baseline) really stops contributions.** It stopped them by setting the contribution rate to 0, which the per-account path ignored, so contributions and the employer match kept going after the "stop" and some households were told they could already coast when they couldn't. It now stops them the same way the simulated Coast FIRE does.
- **The contribution rate is a retirement rate.** It counts contributions to retirement accounts only, and its cap never shrinks a 401(k) because you also save into a Portfolio account.
- **Relocation's "earliest you could move" names a year the projection has.** When the move works right away, it reported this calendar year, while the projection starts from your latest snapshot's year (the two differ until the first snapshot of a new year).
- **Tax tables stay current after a restore, an import or a reset.** Restoring a version or importing a backup put back that copy's contribution limits and tax tables, and "Reset all data" emptied them, until the app next restarted. They're brought current right away now. Demo profiles copy every tax table (they had only limits and income-tax brackets, missing capital-gains, Medicare-surcharge, poverty-line and tax-parameter data), and a new tax year reaches demos already in use.

### Upgrading

- A "Contribution Rate" saved under Changes by year now caps retirement contributions only; Portfolio savings come on top of it. If you set one to cap everything you save, lower it by your Portfolio savings rate.
- A Portfolio brokerage with a target no longer receives contributions over the IRS limits while you have a Retirement brokerage.

---

## [0.8.10] - 2026-10-20

### Added

- **Check against a pay stub** (Paycheck page, under each person's paycheck): type any figures from one real stub — gross, federal taxable wages, Social Security and Medicare wages or tax, federal withholding, net pay — and see which match Ledgr's and, where one doesn't, the likely reason: a deduction taxed differently than on the stub (named), a taxable benefit Ledgr doesn't have, or the W-4. Social Security is skipped once the year's pay passes the wage base. Nothing is saved.

### Changed

- **Contributions taken from bonus checks are set per account.** Each payroll contribution has its own "Also taken from bonus checks" switch, in the Contribution Profile (on the account under Contributions on the Paycheck page, or Profiles → Contributions) — so a 401(k) can come out of the bonus while an HSA doesn't, and switching Contribution Profiles can change it. This replaces the two bonus switches on the Salary Profile. The Paycheck page's Bonus section lists what the bonus check takes, account by account. An account's employer match counts the bonus when that account is taken from bonus checks.
- **"Bonus goes to" is part of the Salary Profile** (per job), like the extra-paycheck choice — so it follows the active Salary Profile, and anyone who can edit profiles can set it (it was admin-only).
- **One salary editor:** Profiles → Salary shows each job with the Paycheck page's own sections — Pay schedule, Withholding, Bonus, Other pay, Extra paycheck — and both save the same way. The table above keeps salary, bonus and total.
- **Budget columns are spending levels.** Every column uses the active Salary and Contribution profiles; a column no longer has profiles of its own (the What-If tab's "columns with their own profiles" note is gone).
- **Plan names are unique.**
- **A simpler header:** "Profiles [Manage ▾]" opens one panel with the active profile of each kind, your Plans and "Edit profiles →" (it shows the Plan's name when the active profiles match one), and "View [Projected | Year-end | YTD]" is labelled — two controls instead of six.
- **What the savings rate counts is set next to it.** "Employer match" and "Portfolio" are small on/off chips on the savings-rate line of the Contributions page and the Dashboard's checkup card, showing their state — they used to sit with the page's filters and looked like they changed the whole page. The Contributions page's profile picker is labelled and marks the active profile.
- **Portfolio:** Holding history collapses like Snapshot History and Account & Contribution Settings; links to it open it.
- **Plainer words:** the year-by-year changes on the Retirement projection are "Changes by year", Savings' one-month amounts are "Month changes", the extra paycheck's are "Specific months", and Retirement's own spending amount is a "Set amount" (no more "override").

### Fixed

- **Holding history follows each part of an account the institution reports per part.** The joint IRA's daily holdings were pooled into one mix nobody holds (e.g. 65% one person's 2055 fund / 35% the other's 2060). Now each person's Roth and Traditional part has its own history, you enter old statements per part, and the "Your mix, in index funds" benchmark combines the parts by their snapshot balances. Accounts whose parts share one feed, like a 401(k), are unchanged.
- **Plan salaries are back.** v0.8.9 stopped reading the salaries an older Plan carried. Upgrading turns each such Plan's salaries into a Salary Profile of its own ("‹Plan› salary") and the Plan uses it.
- Two quick edits on the Paycheck page could save over each other; each edit now saves only the field it changes.
- **Relocation** compared contributions on base salary only. It now counts what the bonus check takes for accounts taken from bonus checks, and figures the employer match the same way as the Contributions page.

### Upgrading

- The upgrade converts your data: each person's "Bonus goes to" choice into their Salary Profile entries; the Salary Profile bonus switches into each payroll account's "Also taken from bonus checks" in every Contribution Profile (each follows the Salary Profile its Plans use it with, else the active one; where Salary Profiles disagreed, the upgrade log says which it used); duplicate Plan names get a number. It then removes what v0.8.10 no longer uses (Plans' stored salaries, Budget columns' own profiles). Going back to v0.8.9 afterwards needs the backup taken before the upgrade — restore it together with the v0.8.9 image.
- Holding history periods entered before this version are whole-account. On an account now kept per part, each shows under the account as needing a part — move it to the right part or delete it; it isn't counted until then.

---

## [0.8.9] - 2026-10-20

### Changed

- **Profiles and Plans:** each profile is its own world, and the active one of each kind is what every page uses. The header now has a picker for each — Salary, Contributions, Budget and (new) Retirement — plus a **Plan** menu. A Plan is a saved set of profiles, one of each kind: applying it makes them the active profiles for everyone in the household (it asks first), and the header shows the Plan whose profiles you're using, or "None (unsaved mix)" after you change a picker — with "Update ‹Plan›" and "Save as a new Plan". There's no "Main Plan" or browser-only Plan any more, and Plans no longer carry salaries of their own.
- **Profiles page (Planning → Profiles):** Salary, Contribution, Savings and Retirement profiles, the What-If sandbox, and **Plans** — which puts up to three Plans side by side (their profiles, take-home pay, budget spending, what's left, sustainable withdrawal at retirement, how long the money lasts). These used to be tabs on the Budget page; old links still land on the right tab. The Budget page is now the budget itself.
- **Paycheck page:** shows and edits the active profiles (the page's own Salary/Contribution pickers are gone). Unlocked, each section says where its edits save ("Saves to Salary Profile '…'"); setup like employer, deduction names and tax treatment is admin-only, and without permission to edit profiles the figures are view-only instead of saving nowhere. Laid out as two balanced columns with every amount in one column; the bonus can now be set up here even before there is one; a deduction that's both before and after tax reads "401k (Traditional)" / "401k (Roth)"; the extra paycheck links to where its split is set up in Savings.
- **Retirement and Roth & conversions:** the profile picker switches your active Retirement profile. **Savings:** Pull In New Pay / Update % use the active budget profile (the separate picker is gone).
- **Names:** Taxes this year, Retirement taxes (was Tax Buckets), Roth & conversions (was Tax Optimization), What-If (was Budget Scenarios), "target mix today" (was current glide path). Contributions moved under Cash Flow; Holding history moved to Portfolio. Old names still work in Quick search.
- **View toggle** reads Projected / Year-end estimate / Year to date everywhere; Living Costs and the Taxes page say when they always show the full year.
- **Edit lock** says "View only — unlock to edit" or "Editing" instead of a bare padlock. Switches, choice buttons and editable figures look the same across pages.

### Fixed

- Directions to Settings and Portfolio ("Settings → Integrations", the IRS limits milestone step, and others) are now links that open the right tab or section.
- A Budget profile used by a Plan can no longer be deleted (it would have left the Plan incomplete), matching the other profile kinds.
- The extra-paycheck choice on the Paycheck page could save to a different Salary Profile than the one shown.
- Disabled switches lost their layout.

---

## [0.8.8] - 2026-10-19

### Added

- **Taxes page (Planning → Taxes):** this year's household tax line by line — income, pre-tax money, AGI, taxable income, federal tax, Social Security, Medicare, effective and marginal rates, what's been withheld so far — with its notes (e.g. Additional Medicare owed at filing), and the Roth IRA check below.
- **Roth IRA MAGI and direct-vs-backdoor** (Taxes page; the Household Income card shows one line — MAGI and the verdict in a few words): your Roth IRA MAGI — salary + bonus, less pre-tax payroll money and HSA money paid outside payroll, plus taxable investment income (dividends and interest in taxable accounts: this year so far plus last year's rest of the year, or annualized where an account's history is shorter). It compares that with the year's phase-out range and says "direct contribution OK" only with a safety margin below it (by default the range's own width; admins can change it on the Taxes page), "too close to call" with each person's allowed amount inside the margin or range, or "use the backdoor" above it. When a conversion is on the table, it warns about pre-tax IRA money that would make it mostly taxable (pro-rata). It names what it can't see (bank interest, sold investments, accounts without a feed). A tiny leftover pre-tax balance (under 1% of the IRA limit) doesn't trigger the warning. Needs the Portfolio permission; otherwise you see AGI from wages.
- **Recommendations:** a Roth IRA item (backdoor or too close to call) and a pro-rata item per person with pre-tax IRA money, both pressing from October through year-end; for last year's taxes, only the Roth item until the filing deadline.
- **Recommendations — uninvested cash:** an account holding noticeably more cash than your current glide path's cash target (outside the same 5/25 band rebalancing uses) shows "about $X to invest"; HSAs are judged against a cash buffer instead — by default the year's HDHP minimum deductible for your coverage, editable by admins under the HSA in "What you hold now". Needs a current glide path and the Portfolio permission; a traditional IRA is skipped while a backdoor Roth is the plan.
- **Recommendations — funds:** tax-loss harvesting (positions in taxable accounts worth at least 5% less than the average cost your institution reports, with the wash-sale caveat), and a cheaper equivalent for a single-class fund in an IRA or taxable account whose fee is well above the low-cost line — naming an index fund for that class and the yearly saving down to that line. Workplace-plan and HSA menus are left alone.
- **Live Balance — recent change:** the change over the last 1 and 7 days (30 and 90 days appear once the stored daily balances reach back that far), for the household and each linked account, with the date it's measured from. It's the raw balance change, so it includes deposits and withdrawals. Needs the Portfolio permission.
- **Holding history (Benchmarks):** what each account held over time. Periods from your daily SimpleFIN holdings fill in on their own (a new period starts when the set of funds changes); for the years before your feed started, or an account with no feed, enter periods yourself — dates, funds and percentages — adding a fund by ticker (checked against SEC's fund list) or, for a workplace plan's own fund, by name with its fee and mix. An account with entered history can't be deleted (deactivate it instead).
- **"Your mix, in index funds" (Benchmarks comparison):** your own funds' mix over time, from your holding history, priced with a plain index fund for each asset class and run through the same deposits and withdrawals as the other benchmarks — what the same choices would have earned in index funds. It starts at the first full year your history covers and says how much money it had to leave out (funds with no known mix). No ahead/behind verdict yet.
- **Removed: the old per-snapshot holdings entry** ("Accounts SimpleFIN doesn't report holdings for" on Benchmarks) and its table. Holding history replaces it — enter periods for an account with no feed there. Any rows it held are kept only in the automatic pre-upgrade backup (restoring that backup skips them).

### Changed

- **Paycheck matches your pay stub's lines:** each deduction now says how your stub lists it — _Before-tax (Section 125)_ for health/dental/vision/payroll HSA, _Before-tax (retirement)_ for a traditional 401(k), or _After-tax_ (Roth 401(k), disability, life insurance, dues) — and you can change it right on the pay stub. New **Other Pay & Taxable Benefits** section: extra pay on every check, or a taxable benefit that's never paid (e.g. group life insurance over $50k — "imputed income"), which raises your taxes but not your take-home. Its amount per check is saved with your salary in the Salary Profile. The annual tax, AGI and Roth IRA MAGI include it. The What-If tab's added deductions take the same choices.

- **Reference data:** the IRS Roth IRA income phase-out ranges, the Additional Medicare Tax thresholds you owe on (separate from the $200k your employer withholds at) and HDHP minimum deductibles for 2025 and 2026 are added to your tax data — you can edit them in Settings like the other IRS limits.

### Fixed

- **Paycheck FICA:** HSA money taken from your paycheck no longer counts as Social Security and Medicare wages (it goes in pre-tax for both under your employer's cafeteria plan), up to the HSA limit for your coverage and age less your employer's contribution. 401(k) deferrals still count, as the IRS requires.
- **Social Security over the wage base:** when your pay for the year passes the Social Security wage base, each check now shows the year's Social Security averaged over your checks, so a check × the number of checks matches your real take-home for the year. The year schedule still shows when it stops.
- **Bonus FICA:** the room left under the Social Security wage base is now based on your regular checks' FICA wages, and HSA money the bonus check takes is FICA-exempt within your remaining HSA room.
- **Annual tax includes your bonus:** the projected and year-end taxes (and the wage AGI under MAGI) were figured on salary alone. They now use household annual income — salary plus your bonus (the set amount if you've entered one, otherwise the formula) — with the money that comes out of the bonus check before tax.
- **Household Income card and Living Costs** now use the same household annual income as the taxes: salary plus the bonus you've set (or the formula if you haven't), in every view. When your set bonus differs from the formula, the formula figure is shown beside it. Living Costs' gross and net income now include the bonus, so its shares match the contributions it already counted from the bonus check. If a bonus isn't part of your budget, set "Bonus goes to: Extra spending" in that person's Bonus Estimate on the Paycheck page (like the extra-paycheck choice): Living Costs then shows its take-home as its own bar instead of counting it as unallocated.
- **Annual FICA** is now figured on FICA wages (after Section 125 deductions and payroll HSA money), Social Security capped per person, matching your paychecks.
- **Additional Medicare Tax** is now figured on your household's combined Medicare wages above your filing status's threshold (e.g. $250k married filing jointly) instead of each person's wages above $200k. The note about withheld vs owed now shows when either applies — including both of you under $200k but together over $250k — with the amount.
- **Effective tax rate** is now federal income tax ÷ AGI, the same way your tax history is figured; FICA is its own line.
- **Deductions:** a deduction can only be marked FICA-exempt if it is also pre-tax; an older row saved the other way is treated as FICA wages.
- **Tax data check (CI):** each table is now due by its own publication date in the right year (IRS/CMS by Nov 30 of the year before, HHS poverty lines by Jan 31), so the check no longer fails before the IRS has published, or asks for next year's poverty lines in October.

---

## [0.8.7] - 2026-10-13

This release is about making Ledgr's many numbers easier to act on. No database schema change; on start Ledgr adds the IRS total-additions limit (2025 and 2026) to its reference data and corrects the 2025 standard deduction if it still has the pre-OBBBA figure (an amount you changed yourself in Settings is left alone).

### Added

- **Milestones** (Insights → Milestones) — The Money Guy Show's and the Bogleheads' rules in one place, plus your own goals. Money Guy's seven wealth milestones (first $100k, Two Comma Club, liquid millionaire, financial independence…), the Financial Order of Operations ladder, the wealth formula, income-multiple checkpoints, 3/5/25 housing, a paid-off home by 60, 5/25 rebalancing bands and low cost. Each shows when you reached it (from your yearly history), when you're on pace to, and the next step. A timeline of what you've reached, "next up", and "since last year" sit at the top.
- **Your own goals and a checklist** on Milestones — any net-worth, liquid, retirement or brokerage target (optionally in today's dollars), and the things Ledgr can't see (deductibles covered, saving ahead, wills, term life, health-care directives).
- **Pick the rule where sources disagree:** Money Guy's or Fidelity's income-multiple checkpoints (the Retirement card's readiness row follows your pick), and Money Guy's 25% or r/personalfinance's 15% savings rule.
- **r/personalfinance rules:** mega backdoor Roth room (what's left of the IRS total-additions limit, if your plan allows after-tax contributions), near-term brokerage goals that belong out of stocks, and fund-by-fund expense ratios.
- **Recommendations** (Insights → Recommendations) — what to do next, ranked: anything urgent first, then by dollars a year. Grouped by your paycheck, moving money, safety, home, investing and keeping data current. Admins can snooze or dismiss one with a note on why; dismissed ones are listed at the bottom and come back if they become urgent. The dashboard Financial Checkup links to it with the count.
- **Keep data current** — stale snapshots, performance, basis and failed syncs now appear as recommendations too.
- **Quick search** — press Cmd/Ctrl-K to jump to any page by name or by what's on it ("HSA limit", "FI").
- **A plain-words summary** at the top of the Contributions page: your savings rate, the dollars behind it, and the next step.
- **Current glide path** (Benchmarks → Your mix vs your target) — your own target mix by age for what you hold today, separate from the retirement simulation's glide path, so the real portfolio can be held more conservatively on purpose. Your mix, rebalancing and recommendations compare against it once set.
- **Glide path chart** on Benchmarks: your target mix by age, with Vanguard's target-date stock share (shifted to your retirement age) to compare against.
- **Rebalancing says what to move**, in dollars: "Move about $X out of US Equities — $Y into US Bonds, $Z into TIPS", bringing every asset class back to target once any is outside its band.

### Changed

- **Sidebar:** a new **Insights** group (Recommendations, Milestones, Benchmarks, Contributions); Analysis is now **Planning** (Retirement, Tax Buckets, Tax Optimization, Relocation, Budget Scenarios).
- **Wealth score tiers** follow The Millionaire Next Door: Under Accumulator at half the expected net worth or less (it was anything under 1×), Average in between, Prodigious at 2×. The formula now uses gross pay rather than AGI, so heavy savers aren't flattered. Past years' scores and tiers update too.
- **Financial Checkup:** Employer Match is green only when you get the full match; the debt row now judges high-interest debt (paying the mortgage ahead is a later step); FI Progress shows your pace from the retirement projection.
- **Projected FI year** grows your FI number with inflation and counts cash, so it's no longer early; the Net Worth page reads it straight from the projection.
- **Savings rates** are shown and judged to whole percents — 24.9% shows (and counts) as 25%.
- **A joint family HSA** now shows its IRS limit on the Contributions page and card.
- **Your mix, costs and rebalancing count only SimpleFIN accounts linked to a Ledgr account**, so a duplicate or old connection no longer counts the same money twice; unlinked ones are listed as not counted.
- **Small asset classes** (a 1–2% cash target) are no longer flagged for being a fraction of a point off.
- **TIPS are purple and international bonds rose** in mixes and charts (were lime and teal), so neither is mistaken for US bonds or cash — including by colorblind readers.
- **Removed the year-by-year withdrawal-rate override** (it was already hidden from the override picker). No withdrawal strategy reads it, so it never changed the plan. Your initial withdrawal rate in the retirement settings is unchanged and still sets first-year spending for rate-based plans.

### Fixed

- **Coast FIRE no longer says "unreachable" for a plan that's on track** when no retirement budget is set — a one-cent rounding difference failed every age it tried.
- **2025 standard deduction** is now OBBBA's $31,500 married / $15,750 single / $23,625 head of household (was the pre-law $30,000 / $15,000 / $22,500) for 2025 tax figures. 2025 paycheck withholding still follows the IRS 2025 withholding tables, which were never updated.
- **Relocation with a move year** no longer understates the nest egg. The years after the move restarted at today's salary and today's prices, and the move year itself saved nothing; the move is now part of one projection from today. "Earliest you could move" uses the same calculation (and the portfolio it says you need is the balance going into that year, not the end of it), relocation expenses carry the same inflation as the rest of the projection, and they no longer replace your retirement budget in the first retirement year.

---

## [0.8.6] - 2026-10-13

Includes a database update that runs automatically on start; Ledgr saves a backup of your data first. Restoring a backup from an older version still works (pending-rollover rows from older backups are left out — that feature no longer exists).

### Added

- **Include-portfolio switch for the savings rate**, next to include-match. Both switches are now shared: flip either one anywhere and every savings rate and contribution total follows — Financial Checkup, the Contributions page and card, the Paycheck contribution snapshot, the Retirement card and the projection's Rate column. Admins' choice is saved for the household; viewers' stays in their browser.
- **Household time zone** (Settings → General → Household). The server now works out "today" — year-end snapshots, paycheck and budget dates, daily syncs — in your household's time zone instead of UTC, so dates near midnight land on the right day. An admin's browser fills it in on first visit.
- **Contributions from bonus check** — one switch in the Salary Profile replaces the two that said the same thing ("401(k) on bonus" and "Bonus counts toward contributions").

### Changed

- **Contribution figures agree everywhere.** The paycheck, the Contributions page and card, the Retirement card and the retirement projection now use one rule for money taken from bonus checks, and one savings-rate calculation. Rates show one decimal everywhere.
- **The employer match follows bonus-check contributions** everywhere, the paycheck included.
- **A pinned bonus** (bonus override on a Salary Profile) now applies to every figure for this year — contributions, the match and the savings rate — not just the paycheck. Projections still grow the formula bonus.
- **Per-account percentages show your payroll election** ("15% of pay") instead of dollars divided by salary.
- **The Retirement card and the Retirement page's Rate column count Retirement accounts only**, matching the Retirement page's balances and the Contributions page's Retirement total.
- **The Contributions page's Year-End and YTD figures** count joint accounts for the selected view and compare year-to-date money with pay earned so far.

### Removed

- The pending-rollover tracker on the Performance page (nothing has created rollovers since the ESPP calculator was removed in 0.8.5), and server endpoints no screen used.

### Fixed

- **Bonus 401(k) money was counted twice** on the Contributions page and card when both bonus switches were on.
- **Projections for two-earner households** applied contribution rates to total pay, bonus included, regardless of the bonus setting; fixed-annual contributions were projected at twelve times their amount.
- **Deleting a savings goal hid its sub-goals.** They now become top-level goals, and the database protects the link again (it was lost in the 0.8 upgrade).
- **Editing a loan or extra payment** didn't refresh the payoff line, Debt Payoff or the net-worth mortgage balance until reload.
- **The savings add-transaction and transfer forms** could submit a different fund than the one shown when the fund list changed while the form was open.
- **The Year-End estimate** could count a bonus check that had already been paid twice.

---

## [0.8.5] - 2026-10-12

Includes a database update that runs automatically on start; Ledgr saves a backup of your data first. Restoring a backup from an older version still works.

### Added

- Investments from SimpleFIN: holdings, transactions and fund details now come in from your linked accounts. Snapshots, Performance and cost basis can be filled from them — Ledgr suggests the numbers and you confirm.
- Accounts whose institution reports only a balance get contribution estimates from your paycheck setup.
- Money moved between your own accounts is recognized as a transfer, not new savings, with a one-click "moved between my accounts" for moves only one side reports.
- A deposit can be split by hand into your part, the employer's part and Roth.
- Benchmarks: compare your mix with a target-date fund for your retirement year (the default) or a blended option. Every major fund category shows in mix vs target, accounts holding several funds add them up in the account header, and several fund categories can count toward one asset class.
- A plan fund with no public data can use a suggested stand-in fund. Ledgr previews it and recommends whether to use it or enter the details yourself.
- Portfolio shows what moved since the last snapshot (money you added vs the markets), a live daily line after the last snapshot (also on Net Worth), and each account's SimpleFIN detail. Brokerage cost basis can be suggested from the average cost your institution reports.
- Retirement shows the returns you've actually had next to the returns the plan assumes.
- Contributions shows this year's money in so far, live, with a status for each account: On pace, Latest deposit differs, No recent deposit, or Estimated. Hover a status to see the latest deposit next to what your setup puts in.
- The Year-End Estimate counts what's already in, what's on its way, and the rest of the year at today's setup.

### Changed

- The dashboard combines related cards instead of stacking them:
  - Budget & Spending shows the budget summary and what's been spent this month.
  - Taxes moved into Household Income, and mortgage payoff progress sits under Net Worth.
  - Financial Checkup's Savings Rate opens into its breakdown.
  - Retirement is a wide card with Readiness and Growth benchmarks alongside.
- The savings rate counts joint accounts. In Actual YTD it compares the money in so far with the pay earned so far, and the Traditional / Roth / After-tax / HSA lines follow the selected view and add up to their group.
- Debt Payoff's "ahead" is measured against your original loan, refinancing included, matching the payoff line under Net Worth.
- A SimpleFIN account you've left unchecked no longer counts anywhere.

### Removed

- The ESPP purchase-period calculator, the Performance page's index column, and household transaction rules.

### Fixed

- The Year-End Estimate could show more than 100% of a limit (for example an IRA at 108%) when this month's contribution had already arrived.
- Joint accounts on the Contributions card showed the full-year plan in every view.
- Restoring a backup could fail partway through.
- SimpleFIN: institution names were missing for some connections, and a "date range was capped" notice was reported as an error.
- A holding that is itself a fund could be counted as a single stock in fund breakdowns.

---

## [0.8.4] - 2026-10-10

No database changes.

### Added

- Privacy mode: hide every dollar amount with the eye button at the bottom of the sidebar — handy when screen-sharing. Amounts become a handwritten-style scribble that looks different on every page load, and your choice is remembered in this browser. Percentages, dates and values you type into fields stay visible.
- A link below the System group opens your budget app (YNAB or Actual) in a new tab. Actual has a separate "External URL" field, since its Server URL is often a private address a browser can't open. The link is hidden until one is set.
- Tiingo connection in Settings → Integrations: save a free Tiingo API key for historical index and fund prices, groundwork for comparing your portfolio against market benchmarks. The key is checked with Tiingo before it's saved and stored encrypted.

### Fixed

- Budget push and preview used a stale amount for items linked to a Contribution Profile instead of the profile's current value.
- Editing contribution accounts in the budget could lose an update when several accounts shared one Contribution Profile.
- Pages could show "too many requests" errors during normal use, including while typing in the What-If tab.
- The simulation progress bar could keep running indefinitely if a simulation never finished; it now stops after about three minutes.
- Any signed-in user could read the stored settings of connected services (including credentials) through an internal settings endpoint. It is now admin-only and never returns credentials.
- For users who can't change settings (viewers, demo mode), the dashboard kept re-sending a request to fix the active Contribution, Salary and Retirement Profile several times a second and could show a stack of "didn't save" messages. It now tries once per page load.

---

## [0.8.3] - 2026-09-07

One additive, nullable column, no data loss: `retirement_profile_people.social_security_pia` (NULL on every existing row = not opted in). The migration changes nothing on its own.

### Added

- **Social Security PIA (Primary Insurance Amount) and claiming-age comparison.** Enter your Primary Insurance Amount from your SSA statement in Retirement → Social Security, and your benefit is now adjusted for claiming early or delaying past Full Retirement Age instead of assuming a flat, unadjusted monthly amount. Once entered, a new claiming-age comparison runs your real projection at every age from 62 to 70 and shows which one leaves you with the most money at the end of your plan, excluding any age that would run out your portfolio. For married couples, spousal benefits are calculated automatically — each person gets the greater of their own benefit or a share of their spouse's, correctly adjusted for both partners' ages and reduced for years before the other spouse has claimed.

### Changed

- Renamed "Scenario" to "Plan" throughout admin and account-permission screens, matching the terminology used everywhere else in the app.
- The portfolio Snapshot Balance editor is now locked by default — click the padlock to make a correction. Account order in a snapshot no longer reshuffles.

### Fixed

- Restoring certain backups could silently corrupt a handful of internal settings values, depending on which database the backup was taken from and restored into.
- Dates near midnight could land on the wrong calendar day depending on your timezone — this affected year-end snapshots and job start/end dates used in projections, and could shift a projected year boundary by one day. A `TZ` setting is now available for self-hosters to align server-side date handling with their household's timezone (see the deploy docs).
- The Social Security claiming-age comparison and the "delay Social Security" retirement-strategy suggestion now correctly account for how delaying affects a spouse's benefit, for married households.
- The withdrawal-bracket optimizer and the Social Security claiming-age comparison now use the retirement plan you're actually viewing, instead of always using your active plan, when looking at a different saved plan.

## [0.8.2] - 2026-09-05

Three additive columns, no data loss: `retirement_settings.withdrawal_routing_mode` (NOT NULL, defaults every existing row to `bracket_filling` — everyone's actual behavior today) plus nullable `withdrawal_order` and `withdrawal_splits` (NULL on every existing row = "use the built-in default"). The migration changes nothing on its own.

### Added

- **Tax Optimization page** (Analysis → Tax Optimization). Decision tools for the tax side of a retirement plan, all running the same deterministic projection engine the Retirement page uses (no separate tax model). A **Roth conversion explorer** that scores every one of the household's real marginal bracket rates as a conversion ceiling — the full comparison of lifetime tax vs. Traditional money left unconverted per ceiling, with the cost-minimizing one recommended — or an explicit target-rate schedule with a before/after break-even. A **withdrawal-strategy comparison** (traditional-first vs. brokerage-first vs. Bracket Filling, plus your actual current plan, side by side on lifetime tax). An **IRMAA cliff alert** for the years a Medicare-premium surcharge is paid or a conversion is capped to stay under one. Assumptions are edited via the same Retirement Profile controls the Retirement page uses — a change there saves to the profile and these tools recompute.
- **Withdrawal Routing is now a saved profile setting**, next to Discretionary Withdrawal Order in Taxes in Retirement — Bracket Filling (the tax-optimized default), Waterfall, or Percentage. Previously this only existed as a per-session toggle on the Retirement page that reset on every reload and wasn't visible anywhere else; the Tax Optimization page's withdrawal-strategy comparison could name a strategy the winner with no way to find or set it on your plan. The Retirement page's Configure toggle still lets you try a different mode for one session without changing what's saved.
- The withdrawal-strategy comparison now says when a named strategy is the same as your current plan, instead of showing two rows with identical numbers and no explanation.
- **Withdrawal order and percentage splits are now saved profile defaults too**, edited in Taxes in Retirement below Withdrawal Routing. The account draw order (which Traditional account Bracket Filling fills first; the full sequence Waterfall drains in) and the per-account splits Percentage mode uses were previously per-session only on the Retirement page and reset on reload — a household whose real choice was "Waterfall, brokerage first" had no way to make it stick. The Retirement page's Configure toggle still customizes them for one session without changing what's saved.
- **IRMAA-capped Roth conversions are now visible.** When IRMAA awareness is on, the engine caps a year's Roth conversion at the next Medicare-premium threshold; that used to leave no trace. The Tax Optimization page's IRMAA alert now counts those years and the advisor report adds a note ("N years had Roth conversions capped for IRMAA"). No change to any projected figure.
- **Fix a wrong balance in the latest portfolio snapshot.** Expand the newest snapshot in Snapshot History and click any balance to correct it. On save, that year's performance figures are re-derived and the corrected balances are queued for a resync to YNAB/Actual (see the Changed note below — the resync replaces this snapshot's prior entries, so there's nothing to reconcile). Latest snapshot only; a snapshot in a finalized year is left alone. Saving a snapshot for a date that already has one now shows a clear message instead of a raw error.
- **Save-draft on a new snapshot.** The New Snapshot form now autosaves to your browser as you go, so a half-finished snapshot survives a closed tab. Reopen it and a "Resume / Discard" prompt appears; Resume merges your entries onto the current account list. One draft per date, per browser.

### Fixed

- **Withdrawal-strategy comparison, Monte Carlo, and stress tests ignored several real household settings.** The strategy comparison (and the Monte Carlo run behind it) and the stress test each built their own decumulation config instead of using the same resolver every other projection surface uses — so a household with automatic QCD maximization, RMD smoothing, `rmdExcessHandling: "spend"`, brokerage-first discretionary withdrawal order, or a customized withdrawal order/splits got those settings silently reset to the engine's defaults for these three views only, while the Retirement page and Tax Optimization correctly reflected them. Also fixed a related caching bug: the strategy comparison's cache key omitted the household's tax settings and Withdrawal Routing mode entirely, so changing either did not invalidate a previously-cached comparison — it could keep serving a stale result computed under the old setting.
- **Contribution Profile data loss from the Paycheck page.** Editing a contribution or deduction value on the Paycheck page (in profile mode) rebuilt the profile's entire `contributionActiveFields` blob from a client-side query snapshot and wrote the whole thing back. If that snapshot was stale — e.g. right after a profile rename, which invalidates the query — the write silently wiped every account and deduction entry the snapshot didn't have, leaving the profile "Incomplete" with everything falling back to no value. The Paycheck page now uses the same field-level, server-side, transactional patch procedures (`setAccountActiveFields` / `setDeductionActiveFields`) the Contribution Profile Manager already moved to — it was the last caller still doing the full-blob rewrite.

### Changed

- **Portfolio snapshot budget-app sync is now an explicit button.** After you edit a snapshot balance (or add a new snapshot), the pending push to YNAB/Actual is triggered by a solid **Sync to {service}** button — in an amber action bar on the expanded snapshot row and in the page-level banner — instead of firing implicitly when you collapsed the row (which was easy to miss). A collapsed snapshot with unpushed edits now shows an amber "unsynced" badge next to its date. Nothing is pushed to your budget app until you click Sync.
- **One consistent way to rename a profile.** Budget, Contribution, Salary, and Retirement profiles are all renamed the same way now: click the profile's name in the list to edit it inline. Previously three of the four had a faint hover-only "rename" button in the list while two had a separate "Name" field in the editor pane — and Salary had no list-level rename at all. The Savings tab still has no rename (its rail reuses Budget profiles — rename them from the Budget → Profiles tab).
- **Decluttered the profile-list row.** The active profile's row (especially when it's API-synced) no longer crams the name, an ACTIVE pill, a long "⇄ ACTUAL → Standard" pill, and the clone/activate/delete controls onto one narrow line. The name now takes the space it needs and truncates; the sync indicator moved to the quieter detail line below; row controls reveal on hover/focus and wrap out of the way on the narrow rail.

## [0.8.1] - 2026-09-03

Accessibility, print, and internal-quality pass. No schema changes, no migration — a plain code release.

### Accessibility

- **Value cells that signal a number's sign with red/green** now pair the color with a non-color cue everywhere. Signed-value colors are centralized (`gainLossTextColor` / `overUnderTextColor`), the portfolio snapshot delta cells gained a ▲/▼ glyph and a screen-reader-only "increase/decrease from previous snapshot" label, and the budget diff cells keep their existing "over"/"under" text.
- **Keyboard focus is visible** on the nine transparent inline-editing inputs in the performance and portfolio editors that previously suppressed the focus outline with no replacement — now a `focus-visible` ring (keyboard only, not on mouse click).
- **Progress bars are exposed to screen readers** — the shared `ProgressBar` and the expenses budget-vs-actual bar now carry `role="progressbar"` with a name and value (previously a bare `<div>` with no semantics).
- **Chart line contrast** — the net-worth, portfolio-balance, simulation-median and total-withdrawal lines are now theme-aware so they clear the WCAG 1.4.11 3:1 minimum against the dark card background.

### Print

- Printing in dark mode no longer produces a dark, toner-heavy page — print forces a light color scheme.
- Amortization-schedule and net-worth-history table rows no longer split across a page break.

### Settings

- **IRS limit growth rate is now editable** (Settings → Reference Data → Return Rates). The projection engine grows IRS contribution limits by this rate each future year; it was previously a fixed, invisible 2%.

### Under the hood

- **Dual-DB parity test suite** (`tests/db/transforms-parity.test.ts`) — guards the Postgres-string vs SQLite-number boundary on every helper that reads a `decimal` column, a bug class that is invisible in CI (SQLite-only) and surfaces only in production.
- `prettier-plugin-tailwindcss` — Tailwind class order is now sorted and enforced on every commit.
- Recharts animation-disable is explicit on all chart components (was relying on a global reduced-motion CSS fallback).
- `performance/` page converted to the server-shell prefetch pattern (`page.tsx` + `performance-content.tsx`), matching `brokerage/` and `contributions/` — first paint now hydrates with data and persisted column state instead of snapping.
- **Batched budget-amount saves are now atomic** — a grid paste (and the add/remove-column and reorder operations) either lands whole or not at all, and a paste cell that can't be saved is now surfaced with a toast (and a failed save no longer fails silently to the console).
- **Failed-save toasts are now readable** — the app-wide mutation-error toast maps error codes (permission denied, not found, conflict, server error) to plain sentences and shows the first field issue for input-validation failures, instead of dumping a raw Zod/tRPC/database error string. Every router's user-facing `throw`s were converted to typed errors so their actionable messages survive the mapping; genuine internal invariants still show the generic line and are logged.
- Recharts is code-split out of the `analytics` and `upkeep/utilities` page chunks; four static page wrappers dropped an unnecessary `"use client"`.
- A failed optimistic mutation (essential-flag toggles, reorders) no longer shows two toasts; the app-wide handler is now the single source. Shared `RouterOutputs` type on `lib/trpc.ts` replaces a hand-copied result struct.
- Engine audit (R48) for calculations/assumptions with no UI or report surface — the IRS-limit-growth-rate finding is fixed above; the Print Advisor Report now also states an assumed annual brokerage-contribution increase when one is set; two smaller findings triaged to the backlog; none change projection math.

## [0.8.0] - 2026-09-03

> Rollup of everything since v0.7.0. For patch-level detail, see the v0.7.x entries below.

### Upgrading from v0.7.x

Pull the new image and restart — your database upgrades automatically. v0.8.0 squashes all v0.7.x migrations into a single baseline; the migration runner detects the v0.7 schema, writes a pre-upgrade backup, and re-applies the squashed schema in place with no manual steps and no data loss. There are no schema changes versus v0.7.11 — the squash is purely housekeeping.

### Profiles & Plans

- **Salary Profiles own the full pay picture.** Each profile now controls salary, bonus percentage and multiplier, pay schedule, W-4 withholding, and where a biweekly month's extra paycheck goes — everything that conceptually varies with a job change. Profiles are ordinary renamable, deletable rows (no more synthetic "default"), and salary/bonus history lives on the Historical page's Year-End table rather than on job records. Jobs are now pure employment structure.
- **Budget Profiles** support weighted modes with a real editor (e.g. 1 month Traveling + 11 months At Home), a Blended "typical month" column in the summary, and an annual total that includes savings. A profile can link to a Contribution Profile at creation.
- **Savings goal funding is entirely per budget profile** — no shared default a profile silently falls back to. The Savings Profiles sidebar shows Allocated and Unspent per profile, plus a live pool estimate and a "Reset all to zero" action.
- **Plans** pin which Budget Profile and Contribution Profile are active; every page respects the pinned profile consistently. "Clone to new" on Budget, Salary, and Contribution profiles. One edit-protection padlock now governs every profile editor across the Budget, Savings, and Paycheck pages, and the active / Plan-pinned / just-viewing states share one consistent look everywhere.
- A **"What-If" tab** on the Budget page — a sandbox to try a different salary, bonus, deductions, contribution accounts, and budget amounts together without disturbing your real data.

### Retirement projection engine

- **Roth-conversion RMD smoothing** — an opt-in setting that sizes conversions before RMD age to shrink future Required Minimum Distributions, with the multi-person household share calculated correctly.
- **Qualified Charitable Distributions** are modeled against each year's RMD (met / shortfall status in the tooltip) and are no longer capped at the RMD amount — a real QCD can legally exceed it, up to the annual per-person limit.
- **Age-65+ deductions** — the IRC §63(f) additional standard deduction and the temporary OBBBA senior deduction (2025-2028) are both applied per qualifying spouse per year, with the fixed OBBBA amount correctly left un-inflated.
- **Every inflation-indexed federal tax threshold now grows forward** in projections — ordinary brackets, standard deduction, LTCG brackets, IRMAA, and the ACA subsidy cliff — instead of being held flat in nominal dollars.
- **Multi-year Roth-bracket-target optimizer** for Bracket Filling mode — searches for the tax-bracket target with the best lifetime outcome and offers one-click Apply.
- **Bracket Filling vs. Waterfall** withdrawal routing both honor your configured account order; a "Discretionary withdrawal order" setting (Roth first vs. Brokerage first) with an ACA/IRMAA warning when the choice matters; the bracket-ceiling figure now shows in both modes.
- **Early-withdrawal-penalty handling** — projections no longer take penalized money even to cover a shortfall, with a per-account setting to explicitly allow the penalty on one account as a genuine last resort. Rule-of-55 and pre-59½ rules are modeled throughout.
- **Per-person raise rates**, per-person Social Security, and owner-aware account matching so two household members with an identically-named account (e.g. both "Long Term Brokerage") aren't credited to the wrong person.
- Tracked Roth basis with a bulk "Update Basis" entry screen; a "Rate-Seeded" scenario; a "Simple" tax mode alongside the per-account-aware "Advanced" mode; and simulation results that persist server-side across sessions and devices (standard and Coast FIRE).

### Retirement Profiles

- Save, name, and **duplicate whole sets of retirement assumptions** to compare plans side by side. Each profile can pin itself to a specific tax year's tables so an old projection reproduces exactly. Duplication now copies each household member's own values rather than the primary person's.

### Retirement reporting & UI

- **Print Advisor Report** — a purpose-built multi-page document (executive summary, Monte Carlo risk analysis, withdrawal-strategy narrative, ACA/IRMAA watchlist, action items, condensed year-by-year table), plus a plain "Print Chart & Table" export that no longer clips rows or columns.
- **"Why was this account used?" explanations** on the projection table and chart, the real lifetime-cost math behind a bracket-target choice, a **Lifetime Tax Paid** card, an editable Bracket Ceiling on the Assumptions band, projection-chart lines for portfolio withdrawal and Social Security income, a "breached floor" line on the Yearly Income Stability chart, Coast FIRE custom-age checks with real dollar shortfalls, and MAGI on the Household Income tile.

### Budget-provider sync

- **Per-service category links** — a household connected to both YNAB and Actual no longer loses one service's link when it links the other.
- **SimpleFIN Bridge** integration — a read-only daily balance pulse per linked account.
- Actual Budget: cash balances and API-linked savings-goal balances now populate correctly, the first-sync "Invalid month format" failure is fixed, push previews show the real current amount and the right service name, and goal-target pushes report honestly.
- Portfolio snapshot pushes post as reconciled; drift detection surfaces links whose underlying category no longer exists; bulk category-name sync no longer resets an item's sync direction or "last synced" time; converting a budget item to a savings goal (or back) carries over every connected service's link.

### Tax engine & data

- **2025/2026 federal withholding brackets corrected** — the two years' tables had drifted into copies of each other (married filers priced against 2026 in both years, single/HoH against 2025 in both), plus two transcription typos. All twelve tables are now transcribed from the IRS Publication 15-T PDFs.
- Contribution limits, tax brackets, LTCG brackets, IRMAA brackets, and **Federal Poverty Level figures** are all editable from Settings with year and filing-status versioning; a new "Tax law year" control pins a retirement profile to a specific year's tables; projections and paycheck estimates degrade gracefully when next year's data is only partially entered.
- Fixed LTCG rate selection exactly at a bracket boundary, a W-4-checkbox standard-deduction offset that overstated retirement tax, and an NIIT check that reused IRMAA's two-year-lookback income.

### Sinking funds & savings

- Mark a planned transaction **"settled"** once the real spend happens, per occurrence, instead of deleting it. Extra-paycheck routing no longer destroys savings-transaction history on every save, and savings projections no longer drop planned transactions dated later in the current month or double-count a month funded directly in YNAB/Actual.

### Other fixes

- Date and "today" defaults (new snapshot/transaction dates, backup filenames, "days old" figures) now use your local time instead of UTC.
- Closed Portfolio accounts zero their balance from the next snapshot rather than carrying the last known value forward; "inactive" is now "closed" (accounts) or "not funding a target" (contributions).
- Employer match supports a flat dollar amount alongside percent-of-contribution and fixed-annual, is calculated against combined Roth+Traditional contribution for a split account, and no longer renders as a nonsensical percentage on the unlinked-contributions banner.
- Dozens of profile-resolution consistency fixes so the Budget, Savings, Paycheck, Contributions, Expenses, Net Worth, Historical, Relocation, and dashboard views all agree on which Salary/Contribution/Budget profile and which mortgage loan are in effect.

### Under the hood

- **v0.8.0 migration squash** — 40 incremental v0.7.x migrations collapsed into a single `0000_v8_initial_schema` baseline per dialect, with a `v0.7_final` era probe added to the upgrade path.
- A central `resolveTaxParams` resolver is now the single code path every tax consumer uses to pick a tax-data vintage.
- A repo-wide pass replaced review-history citations in code comments with the technical reasoning they carried, backed by a new lint guard.
- Restoring a v0.7.0-tagged backup no longer fails with "Unknown schema version" — the v0.7 baseline tag and every subsequent v0.7.x tag are now registered, from a single shared list.

---

# Before v0.8

v0.7.11 and earlier: [docs/CHANGELOG-pre-0.8.md](docs/CHANGELOG-pre-0.8.md).
