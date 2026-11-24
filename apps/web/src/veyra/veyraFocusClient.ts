import { useSyncExternalStore } from "react";

import type {
  VeyraFocusBlock,
  VeyraFocusSession,
  VeyraFocusStatusPayload,
  VeyraProject,
} from "./veyraProjectMatch";

const DEFAULT_VEYRA_BASE_URL = "http://127.0.0.1:4173";
const VEYRA_SYNC_ENABLED_STORAGE_KEY = "t3code:veyra-focus-sync-enabled:v1";

const DEFAULT_REQUEST_TIMEOUT_MS = 2_500;
const DEFAULT_SSE_DEBOUNCE_MS = 50;
const DEFAULT_DISCONNECTED_BASE_RETRY_MS = 5_000;
const DEFAULT_RECONNECT_BASE_RETRY_MS = 2_000;
const DEFAULT_MAX_RETRY_MS = 60_000;
const DEFAULT_NUDGE_THROTTLE_MS = 3_000;

export interface VeyraSseEvent {
  readonly type: string;
  readonly entity?: string;
  readonly id?: string;
}

export interface VeyraFocusSnapshot {
  readonly connected: boolean;
  readonly activeSession: VeyraFocusSession | null;
  readonly activeBlock: VeyraFocusBlock | null;
  readonly activeProject: VeyraProject | null;
  readonly elapsedSeconds: number;
}

export const IDLE_VEYRA_FOCUS_SNAPSHOT: VeyraFocusSnapshot = {
  connected: false,
  activeSession: null,
  activeBlock: null,
  activeProject: null,
  elapsedSeconds: 0,
};

export interface VeyraFocusControllerOptions {
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
  readonly requestTimeoutMs?: number;
  readonly sseDebounceMs?: number;
  readonly disconnectedBaseRetryMs?: number;
  readonly reconnectBaseRetryMs?: number;
  readonly maxRetryMs?: number;
  readonly nudgeThrottleMs?: number;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseFocusSession(value: unknown): VeyraFocusSession | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string" ||
    typeof value.blockId !== "string" ||
    typeof value.startedAt !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    blockId: value.blockId,
    startedAt: value.startedAt,
    endedAt: typeof value.endedAt === "string" ? value.endedAt : null,
  };
}

function parseFocusBlock(value: unknown): VeyraFocusBlock | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.projectId !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    title: value.title,
    projectId: value.projectId,
    ...(typeof value.isOps === "boolean" ? { isOps: value.isOps } : {}),
    ...(typeof value.status === "string" ? { status: value.status } : {}),
  };
}

function parseFocusStatusPayload(value: unknown): VeyraFocusStatusPayload | null {
  if (!isRecord(value)) return null;
  return {
    activeSession: parseFocusSession(value.activeSession),
    activeBlock: parseFocusBlock(value.activeBlock),
    elapsedSeconds:
      typeof value.elapsedSeconds === "number" && Number.isFinite(value.elapsedSeconds)
        ? Math.max(0, Math.floor(value.elapsedSeconds))
        : 0,
  };
}

function parseProject(value: unknown): VeyraProject | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }
  const matchKeywords = Array.isArray(value.matchKeywords)
    ? value.matchKeywords.filter((item): item is string => typeof item === "string")
    : undefined;
  return {
    id: value.id,
    name: value.name,
    color: typeof value.color === "string" ? value.color : "",
    icon: typeof value.icon === "string" ? value.icon : null,
    ...(typeof value.isSystem === "boolean" ? { isSystem: value.isSystem } : {}),
    ...(typeof value.status === "string" ? { status: value.status } : {}),
    ...(matchKeywords ? { matchKeywords } : {}),
  };
}

function parseProjectsPayload(value: unknown): readonly VeyraProject[] | null {
  if (!isRecord(value) || !Array.isArray(value.projects)) return null;
  return value.projects.flatMap((entry) => {
    const parsed = parseProject(entry);
    return parsed ? [parsed] : [];
  });
}

