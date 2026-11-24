import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  IDLE_VEYRA_FOCUS_SNAPSHOT,
  parseVeyraSseChunk,
  shouldRefreshForVeyraEvent,
  VeyraFocusController,
} from "./veyraFocusClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createSseStreamFixture() {
  const encoder = new TextEncoder();
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
    },
  });
  return {
    response: new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
    }),
    push(text: string) {
      controllerRef?.enqueue(encoder.encode(text));
    },
    close() {
      try {
        controllerRef?.close();
      } catch {
        // Stream may already be closed by abort.
      }
    },
  };
}

function createDeferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("veyraFocusClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses incremental SSE chunks, comments, JSON envelopes, and named events", () => {
    const first = parseVeyraSseChunk(
      "",
      ': connected\n\n: heartbeat\n\ndata: {"type":"focus.started","entity":"focus_session","id":"s1"}\n\nevent: focus.ended\ndata: ',
    );
    expect(first.events).toEqual([{ type: "focus.started", entity: "focus_session", id: "s1" }]);

    const second = parseVeyraSseChunk(first.remainder, "{}\n\nevent: ping\ndata: ok\n\n");
    expect(second.events).toEqual([{ type: "focus.ended" }]);
    expect(second.remainder).toBe("");
  });

  it("classifies SSE events into focus vs project refreshes", () => {
    expect(shouldRefreshForVeyraEvent({ type: "focus.started" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "focus.paused" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "focus.resumed" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "focus.stopped" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "focus.ended" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "block.completed" })).toEqual({
      refreshFocus: true,
      refreshProjects: false,
    });
    expect(shouldRefreshForVeyraEvent({ type: "project.updated" })).toEqual({
      refreshFocus: false,
      refreshProjects: true,
    });
    expect(shouldRefreshForVeyraEvent({ type: "ping" })).toEqual({
      refreshFocus: false,
      refreshProjects: false,
    });
  });

  it("syncs initial focus state and reacts live to SSE focus and project events", async () => {
    vi.useFakeTimers();

    const sse = createSseStreamFixture();
    let focusPayload: Record<string, unknown> = {
      activeSession: null,
      activeBlock: null,
      elapsedSeconds: 0,
    };
    let projectsPayload = {
      projects: [
        {
          id: "proj-veyra",
          name: "Veyra",
          color: "#8B5CF6",
          matchKeywords: ["Veyra"],
        },
      ],
    };

    const sseConnected = createDeferred();
    const fetchFn = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/focus")) {
        return jsonResponse(focusPayload);
      }
      if (url.endsWith("/api/projects")) {
        return jsonResponse(projectsPayload);
      }
      if (url.endsWith("/api/events/stream")) {
        sseConnected.resolve();
        return sse.response;
      }
      return new Response("Not Found", { status: 404 });
    });

    const controller = new VeyraFocusController({
      fetchFn,
      sseDebounceMs: 25,
    });
    const notifications: Array<ReturnType<VeyraFocusController["getSnapshot"]>> = [];
    const unsubscribe = controller.subscribe(() => {
      notifications.push(controller.getSnapshot());
    });

    controller.start();
    await sseConnected.promise;
    expect(controller.getSnapshot().connected).toBe(true);
    expect(controller.getSnapshot().activeBlock).toBeNull();

    // Start focus on Veyra via SSE.
    focusPayload = {
      activeSession: {
        id: "sess-1",
        blockId: "block-1",
        startedAt: "2026-11-24T18:00:00.000Z",
        endedAt: null,
      },
      activeBlock: {
        id: "block-1",
        title: "Build sidebar focus filter",
        projectId: "proj-veyra",
        status: "todo",
      },
      elapsedSeconds: 12,
    };
    sse.push('data: {"type":"focus.started","entity":"focus_session","id":"sess-1"}\n\n');
    await vi.advanceTimersByTimeAsync(30);

    expect(controller.getSnapshot().activeBlock?.title).toBe("Build sidebar focus filter");
    expect(controller.getSnapshot().activeProject?.name).toBe("Veyra");
    expect(controller.getSnapshot().activeProject?.color).toBe("#8B5CF6");

    // Project color updated via SSE.
    projectsPayload = {
      projects: [
        {
          id: "proj-veyra",
          name: "Veyra",
          color: "#2E9E6F",
          matchKeywords: ["Veyra"],
        },
      ],
    };
    sse.push('data: {"type":"project.updated","entity":"project","id":"proj-veyra"}\n\n');
    await vi.advanceTimersByTimeAsync(30);
    expect(controller.getSnapshot().activeProject?.color).toBe("#2E9E6F");

    // End focus via SSE.
    focusPayload = {
      activeSession: null,
      activeBlock: null,
      elapsedSeconds: 0,
    };
    sse.push('data: {"type":"focus.stopped","entity":"focus_session","id":"sess-1"}\n\n');
    await vi.advanceTimersByTimeAsync(30);
    expect(controller.getSnapshot().activeSession).toBeNull();
    expect(controller.getSnapshot().activeBlock).toBeNull();
    expect(controller.getSnapshot().activeProject).toBeNull();

    expect(notifications.length).toBeGreaterThanOrEqual(3);
    unsubscribe();
    controller.stop();
    sse.close();
  });

  it("stays quiet when Veyra is offline and clears stale focus if Veyra quits after disconnect", async () => {
    vi.useFakeTimers();

    const sse = createSseStreamFixture();
    let online = false;
    const sseConnected = createDeferred();

    const fetchFn = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
      if (!online) {
        throw new TypeError("fetch failed");
      }
      const url = String(input);
      if (url.endsWith("/api/focus")) {
        return jsonResponse({
          activeSession: {
            id: "sess-live",
            blockId: "block-live",
            startedAt: "2026-11-24T18:00:00.000Z",
            endedAt: null,
          },
          activeBlock: {
            id: "block-live",
            title: "Ship release",
            projectId: "proj-asklio",
          },
          elapsedSeconds: 5,
        });
      }
      if (url.endsWith("/api/projects")) {
        return jsonResponse({
          projects: [{ id: "proj-asklio", name: "askLio", color: "#3B4BD8" }],
        });
      }
      if (url.endsWith("/api/events/stream")) {
        sseConnected.resolve();
        return sse.response;
      }
      return new Response("Not Found", { status: 404 });
    });

    const controller = new VeyraFocusController({
      fetchFn,
      disconnectedBaseRetryMs: 100,
      reconnectBaseRetryMs: 100,
      maxRetryMs: 400,
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot()).toEqual(IDLE_VEYRA_FOCUS_SNAPSHOT);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Veyra comes online before the backoff timer fires.
    online = true;
    await vi.advanceTimersByTimeAsync(110);
    await sseConnected.promise;
    expect(controller.getSnapshot().connected).toBe(true);
    expect(controller.getSnapshot().activeProject?.name).toBe("askLio");

    // Veyra quits: SSE closes and subsequent reconnect probe fails -> stale focus clears.
    online = false;
    sse.close();
    await vi.advanceTimersByTimeAsync(150);
    expect(controller.getSnapshot()).toEqual(IDLE_VEYRA_FOCUS_SNAPSHOT);

    controller.stop();
  });
});
