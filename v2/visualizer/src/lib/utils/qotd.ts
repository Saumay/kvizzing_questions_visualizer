export const QOTD_RE = /qotd/i;

/** The number the asker actually typed ("QOTD #185", "QOTD 185"), not any
 *  digit in the title - e.g. "On this day in history (Sept 6) QOTD" has no
 *  number right after "QOTD" and correctly returns null rather than 6. */
export function qotdNumber(title: string): number | null {
  const m = /QOTD\s*#?\s*(\d+)/i.exec(title);
  return m ? Number(m[1]) : null;
}
