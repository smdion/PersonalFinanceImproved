"use client";

/**
 * PushPreviewModal binding for "Push to YNAB"; the parent owns the items and
 * the syncToApi mutation.
 */

import { budgetApiServiceLabel } from "@/lib/config/display-labels";
import {
  PushPreviewModal,
  type PushPreviewItem,
} from "@/components/ui/push-preview-modal";

type Props = {
  items: PushPreviewItem[] | null; // null: loading
  activeColumnLabel: string | null; // null: loading, or a profile with no column
  apiService: string | null | undefined;
  isPending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function BudgetPushYnabModal({
  items,
  activeColumnLabel,
  apiService,
  isPending,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <PushPreviewModal
      title={`Push ${activeColumnLabel === null ? "" : `"${activeColumnLabel}" `}budget amounts to ${budgetApiServiceLabel(apiService)}`}
      items={items}
      destinationLabel={budgetApiServiceLabel(apiService)}
      onConfirm={onConfirm}
      onCancel={onCancel}
      isPending={isPending}
    />
  );
}
