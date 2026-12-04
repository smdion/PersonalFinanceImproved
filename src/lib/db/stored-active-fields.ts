/**
 * contribution_profiles.contribution_active_fields as read: each entry checked on its own (a newer
 * Ledgr's key read past and kept). A field this version can't read is left out of its entry, an
 * entry with nothing left to read is left out whole, and each is named; nothing is written.
 */
import { z } from "zod/v4";
import {
  contribAccountActiveFieldsSchema,
  deductionActiveFieldsSchema,
} from "@/lib/db/shapes/json-schemas";
import { readStoredShape, type StoredShapeLog } from "@/lib/db/stored-shape";
import {
  ACTIVE_FIELD_LABELS,
  amountLeftOut,
  holdsAmount,
} from "@/lib/config/active-field-labels";

export type ContributionActiveFieldsRoot = {
  contributionAccounts: Record<string, Record<string, unknown>>;
  deductions: Record<string, Record<string, unknown>>;
};
type Bucket = keyof ContributionActiveFieldsRoot;
/** Fields a write removes from an entry, so a read's left-out copy isn't put back. */
export type UnsetFields = { bucket: Bucket; id: string; fields: string[] }[];

/** What a read left out, as stored: the root, a bucket, or an entry's
 *  fields (`fields` null: the whole entry). */
export type UnreadableActiveFields = {
  root: boolean;
  buckets: Bucket[];
  entries: { bucket: Bucket; id: string; fields: string[] | null }[];
};

const SHAPES: Record<Bucket, z.ZodType> = {
  contributionAccounts: contribAccountActiveFieldsSchema,
  deductions: deductionActiveFieldsSchema,
};
const BUCKETS = ["contributionAccounts", "deductions"] as const;
const storedObject = z.record(z.string(), z.unknown());

const readLog = (
  profileId: number | undefined,
  at: string,
): StoredShapeLog => ({
  event: "contribution_active_fields_unexpected_shape",
  key: (issues) => `${profileId}|${at}|${issues.join(";")}`,
  data: (issues) => ({ profileId, at, issues }),
});

/** The top-level fields `shape` refuses in `entry`, a newer Ledgr's key
 *  read past; null when a refusal isn't one field's. */
function refusedFields(shape: z.ZodType, entry: unknown): string[] | null {
  const fields = (shape.safeParse(entry).error?.issues ?? [])
    .filter((i) => i.code !== "unrecognized_keys")
    .map((i) => i.path[0]);
  return fields.every((f) => typeof f === "string")
    ? [...new Set(fields)]
    : null;
}

/** `entry` with each field it can't read left out, and those fields; the
 *  value is null when nothing in it is left to read, or when a refusal isn't
 *  fixed by leaving out the field it names (a value without its method). */
function readEntry(
  shape: z.ZodType,
  entry: unknown,
): { value: Record<string, unknown> | null; dropped: string[] } {
  const stored = storedObject.safeParse(entry);
  if (!stored.success) return { value: null, dropped: [] };
  let value = stored.data;
  const dropped: string[] = [];
  for (let refused = refusedFields(shape, value); refused?.length !== 0;) {
    if (refused === null) return { value: null, dropped };
    const present = refused.filter((key) => Object.hasOwn(value, key));
    if (present.length === 0) return { value: null, dropped };
    value = Object.fromEntries(
      Object.entries(value).filter(([key]) => !present.includes(key)),
    );
    dropped.push(...present);
    refused = refusedFields(shape, value);
  }
  if (dropped.length === 0) return { value: stored.data, dropped };
  return { value: Object.keys(value).length > 0 ? value : null, dropped };
}

/** Both buckets, each `{}` when the profile sets nothing in it, with what
 *  the read left out in `unreadable` (each logged once per process). */
export function readContributionActiveFields(
  stored: unknown,
  profileId?: number,
): ContributionActiveFieldsRoot & { unreadable: UnreadableActiveFields } {
  const unreadable: UnreadableActiveFields = {
    root: false,
    buckets: [],
    entries: [],
  };
  const read: ContributionActiveFieldsRoot & {
    unreadable: UnreadableActiveFields;
  } = { contributionAccounts: {}, deductions: {}, unreadable };
  const root = readStoredShape(
    stored,
    storedObject,
    readLog(profileId, "root"),
  );
  if (!root.fits) {
    unreadable.root = true;
    return read;
  }
  for (const bucket of BUCKETS) {
    const held = root.value[bucket];
    if (held === undefined) continue;
    const entries = readStoredShape(
      held,
      storedObject,
      readLog(profileId, bucket),
    );
    if (!entries.fits) {
      unreadable.buckets.push(bucket);
      continue;
    }
    const kept: Record<string, Record<string, unknown>> = {};
    const before = unreadable.entries.length;
    for (const [id, entry] of Object.entries(entries.value)) {
      const { value, dropped } = readEntry(SHAPES[bucket], entry);
      if (value) kept[id] = value;
      if (value && dropped.length === 0) continue;
      const at = readLog(profileId, `${bucket}.${id}`);
      readStoredShape(entry, SHAPES[bucket], at, [], true);
      unreadable.entries.push({ bucket, id, fields: value ? dropped : null });
    }
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- every entry fit its shape, so the bucket is read as stored
    const asStored = entries.value as Record<string, Record<string, unknown>>;
    read[bucket] = unreadable.entries.length === before ? asStored : kept;
  }
  return read;
}