function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

function areProjectsEqual(a: VeyraProject | null, b: VeyraProject | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.color === b.color &&
    a.icon === b.icon &&
    a.isSystem === b.isSystem &&
    a.status === b.status &&
    areStringArraysEqual(a.matchKeywords, b.matchKeywords)
  );
}

function areSnapshotsEqual(a: VeyraFocusSnapshot, b: VeyraFocusSnapshot): boolean {
  return (
    a.connected === b.connected &&
    a.activeSession?.id === b.activeSession?.id &&
    a.activeSession?.blockId === b.activeSession?.blockId &&
    a.activeSession?.endedAt === b.activeSession?.endedAt &&
    a.activeBlock?.id === b.activeBlock?.id &&
    a.activeBlock?.title === b.activeBlock?.title &&
    a.activeBlock?.projectId === b.activeBlock?.projectId &&
    a.activeBlock?.status === b.activeBlock?.status &&
    areProjectsEqual(a.activeProject, b.activeProject)
  );
}

/**
 * Parses an incremental SSE text stream into normalized Veyra events.
 * Supports both Veyra's JSON `data: {"type":"focus.started"}` envelopes and named `event:` frames.
 */
export function parseVeyraSseChunk(
  previousBuffer: string,
  chunk: string,
): { readonly events: readonly VeyraSseEvent[]; readonly remainder: string } {
  const combined = (previousBuffer + chunk).replace(/\r\n/g, "\n");
  const frames = combined.split("\n\n");
  const remainder = frames.pop() ?? "";
  const events: VeyraSseEvent[] = [];

  for (const frame of frames) {
    if (!frame.trim()) continue;
    let eventName: string | undefined;
    const dataLines: string[] = [];

    for (const line of frame.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        const value = line.slice("event:".length).trim();
        if (value) eventName = value;
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trimStart());
      }
    }

    const rawData = dataLines.join("\n").trim();
    if (rawData) {
      try {
        const parsed = JSON.parse(rawData) as unknown;
        if (isRecord(parsed) && typeof parsed.type === "string" && parsed.type.trim()) {
          events.push({
            type: parsed.type.trim(),
            ...(typeof parsed.entity === "string" ? { entity: parsed.entity } : {}),
            ...(typeof parsed.id === "string" ? { id: parsed.id } : {}),
          });
          continue;
        }
      } catch {
        // Non-JSON payload falls back to the SSE event name below.
      }
    }

    if (eventName && eventName !== "ping" && eventName !== "heartbeat") {
      events.push({ type: eventName });
    }
  }

  return { events, remainder };
}

export function shouldRefreshForVeyraEvent(event: VeyraSseEvent): {
  readonly refreshFocus: boolean;
  readonly refreshProjects: boolean;
} {
  const type = event.type.trim().toLowerCase();
  if (!type || type === "ping" || type === "heartbeat") {
    return { refreshFocus: false, refreshProjects: false };
  }
  if (type.startsWith("project.")) {
    return { refreshFocus: false, refreshProjects: true };
  }
  if (
    type.startsWith("focus.") ||
    type === "block.completed" ||
    type === "block.updated" ||
    type === "block.deleted" ||
    type === "block.dropped" ||
    type === "block.moved" ||
    type === "rollover.completed"
  ) {
    return { refreshFocus: true, refreshProjects: false };
  }
  return { refreshFocus: false, refreshProjects: false };
}

export class VeyraFocusController {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly requestTimeoutMs: number;
  private readonly sseDebounceMs: number;
  private readonly disconnectedBaseRetryMs: number;
  private readonly reconnectBaseRetryMs: number;
  private readonly maxRetryMs: number;
  private readonly nudgeThrottleMs: number;

  private readonly listeners = new Set<() => void>();
  private snapshot: VeyraFocusSnapshot = IDLE_VEYRA_FOCUS_SNAPSHOT;
  private projectsById = new Map<string, VeyraProject>();
  private projectsLoaded = false;

