export interface SlipRow {
  slipBookNo: string;
  slipNo: number;
}

export interface MissingSlip {
  slipBookNo: string;
  slipNo: number;
  /** last used slip before the gap and first used slip after it (for context in the report) */
  prevSlipNo: number;
  nextSlipNo: number;
}

/**
 * Missing slip numbers: for each slip book, every number between the lowest and the highest used slip
 * that has no posted credit sale. E.g. book A slips 101, 102, 104 → A/103 missing.
 * Pass only POSTED sales (deleted slips count as missing).
 */
export function findMissingSlips(rows: SlipRow[]): MissingSlip[] {
  const books = new Map<string, Set<number>>();
  for (const r of rows) {
    const set = books.get(r.slipBookNo) ?? new Set<number>();
    set.add(Number(r.slipNo));
    books.set(r.slipBookNo, set);
  }
  const out: MissingSlip[] = [];
  for (const book of [...books.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const used = [...books.get(book)!].sort((a, b) => a - b);
    for (let i = 1; i < used.length; i++) {
      for (let n = used[i - 1] + 1; n < used[i]; n++) {
        out.push({ slipBookNo: book, slipNo: n, prevSlipNo: used[i - 1], nextSlipNo: used[i] });
      }
    }
  }
  return out;
}
