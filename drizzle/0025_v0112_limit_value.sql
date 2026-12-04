-- v0.11.2 limit value (tag 0025): contribution_limits.value widens from
-- numeric(12,6) to numeric(14,6), so a limit of $1,000,000 or more stores.
-- Same scale, more digits: every saved value keeps its exact text, and a
-- replay sets the same type again. No converter.
ALTER TABLE "contribution_limits" ALTER COLUMN "value" SET DATA TYPE numeric(14, 6);
