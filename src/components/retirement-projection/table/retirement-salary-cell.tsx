/** A retirement year's salary cell in the projection table. */
import React from "react";
import { Tooltip } from "@/components/ui/tooltip";

export function RetirementSalaryCell() {
  return (
    <Tooltip content="No salary income during retirement" side="top">
      <td className="text-faint px-2 py-1.5 text-right">---</td>
    </Tooltip>
  );
}
