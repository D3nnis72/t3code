import { describe, expect, it } from "vite-plus/test";

import {
  extractWorkspaceBasename,
  matchVeyraProject,
  resolveVeyraAccentColor,
  type VeyraProject,
  type VeyraProjectCandidate,
} from "./veyraProjectMatch";

function candidate(
  key: string,
  displayName: string,
  workspaceRoot: string,
  options?: {
    readonly title?: string;
    readonly memberProjects?: VeyraProjectCandidate["memberProjects"];
  },
): VeyraProjectCandidate {
  return {
    projectKey: key,
    displayName,
    title: options?.title ?? displayName,
    workspaceRoot,
    ...(options?.memberProjects ? { memberProjects: options.memberProjects } : {}),
  };
}

function veyraProject(
  name: string,
  overrides?: Partial<Omit<VeyraProject, "id" | "name" | "color">>,
): VeyraProject {
  return {
    id: `proj-${name.toLowerCase()}`,
    name,
    color: "#3B4BD8",
    ...overrides,
  };
}

describe("veyraProjectMatch", () => {
  const realWorldProjects: readonly VeyraProjectCandidate[] = [
    candidate("asklio", "askLio", "/Users/dennis/Documents/Projects/askLio"),
    candidate("covestro", "Covestro", "/Users/dennis/Documents/Projects/Covestro"),
    candidate("liocare", "LioCare", "/Users/dennis/Documents/Projects/LioCare"),
    candidate("veyra", "Veyra", "/Users/dennis/Documents/Projects/Veyra"),
    candidate("westfalen", "Westfalen", "/Users/dennis/Documents/Projects/Westfalen"),
    candidate("accenture", "Accenture", "/Users/dennis/Documents/Projects/Accenture"),
    candidate("vdi", "VDI", "/Users/dennis/Documents/Projects/VDI"),
    candidate("surventis", "Surventis", "/Users/dennis/Documents/Projects/Surventis"),
    candidate("discover", "Discover", "/Users/dennis/Documents/Projects/discover"),
    candidate("visual-md", "Visual Markdown", "/Users/dennis/Documents/Projects/Visual-Markdown"),
  ];

  it("matches exact case-insensitive project titles first", () => {
    for (const expectedName of [
      "askLio",
      "Covestro",
      "LioCare",
      "Veyra",
      "Westfalen",
      "Accenture",
      "VDI",
      "Surventis",
    ]) {
      const matched = matchVeyraProject(
        veyraProject(expectedName.toLowerCase()),
        realWorldProjects,
      );
      expect(matched.map((item) => item.displayName)).toEqual([expectedName]);
    }
  });

  it("prefers exact title match over basename or keyword matches", () => {
    const candidates = [
      candidate("exact", "askLio", "/Users/dennis/repos/core-platform"),
      candidate("folder", "Core Platform", "/Users/dennis/repos/askLio"),
    ];
    const matched = matchVeyraProject(veyraProject("askLio"), candidates);
    expect(matched.map((item) => item.projectKey)).toEqual(["exact"]);
  });

  it("falls back to workspace folder basename match when title differs", () => {
    const candidates = [
      candidate("client-a", "Client A Workspace", "/Users/dennis/Documents/Projects/Covestro/"),
      candidate("win-path", "Windows Repo", "C:\\Users\\dennis\\code\\Veyra\\"),
    ];

    expect(
      matchVeyraProject(veyraProject("Covestro"), candidates).map((c) => c.projectKey),
    ).toEqual(["client-a"]);
    expect(matchVeyraProject(veyraProject("Veyra"), candidates).map((c) => c.projectKey)).toEqual([
      "win-path",
    ]);
  });

  it("matches member project titles and basenames inside grouped projects", () => {
    const grouped = [
      candidate("grouped", "Platform Group", "/Users/dennis/work/platform", {
        memberProjects: [{ title: "Remote Checkout", workspaceRoot: "/srv/repos/Surventis" }],
      }),
    ];
    expect(matchVeyraProject(veyraProject("Surventis"), grouped).map((c) => c.projectKey)).toEqual([
      "grouped",
    ]);
  });

  it("falls back to normalized project name and matchKeywords without short-substring false positives", () => {
    const sideQuests = veyraProject("Side Quests", {
      matchKeywords: ["Meetingräume", "Visual-Markdown", "Teams CLI"],
    });
    expect(matchVeyraProject(sideQuests, realWorldProjects).map((item) => item.projectKey)).toEqual(
      ["visual-md"],
    );

    const lioCare = veyraProject("Lio Care", { matchKeywords: ["LioCare"] });
    expect(matchVeyraProject(lioCare, realWorldProjects).map((item) => item.projectKey)).toEqual([
      "liocare",
    ]);

    // Keyword "Cov" must not substring-match "Discover" when Covestro is absent.
    const covWithoutExact = realWorldProjects.filter((item) => item.projectKey !== "covestro");
    const covestro = veyraProject("Covestro", { matchKeywords: ["Covestro", "Cov"] });
    expect(matchVeyraProject(covestro, covWithoutExact)).toEqual([]);
  });

  it("matches whole-word tokens when project names include a suffix", () => {
    const candidates = [
      candidate("veyra-app", "veyra-desktop", "/Users/dennis/Projects/veyra-desktop"),
      candidate("unrelated", "surveyra", "/Users/dennis/Projects/surveyra"),
    ];
    expect(matchVeyraProject(veyraProject("Veyra"), candidates).map((c) => c.projectKey)).toEqual([
      "veyra-app",
    ]);
  });

  it("returns no match for unmatched or built-in system projects", () => {
    expect(matchVeyraProject(veyraProject("Personal"), realWorldProjects)).toEqual([]);
    expect(matchVeyraProject(veyraProject("Internal"), realWorldProjects)).toEqual([]);
    expect(
      matchVeyraProject(veyraProject("askLio", { isSystem: true }), realWorldProjects),
    ).toEqual([]);
  });

  it("extracts basenames and validates accent colors safely", () => {
    expect(extractWorkspaceBasename("/Users/dennis/Documents/Projects/Veyra///")).toBe("Veyra");
    expect(extractWorkspaceBasename("C:\\Repos\\askLio\\")).toBe("askLio");
    expect(resolveVeyraAccentColor("#3B4BD8")).toBe("#3B4BD8");
    expect(resolveVeyraAccentColor("#abc")).toBe("#abc");
    expect(resolveVeyraAccentColor("not-a-color")).toBe("#8B5CF6");
    expect(resolveVeyraAccentColor(null)).toBe("#8B5CF6");
  });
});
