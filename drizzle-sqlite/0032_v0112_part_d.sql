-- v0.11.2 Medicare Part D enrollment (tag 0032): whether each person is enrolled in Part D.
-- No converter: the column's default puts every saved row (and an older backup's) on Part D,
-- the IRMAA charge every earlier version made, so nothing moves on upgrade. Nothing is deleted.
ALTER TABLE `people` ADD `medicare_part_d` integer DEFAULT true NOT NULL;