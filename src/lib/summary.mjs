// The one-line counts summary that closes every receipt comment.
export function countsLine(rows) {
  const counts = { verified: 0, false_ok: 0, unverifiable: 0 };
  for (const row of rows) {
    if (counts[row.verdict] === undefined) counts[row.verdict] = 0;
    counts[row.verdict] += 1;
  }
  return `${counts.verified} verified · ${counts.false_ok} contradicted · ${counts.unverifiable} unverifiable`;
}
