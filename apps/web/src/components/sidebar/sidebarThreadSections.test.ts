import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { startOfDay } from "../../hooks/useStartOfToday";
import { makeThreadFixture } from "../../test-fixtures";
import { sidebarThreadSections } from "./sidebarThreadSections";

const NOW = new Date(2026, 5, 15, 9).getTime();
const TODAY = startOfDay(NOW);
const LAPTOP = EnvironmentId.make("laptop");
const STUDIO = EnvironmentId.make("studio");

function thread(id: string, at: number, overrides: Parameters<typeof makeThreadFixture>[0] = {}) {
  const iso = new Date(at).toISOString();
  return makeThreadFixture({
    environmentId: LAPTOP,
    id: ThreadId.make(id),
    projectId: ProjectId.make("web"),
    title: id,
    createdAt: iso,
    updatedAt: iso,
    ...overrides,
  });
}

const sections = (
  threads: ReadonlyArray<ReturnType<typeof thread>>,
  options: Partial<Parameters<typeof sidebarThreadSections>[0]> = {},
) =>
  sidebarThreadSections({
    threads,
    groupBy: "date",
    sortOrder: "updated_at",
    today: TODAY,
    environmentIds: [LAPTOP, STUDIO],
    lastVisitedAtOf: () => undefined,
    ...options,
  }).map((section) => [section.key, section.threads.map((row) => row.id as string)]);

it("splits threads at local midnights, newest first", () => {
  const rows = [
    thread("older", startOfDay(TODAY, -31)),
    thread("month", startOfDay(TODAY, -7) - 1),
    thread("week", startOfDay(TODAY, -1) - 1),
    thread("yesterday", TODAY - 1),
    thread("midnight", TODAY),
    thread("now", NOW),
  ];
  expect(sections(rows)).toEqual([
    ["date:today", ["now", "midnight"]],
    ["date:yesterday", ["yesterday"]],
    ["date:week", ["week"]],
    ["date:month", ["month"]],
    ["date:older", ["older"]],
  ]);
});

it("dates a thread by when it was made when sorting by that", () => {
  const revived = thread("revived", startOfDay(TODAY, -3), {
    latestUserMessageAt: new Date(NOW).toISOString(),
  });
  expect(sections([revived])).toEqual([["date:today", ["revived"]]]);
  expect(sections([revived], { sortOrder: "created_at" })).toEqual([["date:week", ["revived"]]]);
});

it("groups by status and by environment, leaving empty sections out", () => {
  const working = thread("working", NOW, {
    environmentId: STUDIO,
    runtime: {
      status: "running",
      activeRunId: null,
      providerInstanceId: ProviderInstanceId.make("codex"),
      providerName: "Codex",
      lastError: null,
      updatedAt: new Date(NOW).toISOString(),
    },
  });
  const asking = thread("asking", NOW - 1, { hasPendingUserInput: true });
  const idle = thread("idle", NOW - 2);
  expect(sections([idle, working, asking], { groupBy: "status" })).toEqual([
    ["status:attention", ["asking"]],
    ["status:working", ["working"]],
    ["status:idle", ["idle"]],
  ]);
  expect(sections([working, idle, asking], { groupBy: "environment" })).toEqual([
    ["environment:laptop", ["asking", "idle"]],
    ["environment:studio", ["working"]],
  ]);
});