  private running = false;
  private generation = 0;
  private retryAttempt = 0;
  private lastNudgeAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRefreshFocus = false;
  private pendingRefreshProjects = false;
  private requestAbort: AbortController | null = null;
  private sseAbort: AbortController | null = null;

  constructor(options: VeyraFocusControllerOptions = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_VEYRA_BASE_URL);
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.sseDebounceMs = options.sseDebounceMs ?? DEFAULT_SSE_DEBOUNCE_MS;
    this.disconnectedBaseRetryMs =
      options.disconnectedBaseRetryMs ?? DEFAULT_DISCONNECTED_BASE_RETRY_MS;
    this.reconnectBaseRetryMs = options.reconnectBaseRetryMs ?? DEFAULT_RECONNECT_BASE_RETRY_MS;
    this.maxRetryMs = options.maxRetryMs ?? DEFAULT_MAX_RETRY_MS;
    this.nudgeThrottleMs = options.nudgeThrottleMs ?? DEFAULT_NUDGE_THROTTLE_MS;
  }

  getSnapshot(): VeyraFocusSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.generation += 1;
    this.retryAttempt = 0;
    const gen = this.generation;
    void this.connectCycle(gen);
  }

  stop(): void {
    if (!this.running && this.snapshot === IDLE_VEYRA_FOCUS_SNAPSHOT) return;
    this.running = false;
    this.generation += 1;
    this.clearTimers();
    this.abortConnections();
    this.retryAttempt = 0;
    this.pendingRefreshFocus = false;
    this.pendingRefreshProjects = false;
    this.setSnapshot(IDLE_VEYRA_FOCUS_SNAPSHOT);
  }

  nudgeReconnect(): void {
    if (!this.running || this.snapshot.connected || this.sseAbort !== null) return;
    const now = Date.now();
    if (now - this.lastNudgeAt < this.nudgeThrottleMs) return;
    this.lastNudgeAt = now;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryAttempt = 0;
    void this.connectCycle(this.generation);
  }

  private setSnapshot(next: VeyraFocusSnapshot): void {
    if (areSnapshotsEqual(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private abortConnections(): void {
    if (this.requestAbort) {
      this.requestAbort.abort();
      this.requestAbort = null;
    }
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
  }

  private async fetchJson(path: string, expectedGeneration: number): Promise<unknown | null> {
    if (!this.running || expectedGeneration !== this.generation) return null;
    const controller = new AbortController();
    this.requestAbort = controller;
    const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!this.running || expectedGeneration !== this.generation) return null;
      if (!response.ok) return null;
      return (await response.json()) as unknown;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
      if (this.requestAbort === controller) {
        this.requestAbort = null;
      }
    }
  }

  private async refreshProjects(expectedGeneration: number): Promise<boolean> {
    const raw = await this.fetchJson("/api/projects", expectedGeneration);
    if (!this.running || expectedGeneration !== this.generation) return false;
    const projects = parseProjectsPayload(raw);
    if (!projects) return false;
    this.projectsById = new Map(projects.map((project) => [project.id, project] as const));
    this.projectsLoaded = true;
    if (this.snapshot.activeBlock) {
      const activeProject = this.projectsById.get(this.snapshot.activeBlock.projectId) ?? null;
      this.setSnapshot({
        ...this.snapshot,
        activeProject,
      });
    }
    return true;
  }

  private async refreshFocus(
    expectedGeneration: number,
    options?: { readonly forceProjects?: boolean },
  ): Promise<boolean> {
    const raw = await this.fetchJson("/api/focus", expectedGeneration);
    if (!this.running || expectedGeneration !== this.generation) return false;
    const payload = parseFocusStatusPayload(raw);
    if (!payload) return false;

    const needsProjects =
      options?.forceProjects ||
      !this.projectsLoaded ||
      (payload.activeBlock !== null && !this.projectsById.has(payload.activeBlock.projectId));

    if (needsProjects) {
      await this.refreshProjects(expectedGeneration);
      if (!this.running || expectedGeneration !== this.generation) return false;
    }

    const activeProject = payload.activeBlock
      ? (this.projectsById.get(payload.activeBlock.projectId) ?? null)
      : null;

    this.setSnapshot({
      connected: true,
      activeSession: payload.activeSession,
      activeBlock: payload.activeBlock,
      activeProject,
      elapsedSeconds: payload.elapsedSeconds ?? 0,
    });
    return true;
  }

  private async connectCycle(expectedGeneration: number): Promise<void> {
    if (!this.running || expectedGeneration !== this.generation) return;

    const ok = await this.refreshFocus(expectedGeneration);
    if (!this.running || expectedGeneration !== this.generation) return;

    if (!ok) {
      this.setSnapshot(IDLE_VEYRA_FOCUS_SNAPSHOT);
      this.scheduleRetry(expectedGeneration, this.disconnectedBaseRetryMs);
      return;
    }

    this.retryAttempt = 0;
    await this.openEventStream(expectedGeneration);
  }

  private async openEventStream(expectedGeneration: number): Promise<void> {
    if (!this.running || expectedGeneration !== this.generation) return;

    const controller = new AbortController();
    this.sseAbort = controller;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

    try {
      const response = await this.fetchFn(`${this.baseUrl}/api/events/stream`, {
        method: "GET",
        headers: { Accept: "text/event-stream" },
        signal: controller.signal,
      });

      if (!this.running || expectedGeneration !== this.generation) return;
      if (!response.ok || !response.body) {
        throw new Error("SSE stream unavailable");
      }

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (this.running && expectedGeneration === this.generation) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!this.running || expectedGeneration !== this.generation) break;

        const chunk = decoder.decode(value, { stream: true });
        const parsed = parseVeyraSseChunk(buffer, chunk);
        buffer = parsed.remainder;

        let refreshFocus = false;
        let refreshProjects = false;
        for (const event of parsed.events) {
          const action = shouldRefreshForVeyraEvent(event);
          if (action.refreshFocus) refreshFocus = true;
          if (action.refreshProjects) refreshProjects = true;
        }
        if (refreshFocus || refreshProjects) {
          this.scheduleDebouncedRefresh(expectedGeneration, refreshFocus, refreshProjects);
        }
      }
    } catch {
      // Quietly reconnect with backoff when Veyra restarts or stops.
    } finally {
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // Ignore teardown cancellation errors.
        }
      }
      if (this.sseAbort === controller) {
        this.sseAbort = null;
      }
    }

    if (this.running && expectedGeneration === this.generation) {
      this.scheduleRetry(expectedGeneration, this.reconnectBaseRetryMs);
    }
  }

  private scheduleDebouncedRefresh(
    expectedGeneration: number,
    refreshFocus: boolean,
    refreshProjects: boolean,
  ): void {
    if (!this.running || expectedGeneration !== this.generation) return;
    this.pendingRefreshFocus = this.pendingRefreshFocus || refreshFocus;
    this.pendingRefreshProjects = this.pendingRefreshProjects || refreshProjects;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.running || expectedGeneration !== this.generation) return;
      const doFocus = this.pendingRefreshFocus;
      const doProjects = this.pendingRefreshProjects;
      this.pendingRefreshFocus = false;
      this.pendingRefreshProjects = false;
      if (doFocus) {
        void this.refreshFocus(expectedGeneration, { forceProjects: doProjects });
      } else if (doProjects) {
        void this.refreshProjects(expectedGeneration);
      }
    }, this.sseDebounceMs);
  }

  private scheduleRetry(expectedGeneration: number, baseMs: number): void {
    if (!this.running || expectedGeneration !== this.generation) return;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    this.retryAttempt += 1;
    const delayMs = Math.min(baseMs * 2 ** Math.min(this.retryAttempt - 1, 4), this.maxRetryMs);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.running && expectedGeneration === this.generation) {
        void this.connectCycle(expectedGeneration);
      }
    }, delayMs);
  }
}

function readStoredSyncEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(VEYRA_SYNC_ENABLED_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
    return true;
  } catch {
    return true;
  }
}

let cachedSyncEnabled: boolean | null = null;
const syncEnabledListeners = new Set<() => void>();

function ensureSyncEnabledCached(): boolean {
  if (cachedSyncEnabled === null) {
    cachedSyncEnabled = readStoredSyncEnabled();
  }
  return cachedSyncEnabled;
}

function getVeyraFocusSyncEnabled(): boolean {
  return ensureSyncEnabledCached();
}

export function setVeyraFocusSyncEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  if (ensureSyncEnabledCached() === next) return;
  cachedSyncEnabled = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(VEYRA_SYNC_ENABLED_STORAGE_KEY, String(next));
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }
  for (const listener of syncEnabledListeners) {
    listener();
  }
  syncSharedControllerLifecycle();
}

function subscribeVeyraFocusSyncEnabled(listener: () => void): () => void {
  syncEnabledListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== VEYRA_SYNC_ENABLED_STORAGE_KEY) return;
    const next = readStoredSyncEnabled();
    if (cachedSyncEnabled === next) return;
    cachedSyncEnabled = next;
    for (const currentListener of syncEnabledListeners) {
      currentListener();
    }
    syncSharedControllerLifecycle();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    syncEnabledListeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function useVeyraFocusSyncEnabled(): boolean {
  return useSyncExternalStore(subscribeVeyraFocusSyncEnabled, getVeyraFocusSyncEnabled, () => true);
}

