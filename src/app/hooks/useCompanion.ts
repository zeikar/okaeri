"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  createCharivo,
  getErrorMessage,
  type BrainInput,
  type BuiltInTTSManager,
  type Charivo,
  type ConversationBrain,
  type RenderManager,
} from "@charivo/core";
import { createTTSManager } from "@charivo/tts";

import { CHARACTER, MODEL_PATH } from "../../character";
import { CLIENT_LLM_TIMEOUT_MS, MAX_HISTORY_TURNS } from "../api/chat-limits";
import {
  reportEntry,
  reportLeaving,
  reportSettled,
} from "../lib/server-reports";
import { loadTTSPlayer } from "../lib/tts-player";

export type CompanionStatus = "loading" | "idle" | "thinking" | "speaking";

/** What one run of the setup effect built; replaced whole on a remount. */
interface Stage {
  brain: ConversationBrain;
  tts: BuiltInTTSManager;
}

export interface Companion {
  status: CompanionStatus;
  /** True once the entry click has unlocked audio; her greeting may follow. */
  entered: boolean;
  caption: string;
  error: string | null;
  /** The entry click: unlocks audio, then she greets if the server says so. */
  enter(): Promise<void>;
  /** A typed line. It cuts her line in progress, since the latest input wins. */
  send(text: string): void;
}

