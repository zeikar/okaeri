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
  type Character,
  type Charivo,
  type ConversationBrain,
  type RenderManager,
} from "@charivo/core";
import { createTTSManager } from "@charivo/tts";

import { CLIENT_LLM_TIMEOUT_MS, MAX_HISTORY_TURNS } from "../api/chat-limits";
import { RETURN_AFTER_MS, SILENCE_MS } from "../../conversation/speak-policy";
import { LEASE_RENEW_MS } from "../../server/lease";
import {
  claimLease,
  OpenElsewhereError,
  reportLeaving,
  reportMoment,
  reportSettled,
} from "../lib/server-reports";
import { gateVoice, mayPlayAudio } from "../lib/audio-gate";
import { loadTTSPlayer } from "../lib/tts-player";

export type CompanionStatus = "loading" | "idle" | "thinking" | "speaking";

/** What one run of the setup effect built; replaced whole on a remount. */
interface Stage {
  brain: ConversationBrain;
  /**
   * Switches her model's loop (a model without it stays in Idle), and holds
   * her eyes on the user, or with `false` lets them go where the loop
   * and her idle take them.
   */
  pose(loop: Loop, eyesOnUser: boolean): void;
}

/**
 * The loops her model may declare (characters/README.md): one to listen
 * while the user writes, one to think while her reply is on its way. A model
 * without them stays in Idle.
 */
type Loop = "Idle" | "Listening" | "Thinking";

export interface Companion {
  status: CompanionStatus;
  /**
   * True once this tab has her: it comes in by itself when the stage is
   * ready and the tab is seen, and her greeting may follow.
   */
  entered: boolean;
  /**
   * She is open in another tab: entering was refused, or the other tab took
   * her over. `enter(true)` takes her back.
   */
  elsewhere: boolean;
  caption: string;
  error: string | null;
  /**
   * Takes this tab's lease, from another tab with `takeOver` ("Open here"),
   * then she greets if the server says so. Called by itself when the page
   * is first looked at.
   */
  enter(takeOver?: boolean): Promise<void>;
  /** A typed line. It cuts her line in progress, since the latest input wins. */
  send(text: string): void;
  /** Whether the user is writing to her: she listens while they are. */
  setTyping(typing: boolean): void;
}

/** Where the page loads her model from (characters/README.md). */
const MODEL_URL = "/api/character/model";

