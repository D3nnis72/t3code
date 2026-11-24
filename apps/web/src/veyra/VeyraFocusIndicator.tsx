/* oxlint-disable t3code/no-untranslated-copy -- local rebase-friendly integration kept out of upstream locale catalogs */
import type { CSSProperties } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import type { VeyraFocusFilterState } from "./useVeyraFocusFilter";

export function VeyraFocusIndicator({ focus }: { readonly focus: VeyraFocusFilterState }) {
  if (!focus.isActive || !focus.activeBlock) {
    return null;
  }

  const projectName = focus.activeProject?.name ?? "Veyra Focus";
  const blockTitle = focus.activeBlock.title;
  const accentStyle = {
    "--veyra-accent": focus.accentColor,
    backgroundColor: "color-mix(in srgb, var(--veyra-accent) 10%, transparent)",
    borderColor: "color-mix(in srgb, var(--veyra-accent) 28%, transparent)",
  } as CSSProperties;

  return (
    <div
      data-slot="veyra-focus-indicator"
      style={accentStyle}
      className="mt-1.5 flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-sidebar-foreground"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          style={{ backgroundColor: focus.accentColor }}
          className="size-2 shrink-0 rounded-full"
        />
        <span className="min-w-0 flex-1 truncate text-2xs font-medium leading-tight text-sidebar-foreground">
          {projectName}
        </span>
        {focus.hasMatchedProjects ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={focus.toggleShowAll}
                  style={
                    focus.isFiltering
                      ? undefined
                      : {
                          backgroundColor:
                            "color-mix(in srgb, var(--veyra-accent) 18%, transparent)",
                          borderColor: "color-mix(in srgb, var(--veyra-accent) 36%, transparent)",
                        }
                  }
                  className="shrink-0 cursor-pointer rounded border border-sidebar-border/70 bg-sidebar/60 px-1.5 py-0.5 text-3xs font-medium leading-none text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                >
                  {focus.isFiltering ? "Show all" : "Focus only"}
                </button>
              }
            />
            <TooltipPopup side="right">
              {focus.isFiltering
                ? "Temporarily show all projects in the sidebar"
                : "Filter the sidebar back to the focused Veyra project"}
            </TooltipPopup>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="shrink-0 text-3xs leading-none text-sidebar-muted-foreground">
                  All shown
                </span>
              }
            />
            <TooltipPopup side="right">
              No matching T3 Code project found. Showing all projects.
            </TooltipPopup>
          </Tooltip>
        )}
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <div className="truncate pl-3.5 text-2xs leading-snug text-sidebar-muted-foreground">
              {blockTitle}
            </div>
          }
        />
        <TooltipPopup side="right">{blockTitle}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
