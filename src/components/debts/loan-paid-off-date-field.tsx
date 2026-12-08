/** The loan form's payoff date: when the loan was paid off, or empty while it isn't. */
import { useId } from "react";
import { FormInput } from "@/components/forms";

export function LoanPaidOffDateField<F extends { paidOffDate?: string }>({
  form,
  setForm,
}: {
  form: F;
  setForm: (f: F) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-muted mb-1 block text-xs">
        Paid Off Date
      </label>
      <FormInput
        id={id}
        type="date"
        value={form.paidOffDate ?? ""}
        onChange={(e) => setForm({ ...form, paidOffDate: e.target.value })}
      />
    </div>
  );
}
