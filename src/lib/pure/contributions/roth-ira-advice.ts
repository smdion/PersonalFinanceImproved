import type { RothIraView } from "@/lib/pure/contributions/roth-ira";
import type { RothIraStep } from "@/lib/config/enum-values";
import { formatCurrency } from "@/lib/utils/format";
import { formatList } from "@/lib/utils/format-list";

type RothIraAction = { step: RothIraStep; text: string };
type RothIraAdvice = {
  summary: string;
  action: RothIraAction | null;
  detail: string | null;
};

const ask = (step: RothIraStep, text: string): RothIraAction => ({
  step,
  text,
});

/**
 * The verdict as each person's contribution route, worded once: `action` the step asked and
 * its line (null when nothing to do), `detail` the how or fallback, `whenAllowed` when the
 * year's money is allowed.
 */
export function rothIraAdvice(
  view: RothIraView,
  whenAllowed: string,
): RothIraAdvice | null {
  const j = view.judgement;
  if (!j) return null;
  const direct = view.routes.filter((r) => r.route === "direct");
  const backdoor = view.routes.filter((r) => r.route === "backdoor");
  const names = (rs: readonly { name: string }[]) =>
    formatList(rs.map((r) => r.name));
  const allowed = j.people
    .map((p) => `${p.name} ${formatCurrency(p.maxDirect, 0)}`)
    .join(", ");
  const switchTo = (route: string) =>
    `Set "Gets to the Roth" to ${route} on each Roth IRA contribution (Paycheck, or the account's contributions).`;
  const whereToSwitch = switchTo("Backdoor");
  const howBackdoor =
    "Backdoor: a non-deductible traditional IRA contribution, then converted to Roth.";
  // Pre-tax IRA money makes its owner's backdoor conversion mostly taxable, so the
  // backdoor is no way around the income limit for them.
  const proRataTaxed = (p: { personId: number }) =>
    view.proRata.some((r) => r.personId === p.personId);
  const proRataNote =
    "Pre-tax IRA money makes a backdoor conversion mostly taxable (pro-rata rule).";
  const stayingDirect = `Allowed today: ${allowed}; check once the year's income is final and recharacterize anything over.`;
  // A backdoor user with pre-tax IRA money goes direct; a deposit already made for the
  // backdoor reaches the Roth by recharacterizing it, not by a taxable conversion.
  const depositNote = (taxed: typeof backdoor) => {
    const deposited = view.pendingConversion.filter((p) =>
      taxed.some((t) => t.personId === p.personId),
    );
    return deposited.length
      ? `Don't convert this year's traditional IRA deposit (${names(deposited)}): recharacterize it as a Roth IRA contribution. `
      : "";
  };
  const toDirect = (taxed: typeof backdoor, lead: string, then: string) => ({
    summary: `${lead}, and pre-tax IRA money makes ${names(taxed)}'s backdoor mostly taxable: contribute directly.`,
    action: ask(
      "switchToDirect",
      `Switch ${names(taxed)} to direct Roth IRA contributions — the backdoor is mostly taxable`,
    ),
    detail: `${switchTo("Direct")} ${depositNote(taxed)}${then} ${proRataNote}`,
  });
  // How far income sits from the phase-out — the reason in one phrase.
  const where =
    j.verdict === "backdoor"
      ? "income is over the Roth IRA limit"
      : j.distanceToStart > 0
        ? `income is within ${formatCurrency(j.distanceToStart, 0)} of the Roth IRA limit`
        : "income is inside the Roth IRA phase-out";

  if (j.verdict === "direct") {
    const taxed = backdoor.filter(proRataTaxed);
    if (taxed.length)
      return toDirect(
        taxed,
        "Direct Roth IRA contributions are OK at this income",
        `Allowed directly at this income: ${allowed}.`,
      );
    return {
      summary: backdoor.length
        ? `Direct Roth IRA contributions are OK at this income; the backdoor ${names(backdoor)} use${backdoor.length === 1 ? "s" : ""} works too.`
        : "Direct Roth IRA contribution OK.",
      action: null,
      detail: null,
    };
  }

  if (j.verdict === "backdoor") {
    if (direct.length)
      return {
        summary: `Over the limit — ${names(direct)} contribute${direct.length === 1 ? "s" : ""} directly: switch to the backdoor Roth.`,
        action: ask(
          "switchToBackdoor",
          `Switch ${names(direct)} to the backdoor Roth — ${where}`,
        ),
        detail: `${whereToSwitch} Anything already put in directly this year can be recharacterized before the filing deadline. ${howBackdoor}`,
      };
    if (backdoor.length)
      return {
        summary:
          "Over the limit — the backdoor Roth you use is the right route.",
        action: null,
        detail: null,
      };
    return {
      summary: "Over the limit — use the backdoor Roth.",
      action: ask("useBackdoor", `Use the backdoor Roth — ${where}`),
      detail: `Contributions are allowed ${whenAllowed}. ${howBackdoor}`,
    };
  }

  // Too close to call: the backdoor removes the risk only for someone without pre-tax IRA money.
  const switchable = direct.filter((r) => !proRataTaxed(r));
  const keepDirect = direct.filter(proRataTaxed);
  const backdoorTaxed = backdoor.filter(proRataTaxed);
  const otherNotes = [
    keepDirect.length ? `${names(keepDirect)}: keep direct.` : "",
    backdoorTaxed.length
      ? `${names(backdoorTaxed)}: switch to direct. ${depositNote(backdoorTaxed)}`.trim()
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (switchable.length)
    return {
      summary: `Close to the limit and ${names(switchable)} contribute${switchable.length === 1 ? "s" : ""} directly — switching to the backdoor removes the risk.`,
      action: ask(
        "switchToBackdoor",
        `Switch ${names(switchable)} to the backdoor Roth — ${where}`,
      ),
      detail: `${whereToSwitch} ${otherNotes ? `${otherNotes} ${proRataNote} ` : ""}Staying direct? ${stayingDirect} ${howBackdoor}`,
    };
  if (backdoorTaxed.length)
    return toDirect(
      backdoorTaxed,
      "Close to the limit",
      `${keepDirect.length ? `${names(keepDirect)}: keep direct. ` : ""}${stayingDirect}`,
    );
  if (keepDirect.length)
    return {
      summary: `Close to the limit and ${names(keepDirect)} contribute${keepDirect.length === 1 ? "s" : ""} directly. Pre-tax IRA money makes the backdoor mostly taxable: stay direct and check once the year's income is final.`,
      action: ask("keepDirect", `Keep ${names(keepDirect)} direct — ${where}`),
      detail: `${stayingDirect} ${proRataNote}`,
    };
  if (backdoor.length)
    return {
      summary:
        "Close to the limit — the backdoor you use works at any income; nothing to decide.",
      action: null,
      detail: null,
    };
  const blocked = j.people.filter(proRataTaxed);
  if (blocked.length === j.people.length)
    return {
      summary: `Too close to call — wait until the year's income is final (contributions are allowed ${whenAllowed}). Allowed directly at today's estimate: ${allowed}. ${proRataNote}`,
      action: ask(
        "waitForFinalIncome",
        `Wait for the year's final income — ${where}`,
      ),
      detail: `Contributions are allowed ${whenAllowed}; allowed directly today: ${allowed}. ${proRataNote}`,
    };
  return {
    summary: `Too close to call — wait until the year's income is final (contributions are allowed ${whenAllowed}), or use the backdoor, which works at any income. Allowed directly at today's estimate: ${allowed}.`,
    action: ask("useBackdoor", `Use the backdoor Roth — ${where}`),
    detail: `Or wait until the year's income is final (contributions are allowed ${whenAllowed}); allowed directly today: ${allowed}. ${blocked.length ? `Not for ${names(blocked)}: ${proRataNote} ` : ""}${howBackdoor}`,
  };
}
