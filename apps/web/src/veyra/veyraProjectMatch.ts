export interface VeyraFocusSession {
  readonly id: string;
  readonly blockId: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
}

export interface VeyraFocusBlock {
  readonly id: string;
  readonly title: string;
  readonly projectId: string;
  readonly isOps?: boolean;
  readonly status?: string;
}

export interface VeyraProject {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly icon?: string | null;
  readonly isSystem?: boolean;
  readonly status?: string;
  readonly matchKeywords?: readonly string[];
}

export interface VeyraFocusStatusPayload {
  readonly activeSession: VeyraFocusSession | null;
  readonly activeBlock: VeyraFocusBlock | null;
  readonly elapsedSeconds?: number;
}

export interface VeyraProjectCandidate {
  readonly projectKey: string;
  readonly displayName: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly memberProjects?: ReadonlyArray<{
    readonly title: string;
    readonly workspaceRoot: string;
  }>;
}

const DEFAULT_VEYRA_ACCENT_COLOR = "#8B5CF6";
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function resolveVeyraAccentColor(color: string | null | undefined): string {
  const trimmed = color?.trim();
  if (!trimmed || !HEX_COLOR_PATTERN.test(trimmed)) {
    return DEFAULT_VEYRA_ACCENT_COLOR;
  }
  return trimmed;
}

export function extractWorkspaceBasename(workspaceRoot: string): string {
  const trimmed = workspaceRoot.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split(/[\\/]+/);
  return parts[parts.length - 1] ?? "";
}

function normalizeMatchKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function tokenizeMatchWords(value: string): readonly string[] {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .filter((token) => token.length > 0);
}

function candidateTitles(candidate: VeyraProjectCandidate): readonly string[] {
  const titles = [candidate.displayName, candidate.title];
  if (candidate.memberProjects) {
    for (const member of candidate.memberProjects) {
      titles.push(member.title);
    }
  }
  return titles.map((value) => value.trim()).filter((value) => value.length > 0);
}

function candidateBasenames(candidate: VeyraProjectCandidate): readonly string[] {
  const basenames = [extractWorkspaceBasename(candidate.workspaceRoot)];
  if (candidate.memberProjects) {
    for (const member of candidate.memberProjects) {
      basenames.push(extractWorkspaceBasename(member.workspaceRoot));
    }
  }
  return basenames.map((value) => value.trim()).filter((value) => value.length > 0);
}

function tokensContainAll(
  haystackTokens: readonly string[],
  needleTokens: readonly string[],
): boolean {
  if (needleTokens.length === 0 || haystackTokens.length === 0) return false;
  const tokenSet = new Set(haystackTokens);
  return needleTokens.every((token) => tokenSet.has(token));
}

// Matches in strict tier order: exact title, workspace basename, normalized/keyword, then whole-word tokens.
export function matchVeyraProject<T extends VeyraProjectCandidate>(
  veyraProject: VeyraProject | null | undefined,
  candidates: readonly T[],
): readonly T[] {
  if (!veyraProject || veyraProject.isSystem || candidates.length === 0) {
    return [];
  }

  const projectNameLower = veyraProject.name.trim().toLowerCase();
  if (!projectNameLower) {
    return [];
  }

  // Tier 1: Exact case-insensitive title match.
  const titleMatches = candidates.filter((candidate) =>
    candidateTitles(candidate).some((title) => title.toLowerCase() === projectNameLower),
  );
  if (titleMatches.length > 0) {
    return titleMatches;
  }

  // Tier 2: Exact case-insensitive workspace folder basename match.
  const basenameMatches = candidates.filter((candidate) =>
    candidateBasenames(candidate).some((basename) => basename.toLowerCase() === projectNameLower),
  );
  if (basenameMatches.length > 0) {
    return basenameMatches;
  }

  // Tier 3a: Normalized equality against project name or Veyra matchKeywords.
  const normalizedQueries = new Set<string>();
  const normalizedName = normalizeMatchKey(veyraProject.name);
  if (normalizedName.length >= 2) {
    normalizedQueries.add(normalizedName);
  }
  for (const keyword of veyraProject.matchKeywords ?? []) {
    const normalizedKeyword = normalizeMatchKey(keyword);
    if (normalizedKeyword.length >= 2) {
      normalizedQueries.add(normalizedKeyword);
    }
  }

  if (normalizedQueries.size > 0) {
    const normalizedMatches = candidates.filter((candidate) => {
      const values = [...candidateTitles(candidate), ...candidateBasenames(candidate)];
      return values.some((value) => normalizedQueries.has(normalizeMatchKey(value)));
    });
    if (normalizedMatches.length > 0) {
      return normalizedMatches;
    }
  }

  // Tier 3b: Whole-word token match (avoids substring false positives on short keywords).
  const queryTokenSets: Array<readonly string[]> = [];
  if (normalizedName.length >= 3) {
    queryTokenSets.push(tokenizeMatchWords(veyraProject.name));
  }
  for (const keyword of veyraProject.matchKeywords ?? []) {
    if (normalizeMatchKey(keyword).length >= 3) {
      queryTokenSets.push(tokenizeMatchWords(keyword));
    }
  }

  if (queryTokenSets.length > 0) {
    const tokenMatches = candidates.filter((candidate) => {
      const valueTokens = [
        ...candidateTitles(candidate).map(tokenizeMatchWords),
        ...candidateBasenames(candidate).map(tokenizeMatchWords),
      ];
      return queryTokenSets.some((needleTokens) =>
        valueTokens.some((haystackTokens) => tokensContainAll(haystackTokens, needleTokens)),
      );
    });
    if (tokenMatches.length > 0) {
      return tokenMatches;
    }
  }

  return [];
}
