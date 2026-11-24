import { useState } from "react";

import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useVeyraFocusSnapshot, useVeyraFocusSyncEnabled } from "./veyraFocusClient";
import {
  matchVeyraProject,
  resolveVeyraAccentColor,
  type VeyraFocusBlock,
  type VeyraProject,
} from "./veyraProjectMatch";

export interface VeyraFocusFilterState {
  readonly isActive: boolean;
  readonly isFiltering: boolean;
  readonly showAll: boolean;
  readonly setShowAll: (showAll: boolean) => void;
  readonly toggleShowAll: () => void;
  readonly hasMatchedProjects: boolean;
  readonly matchedProjectGroups: readonly SidebarProjectSnapshot[];
  readonly matchedProjectKeys: ReadonlySet<string> | null;
  readonly matchedScopeKey: string | null;
  readonly activeBlock: VeyraFocusBlock | null;
  readonly activeProject: VeyraProject | null;
  readonly accentColor: string;
}

export function useVeyraFocusFilter(
  scopeGroups: readonly SidebarProjectSnapshot[],
): VeyraFocusFilterState {
  const syncEnabled = useVeyraFocusSyncEnabled();
  const snapshot = useVeyraFocusSnapshot();
  // Key temporary "Show all" override to the current focus session so ending or switching sessions restores focus filtering.
  const [showAllSessionId, setShowAllSessionId] = useState<string | null>(null);

  const activeSessionId =
    syncEnabled && snapshot.activeSession && snapshot.activeBlock
      ? snapshot.activeSession.id
      : null;
  const isActive = activeSessionId !== null;
  const activeBlock = isActive ? snapshot.activeBlock : null;
  const activeProject = isActive ? snapshot.activeProject : null;
  const matchedProjectGroups =
    isActive && activeProject ? matchVeyraProject(activeProject, scopeGroups) : [];
  const hasMatchedProjects = matchedProjectGroups.length > 0;
  const showAll = isActive && showAllSessionId === activeSessionId;
  const isFiltering = isActive && hasMatchedProjects && !showAll;

  const matchedProjectKeys = isFiltering
    ? new Set(
        matchedProjectGroups.flatMap((group) =>
          group.memberProjectRefs.map(
            (projectRef) => `${projectRef.environmentId}:${projectRef.projectId}`,
          ),
        ),
      )
    : null;
  const matchedScopeKey = isFiltering
    ? `veyra:${matchedProjectGroups.map((group) => group.projectKey).join("\n")}`
    : null;

  const setShowAll = (next: boolean) => {
    setShowAllSessionId(next && activeSessionId !== null ? activeSessionId : null);
  };

  const toggleShowAll = () => {
    setShowAll(!showAll);
  };

  return {
    isActive,
    isFiltering,
    showAll,
    setShowAll,
    toggleShowAll,
    hasMatchedProjects,
    matchedProjectGroups,
    matchedProjectKeys,
    matchedScopeKey,
    activeBlock,
    activeProject,
    accentColor: resolveVeyraAccentColor(activeProject?.color),
  };
}
