/**
 * Profiles page: Salary, Contribution, Savings and Retirement profiles plus
 * the What-If sandbox. Shares BudgetContent's queries: the profile list comes
 * from the layout's shell prefetch, and the summary takes client selections.
 */
import { BudgetContent } from "../budget/budget-content";

export default function ProfilesPage() {
  return <BudgetContent section="profiles" />;
}
