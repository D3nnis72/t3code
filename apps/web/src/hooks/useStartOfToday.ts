import { useState } from "react";

import { useDeadlinePassed } from "./useDeadline";

export function startOfDay(ms: number, dayOffset = 0): number {
  const date = new Date(ms);
  // Built from calendar parts, so a day that gains or loses an hour still starts at midnight.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset).getTime();
}

/** Local midnight in epoch ms; re-renders once when the day changes. */
export function useStartOfToday(): number {
  const [today, setToday] = useState(() => startOfDay(Date.now()));
  const tomorrow = startOfDay(today, 1);
  if (useDeadlinePassed(tomorrow)) {
    setToday(() => Math.max(startOfDay(Date.now()), tomorrow));
  }
  return today;
}
