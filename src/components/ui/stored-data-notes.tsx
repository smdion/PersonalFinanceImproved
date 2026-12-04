/** The notes for stored data a page leaves out or can't count (an account type
 *  this version doesn't know, a row naming a gone row, an owner not among the
 *  people, a withholding table's warning): each note names it. */
export function StoredDataNotes({ notes }: { notes: string[] }) {
  return (
    notes.length > 0 && (
      <p className="text-caption rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
        {notes.join(" ")}
      </p>
    )
  );
}
