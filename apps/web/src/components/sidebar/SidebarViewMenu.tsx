import { DEFAULT_SIDEBAR_GROUP_BY, DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type { SidebarGroupBy, SidebarThreadSortOrder } from "@t3tools/contracts/settings";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import { ListFilterIcon } from "lucide-react";
import { type RefObject, useRef } from "react";

import { localSidebarRowLayoutSetAt } from "../../hooks/useDefaultTheme";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import {
  isDefaultSidebarRowLayout,
  resolveSidebarRowLayout,
  setSidebarRowItemShown,
  SIDEBAR_ROW_ITEMS,
  type SidebarRowLayout,
  storedSidebarRowLayout,
} from "./sidebarRowLayout";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

type Grouping = SidebarGroupBy | "project";

const GROUPINGS: ReadonlyArray<{ readonly value: Grouping; readonly label: string | Msg }> = [
  { value: "date", label: msg({ context: "group the sidebar's threads by" })`Date` },
  { value: "status", label: msg({ context: "group the sidebar's threads by" })`Status` },
  { value: "project", label: msg({ context: "group the sidebar's threads by" })`Project` },
  { value: "environment", label: msg({ context: "group the sidebar's threads by" })`Environment` },
  { value: "none", label: msg({ context: "group the sidebar's threads by" })`None` },
];

const SORT_ORDERS: ReadonlyArray<{
  readonly value: SidebarThreadSortOrder;
  readonly label: string | Msg;
}> = [
  { value: "updated_at", label: msg("Last updated") },
  { value: "created_at", label: msg({ context: "sort threads by when they were made" })`Created` },
];

const SHOWN_ITEMS = SIDEBAR_ROW_ITEMS.filter(({ id }) => id !== "title" && id !== "spacer");

function saveLayout(layout: SidebarRowLayout) {
  updateClientSettings({
    sidebarRowLayout: storedSidebarRowLayout(layout),
    sidebarRowLayoutSetAt: localSidebarRowLayoutSetAt(),
  });
}

function RadioLabel({ label }: { label: string | Msg }) {
  const m = useMessages();
  return (
    <span className="flex items-center gap-3">
      <span className="flex-1">{m(label)}</span>
      <span className="flex size-3.5 shrink-0">
        <MenuRadioItemIndicator />
      </span>
    </span>
  );
}

/** How the thread list is split, sorted and filtered, and what its rows show. */
export function SidebarViewMenu({
  buttonRef,
  projectsDetail,
  hasEnvironments,
  onOpenProjects,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** The projects or environments the list is narrowed to. */
  projectsDetail: string;
  hasEnvironments: boolean;
  onOpenProjects: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const groupBy = useClientSettings((settings) => settings.sidebarGroupBy);
  const byProject = useClientSettings((settings) => settings.boringSidebarEnabled);
  const sortOrder = useClientSettings((settings) => settings.sidebarThreadSortOrder);
  const layout = resolveSidebarRowLayout(
    useClientSettings((settings) => settings.sidebarRowLayout),
  );
  const opensProjectsRef = useRef(false);
  const grouping: Grouping = byProject ? "project" : groupBy;
  const groupings = GROUPINGS.filter(
    ({ value }) => value !== "environment" || hasEnvironments || grouping === "environment",
  );
  const labelOf = <Value extends string>(
    options: ReadonlyArray<{ readonly value: Value; readonly label: string | Msg }>,
    value: Value,
  ) => m(options.find((option) => option.value === value)?.label ?? "");
  const isDefault =
    grouping === DEFAULT_SIDEBAR_GROUP_BY &&
    sortOrder === DEFAULT_CLIENT_SETTINGS.sidebarThreadSortOrder &&
    isDefaultSidebarRowLayout(layout);
  return (
    <Menu
      onOpenChangeComplete={(open) => {
        // Opened after this menu is gone, or its closing focus would close the picker again.
        if (open || !opensProjectsRef.current) return;
        opensProjectsRef.current = false;
        onOpenProjects();
      }}
    >
      <MenuTrigger
        ref={buttonRef}
        render={<SidebarHeaderIconButton label={gt`Thread list options`} />}
      >
        <ListFilterIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup align="start" className="w-60">
        <MenuSub>
          <MenuSubTrigger>
            <T>Group by</T>
            <MenuItemDetail>{labelOf(GROUPINGS, grouping)}</MenuItemDetail>
          </MenuSubTrigger>
          <MenuSubPopup>
            <MenuRadioGroup
              value={grouping}
              onValueChange={(value: Grouping) =>
                updateClientSettings(
                  value === "project"
                    ? { boringSidebarEnabled: true }
                    : { boringSidebarEnabled: false, sidebarGroupBy: value },
                )
              }
            >
              {groupings.map(({ value, label }) => (
                <MenuRadioItem key={value} value={value} closeOnClick>
                  <RadioLabel label={label} />
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubPopup>
        </MenuSub>
        {/* Projects list by last message, and an ungrouped list keeps the order rows are dragged to. */}
        {grouping === "project" || grouping === "none" ? null : (
          <MenuSub>
            <MenuSubTrigger>
              <T>Sort by</T>
              <MenuItemDetail>{labelOf(SORT_ORDERS, sortOrder)}</MenuItemDetail>
            </MenuSubTrigger>
            <MenuSubPopup>
              <MenuRadioGroup
                value={sortOrder}
                onValueChange={(value: SidebarThreadSortOrder) =>
                  updateClientSettings({ sidebarThreadSortOrder: value })
                }
              >
                {SORT_ORDERS.map(({ value, label }) => (
                  <MenuRadioItem key={value} value={value} closeOnClick>
                    <RadioLabel label={label} />
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
        )}
        <MenuSub>
          <MenuSubTrigger>
            <T context="menu of what thread rows show">Show</T>
          </MenuSubTrigger>
          <MenuSubPopup>
            {SHOWN_ITEMS.map(({ id, label }) => (
              <MenuCheckboxItem
                key={id}
                indicatorPlacement="end"
                checked={!layout.hidden.some((token) => token.id === id)}
                onCheckedChange={(shown) => saveLayout(setSidebarRowItemShown(layout, id, shown))}
              >
                {m(label)}
              </MenuCheckboxItem>
            ))}
          </MenuSubPopup>
        </MenuSub>
        <MenuItem
          onClick={() => {
            opensProjectsRef.current = true;
          }}
        >
          <T>Projects</T>
          <MenuItemDetail>
            <span className="block max-w-32 truncate">{projectsDetail}</span>
          </MenuItemDetail>
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => void navigate({ to: "/settings/archived" })}>
          <T>View archived</T>
        </MenuItem>
        <MenuItem
          disabled={isDefault}
          onClick={() => {
            updateClientSettings({
              boringSidebarEnabled: false,
              sidebarGroupBy: DEFAULT_SIDEBAR_GROUP_BY,
              sidebarThreadSortOrder: DEFAULT_CLIENT_SETTINGS.sidebarThreadSortOrder,
              sidebarRowLayout: {},
              sidebarRowLayoutSetAt: localSidebarRowLayoutSetAt(),
            });
          }}
        >
          <T>Reset to defaults</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