export function useCompanion({
  canvasContainerRef,
  character,
}: {
  canvasContainerRef: RefObject<HTMLDivElement | null>;
  character: Character;
}): Companion {
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [audioActive, setAudioActive] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [typing, setTyping] = useState(false);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(true);
  const [elsewhere, setElsewhere] = useState(false);
  // This tab's id for the lease (docs/design.md 3): one tab talks to her.
  const [tab] = useState(() => crypto.randomUUID());
  // Bumped after a silence tick, so the next one is armed.
  const [silenceTicks, setSilenceTicks] = useState(0);

  const stageRef = useRef<Stage | null>(null);
  // Read synchronously, so she cannot enter twice at once.
  const enteringRef = useRef(false);
  const takeOverAskedRef = useRef(false);
  // Read by callbacks that outlive a render: a cue that arrives after this
  // tab lost the lease is dropped.
  const enteredRef = useRef(false);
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
    let removeGestureListeners = () => {};

    const setup = async () => {
      try {
        // Started first, because trying the local voice can take as long as
        // loading its model. Awaited below; a failure before that must not
        // also surface as an unhandled rejection.
        // The page's `lang` is hers (layout.tsx).
        const ttsPlayerReady = loadTTSPlayer(
          ttsTrial.signal,
          document.documentElement.lang,
        );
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
        const iki = createIkiRenderer({ canvas });
        renderManager = createRenderManager(iki);
        await renderManager.initialize();
        await renderManager.loadModel(MODEL_URL);
        if (disposed) {
          await destroyOrphanRenderManager();
          return;
        }

        // Directions go at the default system role: the route speaks to
        // OpenAI, which keeps them in place (ikiru's `directionRole: "user"`
        // was for Gemini, docs/design.md 2).
        const llm = createLLMManager(
          createRemoteLLMClient({
            // The tab rides in the address: the client sends no headers.
            apiEndpoint: `/api/chat?tab=${tab}`,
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
        const tts = gateVoice(createTTSManager(ttsPlayer));
        const instance = createCharivo({
          renderer: renderManager,
          brain,
          tts,
          character,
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

        // Her voice opens now if the page may already play sound, else at
        // the user's first click, tap or key on the page; until then her
        // lines are captions only. Only an event the browser counts as a
        // gesture opens it (not Escape or a lone Shift, not a touch's
        // pointerdown), since contexts made outside one stay suspended.
        const openVoice = () => {
          removeGestureListeners();
          tts.prepareAudio().catch((prepareError: unknown) => {
            console.error("Failed to open her voice:", prepareError);
            if (!disposed) setError(getErrorMessage(prepareError));
          });
        };
        const onGesture = () => {
          if (navigator.userActivation && !navigator.userActivation.isActive)
            return;
          openVoice();
        };
        if (mayPlayAudio()) openVoice();
        else {
          const events = ["pointerdown", "pointerup", "keydown"] as const;
          for (const type of events)
            window.addEventListener(type, onGesture, true);
          removeGestureListeners = () => {
            for (const type of events)
              window.removeEventListener(type, onGesture, true);
          };
        }

        stageRef.current = {
          brain,
          pose(loop, eyesOnUser) {
            iki.setLoop(loop);
            // The middle of the gaze range is straight out of the screen.
            if (eyesOnUser) iki.lookAt({ x: 0, y: 0 });
            else iki.clearGaze();
          },
        };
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
      removeGestureListeners();
      stageRef.current = null;
      enteringRef.current = false;
      enteredRef.current = false;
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
  }, [canvasContainerRef, character, tab]);

  // Another tab took her over: she stops, and this tab goes back to its
  // cover, which offers to take her back.
  const lose = useCallback(() => {
    if (!enteredRef.current) return;
    enteredRef.current = false;
    enteringRef.current = false;
    stageRef.current?.brain.interrupt().catch((interruptError: unknown) => {
      console.error("Failed to stop her line:", interruptError);
    });
    setEntered(false);
    setElsewhere(true);
    setError(null);
  }, []);

  // Renews the lease; lost, this tab gives her up. A failed renewal changes
  // nothing, since the lease outlives many of them.
  const checkLease = useCallback(() => {
    claimLease(tab, "renew")
      .then((held) => {
        if (!held) lose();
      })
      .catch((renewError: unknown) => {
        if (renewError instanceof OpenElsewhereError) lose();
        else console.error("Failed to renew the lease:", renewError);
      });
  }, [lose, tab]);

  const submit = useCallback(
    (input: BrainInput) => {
      const stage = stageRef.current;
      if (!stage) return;
      const turn = ++latestTurnRef.current;
      setWaiting(true);
      setError(null);
      const brainTurn = stage.brain.submit(input);
      void brainTurn.done.then((result) => {
        // The server writes her line only once it hears how the turn settled.
        reportSettled(tab, brainTurn.id, result);
        if (stageRef.current !== stage || latestTurnRef.current !== turn)
          return;
        setWaiting(false);
        if (result.status === "failed") {
          console.error(`Her line failed at ${result.stage}:`, result.error);
          // Refused because another tab took her over: the cover
          // already says so. The chat client doesn't say why a request was
          // refused, so the lease is checked now rather than at its renewal.
          if (enteredRef.current) setError(result.error.message);
          checkLease();
        }
      });
    },
    [checkLease, tab],
  );

  /**
   * Asks the server whether she speaks at this moment, and hands her cue to
   * the brain. Dropped if the user spoke meanwhile, so it never talks over
   * their line or cuts her reply to it.
   */
  const speakIfCued = useCallback(
    async (event: "enter" | "return" | "silence") => {
      const stage = stageRef.current;
      if (!stage) return;
      const turnBefore = latestTurnRef.current;
      let cue: string | null = null;
      try {
        cue = await reportMoment(tab, event);
      } catch (reportError) {
        if (reportError instanceof OpenElsewhereError) {
          lose();
          return;
        }
        console.error(`Failed to report the ${event}:`, reportError);
      }
      // The user spoke meanwhile, the tab was hidden, or another tab took
      // her over: no talking over their line, and nothing said to an empty
      // room.
      if (
        cue === null ||
        !enteredRef.current ||
        stageRef.current !== stage ||
        latestTurnRef.current !== turnBefore ||
        document.hidden
      ) {
        return;
      }
      submit({ kind: "direction", text: cue });
    },
    [lose, submit, tab],
  );

  const enter = useCallback(
    async (takeOver = false) => {
      const stage = stageRef.current;
      if (!stage) return;
      if (enteringRef.current) {
        // "Open here" clicked while a plain try (on focus) is in flight:
        // taken up if that try is refused. Once she is here, there is
        // nothing to take.
        if (takeOver && !enteredRef.current) takeOverAskedRef.current = true;
        return;
      }
      enteringRef.current = true;
      // Without an answer she is let in: the entry that follows keeps the lease
      // if no other tab took it last, and otherwise sends her back here.
      let held = true;
      let take = takeOver;
      for (;;) {
        try {
          held = await claimLease(tab, "claim", take);
        } catch (claimError) {
          console.error("Failed to claim the lease:", claimError);
        }
        if (held || take || !takeOverAskedRef.current) break;
        take = true;
      }
      takeOverAskedRef.current = false;
      if (stageRef.current !== stage || !held) {
        enteringRef.current = false;
        setElsewhere(!held);
        return;
      }
      setElsewhere(false);
      enteredRef.current = true;
      setEntered(true);
      // The server closes what an earlier tab left open and decides whether
      // she speaks first, which can wait on a close still running; she shows
      // as idle meanwhile. Without an answer she stays quiet and still talks.
      await speakIfCued("enter");
    },
    [speakIfCued, tab],
  );

  // She comes in by herself once the stage is ready and the page is looked
  // at: visible and focused, so a tab opened in the background or a window
  // left behind others doesn't start a visit nobody sees. A tab she is open
  // elsewhere for tries again, never taking her, each time it is focused,
  // so it comes in once the other tab has closed.
  useEffect(() => {
    if (!ready || entered) return;
    const lookedAt = () => !document.hidden && document.hasFocus();
    if (!elsewhere && lookedAt()) {
      void enter();
      return;
    }
    const onLook = () => {
      if (lookedAt()) void enter();
    };
    window.addEventListener("focus", onLook);
    document.addEventListener("visibilitychange", onLook);
    return () => {
      window.removeEventListener("focus", onLook);
      document.removeEventListener("visibilitychange", onLook);
    };
  }, [ready, entered, elsewhere, enter]);

  // The lease is renewed while she is open here.
  useEffect(() => {
    if (!entered) return;
    const timer = setInterval(checkLease, LEASE_RENEW_MS);
    return () => clearInterval(timer);
  }, [entered, checkLease]);

  // A tab hidden a while greets like an entry when it comes back; a hidden
  // one makes no silence remarks.
  useEffect(() => {
    if (!entered) return;
    setVisible(!document.hidden);
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        setVisible(false);
        return;
      }
      setVisible(true);
      if (hiddenAt !== null && Date.now() - hiddenAt >= RETURN_AFTER_MS) {
        void speakIfCued("return");
      }
      hiddenAt = null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [entered, speakIfCued]);

  const idle =
    ready && entered && visible && !waiting && !audioActive && !typing;

  // Open, visible and quiet for SILENCE_MS: the server decides whether she
  // says something (its interval and the unanswered cap). Any line, her
  // speaking, or the user writing to her rearms it, so she never breaks a
  // silence the user is filling.
  useEffect(() => {
    if (!idle) return;
    const timer = setTimeout(() => {
      void speakIfCued("silence").finally(() => setSilenceTicks((n) => n + 1));
    }, SILENCE_MS);
    return () => clearTimeout(timer);
  }, [idle, silenceTicks, speakIfCued]);

  // Leaving the page (closing the tab, reloading) ends the session now
  // rather than N minutes later.
  useEffect(() => {
    if (!entered) return;
    const onPageHide = (event: PageTransitionEvent) => {
      // A page kept for back/forward comes back mid-visit with its stage
      // as it was, so its session stays open.
      if (event.persisted) return;
      reportLeaving(tab).catch((reportError: unknown) => {
        console.error("Failed to report leaving:", reportError);
      });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [entered, tab]);

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed !== "") submit({ kind: "user", text: trimmed });
    },
    [submit],
  );

  // She listens while the user writes and thinks while her reply is on its
  // way; speaking, she is at rest, her mouth moving with her voice. Her eyes
  // stay on the user, but while she thinks, when they may wander off.
  const loop: Loop = !ready
    ? "Idle"
    : waiting
      ? "Thinking"
      : typing && !audioActive
        ? "Listening"
        : "Idle";
  useEffect(() => {
    stageRef.current?.pose(loop, loop !== "Thinking");
  }, [loop, ready]);

  let status: CompanionStatus = "idle";
  if (!ready) status = "loading";
  else if (audioActive) status = "speaking";
  else if (waiting) status = "thinking";

  return {
    status,
    entered,
    elsewhere,
    caption,
    error,
    enter,
    send,
    setTyping,
  };
}