function isAutomatedTestRuntime(): boolean {
  return Boolean(import.meta.env.VITEST) || import.meta.env.MODE === "test";
}

let sharedController: VeyraFocusController | null = null;
let sharedSubscriberCount = 0;
let windowListenersAttached = false;

function handleWindowWake(): void {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    return;
  }
  sharedController?.nudgeReconnect();
}

function attachWindowWakeListeners(): void {
  if (windowListenersAttached || typeof window === "undefined") return;
  windowListenersAttached = true;
  window.addEventListener("focus", handleWindowWake);
  document.addEventListener("visibilitychange", handleWindowWake);
}

function detachWindowWakeListeners(): void {
  if (!windowListenersAttached || typeof window === "undefined") return;
  windowListenersAttached = false;
  window.removeEventListener("focus", handleWindowWake);
  document.removeEventListener("visibilitychange", handleWindowWake);
}

function getSharedController(): VeyraFocusController {
  if (!sharedController) {
    sharedController = new VeyraFocusController();
  }
  return sharedController;
}

function syncSharedControllerLifecycle(): void {
  const controller = getSharedController();
  if (sharedSubscriberCount > 0 && getVeyraFocusSyncEnabled() && !isAutomatedTestRuntime()) {
    attachWindowWakeListeners();
    controller.start();
  } else {
    detachWindowWakeListeners();
    controller.stop();
  }
}

function subscribeSharedVeyraFocusSnapshot(listener: () => void): () => void {
  const controller = getSharedController();
  const unsubscribe = controller.subscribe(listener);
  sharedSubscriberCount += 1;
  syncSharedControllerLifecycle();
  return () => {
    unsubscribe();
    sharedSubscriberCount = Math.max(0, sharedSubscriberCount - 1);
    syncSharedControllerLifecycle();
  };
}

function getSharedVeyraFocusSnapshot(): VeyraFocusSnapshot {
  if (!getVeyraFocusSyncEnabled() || isAutomatedTestRuntime()) {
    return IDLE_VEYRA_FOCUS_SNAPSHOT;
  }
  return getSharedController().getSnapshot();
}

export function useVeyraFocusSnapshot(): VeyraFocusSnapshot {
  return useSyncExternalStore(
    subscribeSharedVeyraFocusSnapshot,
    getSharedVeyraFocusSnapshot,
    () => IDLE_VEYRA_FOCUS_SNAPSHOT,
  );
}
