// A goal write's link is orphaned when its category id is missing from the
// budget app's category list, the list the sync preview reads. Each client
// refuses such a write before anything is written (Actual answers one with 200).

import { NO_READER, orphanedLinkRefusal } from "@/lib/config/display-labels";
import { serviceError } from "./errors";

/** A client's categories by id, read once: a client serves one request
 *  (factory.ts), so a push checks every link against one read. */
export class LinkedCategories<T extends { id: string }> {
  private byId: Promise<Map<string, T>> | null = null;

  constructor(
    private readonly service: string,
    private readonly read: () => Promise<{ data: readonly T[] }>,
  ) {}

  /** The linked category, or the orphaned-link refusal. */
  async get(categoryId: string): Promise<T> {
    this.byId ??= this.readById();
    const category = (await this.byId).get(categoryId);
    if (category) return category;
    const refusal = orphanedLinkRefusal(this.service, NO_READER);
    throw serviceError(this.service, refusal, "orphaned-link");
  }

  /** A failed read isn't kept, so the next call reads again. */
  private readById(): Promise<Map<string, T>> {
    const byId = this.read().then(
      ({ data }) => new Map(data.map((category) => [category.id, category])),
    );
    byId.catch(() => {
      if (this.byId === byId) this.byId = null;
    });
    return byId;
  }
}
