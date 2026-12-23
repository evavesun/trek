/** Map engine padding always measures from physical screen edges, including in RTL. */
export function tourFitPadding(top: number, bottom: number, horizontal: number, opposite = horizontal) {
  const left = horizontal;
  const right = opposite;
  return { top, bottom, left, right };
}
