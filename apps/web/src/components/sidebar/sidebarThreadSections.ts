import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListRowStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SidebarGroupBy, SidebarThreadSortOrder } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

import { startOfDay } from "../../hooks/useStartOfToday";

const DATE_SECTIONS = ["today", "yesterday", "week", "month", "older"] as const;
const STATUS_SECTIONS = ["attention", "working", "done", "idle"] as const;

const SECTION_LABELS: Record<
  (typeof DATE_SECTIONS)[number] | (typeof STATUS_SECTIONS)[number],
  string | Msg
> = {
  today: msg("Today"),
  yesterday: msg("Yesterday"),
  week: msg("Previous 7 days"),
  month: msg("Previous 30 days"),
  older: msg("Older"),
  attention: msg("Needs you"),
  working: msg({ context: "sidebar section" })`Working`,
  done: msg({ context: "sidebar section of finished threads not opened yet" })`Done`,
  idle: msg({ context: "sidebar section of threads with nothing new" })`Idle`,
};

export interface SidebarThreadSection<Thread> {
  readonly key: string;
  /** A `msg()` message, or the environment whose name heads the section. */
  readonly label: string | Msg | { readonly environmentId: EnvironmentId };
  readonly threads: ReadonlyArray<Thread>;
}

function dateSection(timestamp: number, today: number): (typeof DATE_SECTIONS)[number] {
  if (timestamp >= today) return "today";
  if (timestamp >= startOfDay(today, -1)) return "yesterday";
  if (timestamp >= startOfDay(today, -7)) return "week";
  if (timestamp >= startOfDay(today, -30)) return "month";
  return "older";
}

function sidebarStatusSection(thread: ThreadListRowStatusInput): (typeof STATUS_SECTIONS)[number] {
  switch (resolveThreadListRowStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
    case "limited":
      return "attention";
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    default:
      return hasUnseenCompletion(thread) ? "done" : "idle";
  }
}

/** Splits active threads into the sidebar's sections, newest first, empty sections left out. */
export function sidebarThreadSections<Thread extends EnvironmentThreadShell>(input: {
  readonly threads: ReadonlyArray<Thread>;
  readonly groupBy: Exclude<SidebarGroupBy, "none">;
  readonly sortOrder: SidebarThreadSortOrder;
  /** Local midnight, epoch ms. */
  readonly today: number;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly lastVisitedAtOf: (thread: Thread) => string | undefined;
}): ReadonlyArray<SidebarThreadSection<Thread>> {
  const { groupBy, sortOrder, today, environmentIds, lastVisitedAtOf } = input;
  const timestampOf = (thread: Thread) =>
    Date.parse(
      (sortOrder === "created_at" ? null : resolveThreadActivityTimestamp(thread)) ??
        thread.createdAt,
    ) || 0;
  const rows = input.threads
    .map((thread) => ({ thread, timestamp: timestampOf(thread) }))
    .sort(
      (left, right) =>
        right.timestamp - left.timestamp ||
        (left.thread.id < right.thread.id ? -1 : left.thread.id > right.thread.id ? 1 : 0),
    );
  const sections = new Map<string, Thread[]>();
  for (const { thread, timestamp } of rows) {
    const key =
      groupBy === "date"
        ? dateSection(timestamp, today)
        : groupBy === "status"
          ? sidebarStatusSection({ ...thread, lastVisitedAt: lastVisitedAtOf(thread) })
          : thread.environmentId;
    const threads = sections.get(key);
    if (threads === undefined) sections.set(key, [thread]);
    else threads.push(thread);
  }
  if (groupBy === "environment") {
    const ordered = new Set([...environmentIds, ...rows.map(({ thread }) => thread.environmentId)]);
    return [...ordered].flatMap((environmentId) => {
      const threads = sections.get(environmentId);
      return threads === undefined
        ? []
        : [{ key: `environment:${environmentId}`, label: { environmentId }, threads }];
    });
  }
  return (groupBy === "date" ? DATE_SECTIONS : STATUS_SECTIONS).flatMap((key) => {
    const threads = sections.get(key);
    return threads === undefined
      ? []
      : [{ key: `${groupBy}:${key}`, label: SECTION_LABELS[key], threads }];
  });
}
