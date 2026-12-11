/** The Manage Loans form's fields for one mortgage loan, and the form's shape. */
import { useId } from "react";
import { LoanPaidOffDateField } from "./loan-paid-off-date-field";

export type LoanForm = {
  name: string;
  isActive: boolean;
  refinancedFromId: number | null;
  principalAndInterest: string;
  pmi: string;
  insuranceAndTaxes: string;
  totalEscrow: string;
  interestRate: string;
  termYears: string;
  originalLoanAmount: string;
  firstPaymentDate: string;
  propertyValuePurchase: string;
  propertyValueEstimated: string;
  usePurchaseOrEstimated: string;
  paidOffDate?: string;
};

export const emptyLoan: LoanForm = {
  name: "",
  isActive: true,
  refinancedFromId: null,
  principalAndInterest: "",
  pmi: "0",
  insuranceAndTaxes: "0",
  totalEscrow: "0",
  interestRate: "",
  termYears: "30",
  originalLoanAmount: "",
  firstPaymentDate: "",
  propertyValuePurchase: "",
  propertyValueEstimated: "",
  usePurchaseOrEstimated: "purchase",
};

export function LoanFormFields({
  form,
  setForm,
  allLoans,
  editId,
}: {
  form: LoanForm;
  setForm: (f: LoanForm) => void;
  allLoans: { id: number; name: string }[];
  editId?: number;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      <div>
        <label htmlFor={`${id}-name`} className="text-muted mb-1 block text-xs">
          Loan Name
        </label>
        <input
          id={`${id}-name`}
          type="text"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. Primary 30yr"
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label htmlFor={`${id}-rate`} className="text-muted mb-1 block text-xs">
          Interest Rate (decimal, e.g. 0.065)
        </label>
        <input
          id={`${id}-rate`}
          type="text"
          value={form.interestRate}
          onChange={(e) => setForm({ ...form, interestRate: e.target.value })}
          placeholder="0.065"
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label htmlFor={`${id}-term`} className="text-muted mb-1 block text-xs">
          Term (years)
        </label>
        <input
          id={`${id}-term`}
          type="number"
          value={form.termYears}
          onChange={(e) => setForm({ ...form, termYears: e.target.value })}
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-amount`}
          className="text-muted mb-1 block text-xs"
        >
          Original Loan Amount
        </label>
        <input
          id={`${id}-amount`}
          type="text"
          value={form.originalLoanAmount}
          onChange={(e) =>
            setForm({ ...form, originalLoanAmount: e.target.value })
          }
          placeholder="280000"
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label htmlFor={`${id}-pi`} className="text-muted mb-1 block text-xs">
          Monthly P&I
        </label>
        <input
          id={`${id}-pi`}
          type="text"
          value={form.principalAndInterest}
          onChange={(e) =>
            setForm({ ...form, principalAndInterest: e.target.value })
          }
          placeholder="1500.00"
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-first-payment`}
          className="text-muted mb-1 block text-xs"
        >
          First Payment Date
        </label>
        <input
          id={`${id}-first-payment`}
          type="date"
          value={form.firstPaymentDate}
          onChange={(e) =>
            setForm({ ...form, firstPaymentDate: e.target.value })
          }
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label htmlFor={`${id}-pmi`} className="text-muted mb-1 block text-xs">
          PMI
        </label>
        <input
          id={`${id}-pmi`}
          type="text"
          value={form.pmi}
          onChange={(e) => setForm({ ...form, pmi: e.target.value })}
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-insurance`}
          className="text-muted mb-1 block text-xs"
        >
          Insurance & Taxes
        </label>
        <input
          id={`${id}-insurance`}
          type="text"
          value={form.insuranceAndTaxes}
          onChange={(e) =>
            setForm({ ...form, insuranceAndTaxes: e.target.value })
          }
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-escrow`}
          className="text-muted mb-1 block text-xs"
        >
          Total Escrow
        </label>
        <input
          id={`${id}-escrow`}
          type="text"
          value={form.totalEscrow}
          onChange={(e) => setForm({ ...form, totalEscrow: e.target.value })}
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-purchase`}
          className="text-muted mb-1 block text-xs"
        >
          Purchase Value
        </label>
        <input
          id={`${id}-purchase`}
          type="text"
          value={form.propertyValuePurchase}
          onChange={(e) =>
            setForm({ ...form, propertyValuePurchase: e.target.value })
          }
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-estimated`}
          className="text-muted mb-1 block text-xs"
        >
          Estimated Value
        </label>
        <input
          id={`${id}-estimated`}
          type="text"
          value={form.propertyValueEstimated}
          onChange={(e) =>
            setForm({ ...form, propertyValueEstimated: e.target.value })
          }
          className="w-full rounded border px-2 py-1"
        />
      </div>
      <div>
        <label
          htmlFor={`${id}-refinanced-from`}
          className="text-muted mb-1 block text-xs"
        >
          Refinanced From
        </label>
        <select
          id={`${id}-refinanced-from`}
          value={form.refinancedFromId ?? ""}
          onChange={(e) =>
            setForm({
              ...form,
              refinancedFromId: e.target.value ? Number(e.target.value) : null,
            })
          }
          className="w-full rounded border px-2 py-1"
        >
          <option value="">None (original loan)</option>
          {allLoans
            .filter((l) => l.id !== editId)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
        </select>
      </div>
      <div className="flex items-end">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            className="rounded"
          />
          Active
        </label>
      </div>
      <LoanPaidOffDateField form={form} setForm={setForm} />
    </div>
  );
}