export function useCompanion({
  canvasContainerRef,
}: {
  canvasContainerRef: RefObject<HTMLDivElement | null>;
}): Companion {
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [audioActive, setAudioActive] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);

  const stageRef = useRef<Stage | null>(null);
  // Read synchronously, so a double click cannot enter twice.
  const enteringRef = useRef(false);
  // Only the latest input's outcome is shown: an older one settles `cancelled`
  // when a newer one retires it.
  const latestTurnRef = useRef(0);

  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;

    // Iki sizes its drawing buffer to the canvas's CSS box, so the canvas
    // fills the stage's.
    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.replaceChildren(canvas);

    let disposed = false;
    let renderManager: RenderManager | null = null;
    let charivo: Charivo | null = null;

    // Before createCharivo the render manager has no owner to destroy it.
    const destroyOrphanRenderManager = async () => {
      try {
        await renderManager?.destroy();
      } catch (destroyError) {
        console.error("Failed to destroy the renderer:", destroyError);
      }
    };

    const ttsTrial = new AbortController();

    const setup = async () => {
      try {
        // Started first, because trying the local voice can take as long as
        // loading its model. Awaited below; a failure before that must not
        // also surface as an unhandled rejection.
        const ttsPlayerReady = loadTTSPlayer(ttsTrial.signal);
        ttsPlayerReady.catch(() => {});

        // Loaded on the client only: the Iki renderer reaches for browser
        // globals as its module loads.
        const [
          { createIkiRenderer },
          { createRenderManager },
          { createLLMManager, createCascadeBrain },
          { createRemoteLLMClient },
        ] = await Promise.all([
          import("@charivo/render-iki"),
          import("@charivo/render"),
          import("@charivo/llm"),
          import("@charivo/llm/remote"),
        ]);
        if (disposed) return;

        // No canvas option, so she doesn't follow the mouse.
        renderManager = createRenderManager(createIkiRenderer({ canvas }));
        await renderManager.initialize();
        await renderManager.loadModel(MODEL_PATH);
        if (disposed) {
          await destroyOrphanRenderManager();
          return;
        }

        // Directions go at the default system role: the route speaks to
        // OpenAI, which keeps them in place (ikiru's `directionRole: "user"`
        // was for Gemini, docs/plan.md 2).
        const llm = createLLMManager(
          createRemoteLLMClient({
            apiEndpoint: "/api/chat",
            timeoutMs: CLIENT_LLM_TIMEOUT_MS,
          }),
          { maxHistoryTurns: MAX_HISTORY_TURNS },
        );
        const brain = createCascadeBrain(llm);

        const ttsPlayer = await ttsPlayerReady;
        if (disposed) {
          await destroyOrphanRenderManager();
          return;
        }

        // No await from here to the ready flag: once Charivo exists the
        // cleanup owns every manager through charivo.dispose(), and nothing
        // in between can be left half-built by a cleanup that runs mid-way.
        const tts = createTTSManager(ttsPlayer);
        const instance = createCharivo({
          renderer: renderManager,
          brain,
          tts,
          character: CHARACTER,
        });
        charivo = instance;

        instance.on("tts:audio:start", () => {
          if (!disposed) setAudioActive(true);
        });
        instance.on("tts:audio:end", () => {
          if (!disposed) setAudioActive(false);
        });
        instance.on("performance:start", ({ origin, text }) => {
          if (origin !== "cascade" || text === undefined || disposed) return;
          setWaiting(false);
          setCaption(text);
        });

        stageRef.current = { brain, tts };
        setError(null);
        setReady(true);
      } catch (setupError) {
        if (!charivo) await destroyOrphanRenderManager();
        if (!disposed) {
          console.error("Failed to set up the stage:", setupError);
          setError(getErrorMessage(setupError));
        }
      }
    };

    void setup();

    return () => {
      disposed = true;
      ttsTrial.abort();
      stageRef.current = null;
      // A new stage needs its own entry click to unlock its audio.
      enteringRef.current = false;
      setEntered(false);
      setReady(false);
      setAudioActive(false);
      setWaiting(false);
      setCaption("");
      if (container.contains(canvas)) container.removeChild(canvas);

      // Setup still running: it sees `disposed` at its next check and
      // destroys the render manager itself.
      if (!charivo) return;
      // Stops and disposes TTS and destroys the render manager, each even
      // when an earlier step failed.
      charivo.dispose().catch((disposeError: unknown) => {
        console.error("Failed to dispose Charivo:", disposeError);
      });
    };
  }, [canvasContainerRef]);

  const submit = useCallback((input: BrainInput) => {
    const stage = stageRef.current;
    if (!stage) return;
    const turn = ++latestTurnRef.current;
    setWaiting(true);
    setError(null);
    const brainTurn = stage.brain.submit(input);
    void brainTurn.done.then((result) => {
      // The server writes her line only once it hears how the turn settled.
      reportSettled(brainTurn.id, result);
      if (stageRef.current !== stage || latestTurnRef.current !== turn) return;
      setWaiting(false);
      if (result.status === "failed") {
        console.error(`Her line failed at ${result.stage}:`, result.error);
        setError(result.error.message);
      }
    });
  }, []);

  const enter = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage || enteringRef.current) return;
    enteringRef.current = true;
    try {
      // The click is the user gesture the browser needs before it plays audio.
      await stage.tts.prepareAudio();
    } catch (prepareError) {
      enteringRef.current = false;
      setError(getErrorMessage(prepareError));
      return;
    }
    if (stageRef.current !== stage) {
      enteringRef.current = false;
      return;
    }
    setEntered(true);
    // The server closes what an earlier tab left open and decides whether
    // she speaks first, which can wait on a close still running; she shows
    // as idle meanwhile. Without an answer she stays quiet and still talks.
    const turnBefore = latestTurnRef.current;
    let cue: string | null = null;
    try {
      cue = await reportEntry();
    } catch (reportError) {
      console.error("Failed to report the entry:", reportError);
    }
    // The user spoke first: her greeting would talk over their line.
    if (
      cue === null ||
      stageRef.current !== stage ||
      latestTurnRef.current !== turnBefore
    ) {
      return;
    }
    submit({ kind: "direction", text: cue });
  }, [submit]);

  // Leaving the page (closing the tab, reloading) ends the session now
  // rather than N minutes later.
  useEffect(() => {
    if (!entered) return;
    const onPageHide = (event: PageTransitionEvent) => {
      // A page kept for back/forward comes back mid-visit with its stage
      // as it was, so its session stays open.
      if (event.persisted) return;
      reportLeaving().catch((reportError: unknown) => {
        console.error("Failed to report leaving:", reportError);
      });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [entered]);

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed !== "") submit({ kind: "user", text: trimmed });
    },
    [submit],
  );

  let status: CompanionStatus = "idle";
  if (!ready) status = "loading";
  else if (audioActive) status = "speaking";
  else if (waiting) status = "thinking";

  return { status, entered, caption, error, enter, send };
}