/** `next` with what a read of `stored` left out put back as stored: a whole
 *  entry unless `next` sets that entry, a field unless `next` sets it, a
 *  bucket unless `next` sets entries in it. A field in `next.unset` stays out. */
export function withUnreadFields(
  stored: unknown,
  next: ContributionActiveFieldsRoot & { unset?: UnsetFields },
  profileId?: number,
): ContributionActiveFieldsRoot {
  const { unreadable } = readContributionActiveFields(stored, profileId);
  const root = storedObject.safeParse(stored).data ?? {};
  const out = {
    ...root,
    contributionAccounts: { ...next.contributionAccounts },
    deductions: { ...next.deductions },
  };
  for (const bucket of unreadable.buckets)
    if (Object.keys(out[bucket]).length === 0)
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a bucket this version can't read is written back as stored
      out[bucket] = root[bucket] as Record<string, Record<string, unknown>>;
  for (const { bucket, id, fields } of unreadable.entries) {
    const asStored = storedObject.safeParse(root[bucket]).data?.[id];
    const set = out[bucket][id];
    if (fields === null) {
      if (set === undefined)
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- an entry this version can't read is written back as stored
        out[bucket][id] = asStored as Record<string, unknown>;
      continue;
    }
    const held = storedObject.safeParse(asStored).data ?? {};
    const unset = next.unset?.find((u) => u.bucket === bucket && u.id === id);
    const kept = Object.fromEntries(
      fields
        .filter((f) => f in held && !(set !== undefined && f in set))
        .filter((f) => !unset?.fields.includes(f))
        .map((f) => [f, held[f]]),
    );
    if (set !== undefined || Object.keys(kept).length > 0)
      out[bucket][id] = { ...kept, ...set };
  }
  return out;
}

/** Whether the read left out what sets a contribution account's amount (by id): the
 *  root, the bucket, the whole entry, or its value or method. */
export const contributionAmountUnreadable =
  (unreadable: UnreadableActiveFields) =>
  (accountId: number): boolean =>
    unreadable.root ||
    unreadable.buckets.includes("contributionAccounts") ||
    amountLeftOut(unreadable.entries, "contributionAccounts", accountId);

const NOUN: Record<Bucket, [one: string, many: string]> = {
  contributionAccounts: ["contribution", "contributions"],
  deductions: ["deduction", "deductions"],
};

/** The notes naming what a read of `profile` left out, each entry by its
 *  name in `names` (by id); one not there (its row is gone) is read by nothing. */
export function unreadableActiveFieldNotes(
  profile: { name: string; unreadable: UnreadableActiveFields },
  names: Record<Bucket, ReadonlyMap<string, string>>,
): string[] {
  const where = `Contribution Profile "${profile.name}"`;
  const cant = "can't be read by this version of Ledgr";
  const { root, buckets, entries } = profile.unreadable;
  if (root)
    return [
      `The saved contributions and deductions in ${where} ${cant}, so it sets none. Update Ledgr, or enter them again.`,
    ];
  return [
    ...buckets.map(
      (b) =>
        `The saved ${NOUN[b][1]} in ${where} ${cant}, so it sets none. Update Ledgr, or enter them again.`,
    ),
    ...entries.flatMap(({ bucket, id, fields }) => {
      const name = names[bucket].get(id);
      if (name === undefined) return [];
      if (fields === null)
        return `The saved ${NOUN[bucket][0]} for ${name} in ${where} ${cant}, so it's left out. Update Ledgr, or enter it again.`;
      const labels = [
        ...new Set(fields.map((f) => ACTIVE_FIELD_LABELS[f] ?? f)),
      ];
      const what = labels.length === 1 ? "it" : "them";
      const instead = holdsAmount(fields)
        ? `${name} has no contribution there`
        : `${name}'s own setting applies instead`;
      return `The saved ${labels.join(", ")} for ${name} in ${where} ${cant}, so ${instead}. Update Ledgr, or set ${what} again.`;
    }),
  ];
}

/** A stored root's `bucket`, unread; null when the root or the bucket isn't
 *  an object (nothing in it can be removed or kept by key). */
export function storedActiveFieldsBucket(
  stored: unknown,
  bucket: Bucket,
): Record<string, Record<string, unknown>> | null {
  const root = storedObject.safeParse(stored);
  if (!root.success) return null;
  if (root.data[bucket] === undefined) return {};
  const held = storedObject.safeParse(root.data[bucket]).data;
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- entries go by key, unread, and are written back as stored
  return (held ?? null) as Record<string, Record<string, unknown>> | null;
}
