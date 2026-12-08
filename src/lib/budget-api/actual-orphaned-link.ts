// Actual answers a note PUT to a category id missing from its budget with
// 200, so a goal write checks its link against Actual's category list first.

import type { z } from "zod/v4";
import { pathOf } from "@/lib/http/external-request";
import { NO_READER, orphanedLinkRefusal } from "@/lib/config/display-labels";
import { actualSchemas } from "./actual-schemas";
import { serviceError } from "./errors";

type CategoriesRead = (
  path: ReturnType<typeof pathOf>,
  schema: typeof actualSchemas.categories,
) => Promise<z.infer<typeof actualSchemas.categories>>;

/** Each client's category ids, read once: a client serves one request
 *  (factory.ts), so a push checks every link against one read. */
const idsByClient = new WeakMap<object, Promise<Set<string>>>();

/** Refuses a goal write whose category is missing from Actual's list, before
 *  any note is read or written. A failed read isn't kept. */
export async function refuseOrphanedLink(
  client: object,
  categoryId: string,
  read: CategoriesRead,
): Promise<void> {
  let ids = idsByClient.get(client);
  if (!ids) {
    ids = read(pathOf`/categories`, actualSchemas.categories).then(
      (res) => new Set(res.data.map((category) => category.id)),
    );
    idsByClient.set(client, ids);
    ids.catch(() => void idsByClient.delete(client));
  }
  if (!(await ids).has(categoryId))
    throw serviceError(
      "Actual",
      orphanedLinkRefusal("Actual", NO_READER),
      "orphaned-link",
    );
}
