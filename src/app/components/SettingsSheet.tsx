import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { CameraStatus } from "../hooks/useCamera";
import { changeMemory, type MemoryChange } from "../lib/memory-api";
import { MAX_ITEM_CHARS, type MemoryView } from "../lib/memory-view";
import { readSettings, saveSettings } from "../lib/settings-api";
import type { SettingsDraft, SettingsView } from "../lib/settings-view";

const INPUT =
  "rounded-full border border-stone-300 bg-white px-4 py-2 text-[14px] text-stone-800 placeholder:text-stone-400 focus:border-stone-500 focus:outline-none";
const BUTTON =
  "rounded-full bg-stone-800 px-4 py-2 text-[14px] text-white disabled:bg-stone-200 disabled:text-stone-400";

/** The camera setting, kept with the page, and how the camera is doing. */
export interface CameraControl {
  on: boolean;
  status: CameraStatus;
  set(on: boolean): void;
}

/**
 * The settings sheet: her model, character and location, her speaking first
 * and the camera, then the memory screen (docs/design.md 4.5). A sheet over
 * the stage, so opening it doesn't end the visit. Everything she is given
 * from earlier conversations is listed here, and each piece can be deleted; a
 * deletion is out of her next line.
 */
export function SettingsSheet({
  name,
  open,
  onClose,
  camera,
}: {
  /** The character's name: the sheet speaks of her by it, not a pronoun. */
  name: string;
  open: boolean;
  onClose: () => void;
  camera: CameraControl;
}) {
  const [memory, setMemory] = useState<MemoryView | null>(null);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  /** Runs a call to the server; false when it failed, and the sheet says why. */
  const attempt = useCallback(async (call: () => Promise<void>) => {
    setBusy(true);
    try {
      await call();
      setError(null);
      return true;
    } catch (callError) {
      setError(
        callError instanceof Error ? callError.message : String(callError),
      );
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const change = useCallback(
    (next: MemoryChange) =>
      attempt(async () => setMemory(await changeMemory(next))),
    [attempt],
  );
  const save = useCallback(
    (draft: SettingsDraft) => attempt(() => saveSettings(draft)),
    [attempt],
  );

  // Fresh each time it opens: a close may have finished meanwhile. Focus
  // goes back where it was when it closes.
  useEffect(() => {
    if (!open) return;
    const before =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    void attempt(async () => {
      const [nextMemory, nextSettings] = await Promise.all([
        changeMemory({ op: "read" }),
        readSettings(),
      ]);
      setMemory(nextMemory);
      setSettings(nextSettings);
    });
    sheetRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") keepFocusIn(sheetRef.current, event);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus();
    };
  }, [open, attempt, onClose]);

  return (
    <div
      className={`fixed inset-0 z-40 ${open ? "" : "pointer-events-none"}`}
      aria-hidden={!open}
    >
      <div
        className={`absolute inset-0 bg-stone-900/20 transition-opacity duration-200 motion-reduce:transition-none ${
          open ? "opacity-100" : "opacity-0"
        }`}
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        inert={!open}
        className={`absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col break-keep bg-white shadow-[-8px_0_24px_-12px_rgba(41,37,36,0.18)] outline-none transition-transform duration-300 ease-out motion-reduce:transition-none ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="flex items-center justify-between border-b border-stone-200 px-6 py-5">
          <h2
            id="settings-title"
            className="text-lg font-semibold text-stone-800"
          >
            Settings
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mr-2 rounded-full p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-stone-800"
          >
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
              <path
                d="M3.5 3.5l9 9m0-9l-9 9"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 pb-10">
          {error && (
            // Sticky, since what failed may be scrolled far below it.
            <p
              role="alert"
              className="sticky top-4 z-10 mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700"
            >
              {error}
            </p>
          )}
          {memory === null || settings === null ? (
            <p className="py-8 text-[14px] text-stone-500">
              {error ? "" : "Loading…"}
            </p>
          ) : (
            // Only while it is open: a typed key doesn't stay in the page,
            // nor a half-done confirm for the next opening.
            open && (
              <Contents
                name={name}
                memory={memory}
                settings={settings}
                busy={busy}
                change={change}
                save={save}
                camera={camera}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}

function Contents({
  name,
  memory,
  settings,
  busy,
  change,
  save,
  camera,
}: {
  name: string;
  memory: MemoryView;
  settings: SettingsView;
  busy: boolean;
  change: (next: MemoryChange) => Promise<boolean>;
  save: (draft: SettingsDraft) => Promise<boolean>;
  camera: CameraControl;
}) {
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const { speakFirst } = memory;

  return (
    <>
      <SettingsForm name={name} settings={settings} busy={busy} save={save} />

      <Setting
        id="speak-first"
        label="Speaks first"
        hint={
          speakFirst.lockedOff
            ? "Off while OKAERI_SPEAK_FIRST=off is set."
            : "Greets you when you come back, asks about what you left open, and may say something in a long silence."
        }
        on={speakFirst.on && !speakFirst.lockedOff}
        disabled={busy || speakFirst.lockedOff}
        onToggle={() => void change({ op: "speak-first", on: !speakFirst.on })}
      />
      <Setting
        id="camera"
        label="Sees you"
        hint={cameraHint(name, camera)}
        on={camera.on}
        disabled={false}
        onToggle={() => camera.set(!camera.on)}
      />

      <h3 className="mt-10 text-[15px] font-semibold text-stone-800">
        What {name} remembers
      </h3>

      <Section
        title="About you"
        empty={
          memory.items.length === 0
            ? `What ${name} picks up about you shows here once a conversation ends.`
            : null
        }
      >
        {memory.items.map((item) => (
          <Row
            key={item.id}
            label="Delete this memory"
            disabled={busy}
            onDelete={() =>
              void change({ op: "delete", kind: "item", id: item.id })
            }
            aside={shortDate(item.createdAt)}
          >
            {item.text}
          </Row>
        ))}
      </Section>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (text === "") return;
          void change({ op: "add", text }).then((ok) => {
            if (ok) setDraft("");
          });
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={MAX_ITEM_CHARS}
          placeholder={`Add something ${name} should know`}
          aria-label={`Add something ${name} should know`}
          className={`min-w-0 flex-1 ${INPUT}`}
        />
        <button
          type="submit"
          disabled={busy || draft.trim() === ""}
          className={BUTTON}
        >
          Add
        </button>
      </form>

      <Section
        title="Open threads"
        empty={
          memory.threads.length === 0
            ? `Things you mention that aren't settled yet, like an interview coming up, show here. ${name} asks about them later.`
            : null
        }
      >
        {memory.threads.map((thread) => (
          <Row
            key={thread.id}
            label="Delete this thread"
            disabled={busy}
            onDelete={() =>
              void change({ op: "delete", kind: "thread", id: thread.id })
            }
            aside={thread.date ? shortDate(localDay(thread.date)) : undefined}
          >
            {thread.text}
          </Row>
        ))}
      </Section>

      <Section
        title={`What you asked of ${name}`}
        empty={
          memory.requests.length === 0
            ? `When you ask ${name} to keep doing something, like calling you by a name, it shows here.`
            : null
        }
      >
        {memory.requests.map((request) => (
          <Row
            key={request.id}
            label="Delete this request"
            disabled={busy}
            onDelete={() =>
              void change({ op: "delete", kind: "request", id: request.id })
            }
          >
            “{request.text}”
          </Row>
        ))}
      </Section>

      <Section
        title="Conversations"
        empty={
          memory.sessions.length === 0
            ? `Your conversations with ${name} are kept here, each with its summary.`
            : null
        }
      >
        {memory.sessions.map((session) => (
          <li key={session.id} className="border-b border-stone-200 py-4">
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-[14px] font-medium text-stone-800">
                {longDate(session.startedAt)}
              </p>
              <p className="text-[13px] text-stone-500">
                {session.lines === 0
                  ? "Lines deleted"
                  : `${session.lines} ${session.lines === 1 ? "line" : "lines"}`}
              </p>
            </div>
            <SessionBody session={session} />
            {confirming === session.id ? (
              <div className="mt-3 flex items-center gap-3 text-[13px]">
                <span className="text-stone-600">
                  Delete its lines for good?
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void change({
                      op: "delete",
                      kind: "conversation",
                      id: session.id,
                    }).then(() => setConfirming(null))
                  }
                  className="font-medium text-red-700 hover:underline"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="text-stone-500 hover:text-stone-800"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap justify-end gap-x-4 gap-y-1 text-[13px]">
                {session.status === "stuck" && (
                  <TextButton
                    disabled={busy}
                    onClick={() => void change({ op: "retry", id: session.id })}
                  >
                    Retry
                  </TextButton>
                )}
                {session.summary !== null && (
                  <TextButton
                    disabled={busy}
                    onClick={() =>
                      void change({
                        op: "delete",
                        kind: "summary",
                        id: session.id,
                      })
                    }
                  >
                    Delete summary
                  </TextButton>
                )}
                {session.status !== "open" && session.lines > 0 && (
                  <TextButton
                    disabled={busy}
                    onClick={() => setConfirming(session.id)}
                  >
                    Delete conversation
                  </TextButton>
                )}
              </div>
            )}
          </li>
        ))}
      </Section>
    </>
  );
}

/**
 * Her model, character and location. They are read at startup, so saving them
 * restarts the app.
 */
function SettingsForm({
  name,
  settings,
  busy,
  save,
}: {
  name: string;
  settings: SettingsView;
  busy: boolean;
  save: (draft: SettingsDraft) => Promise<boolean>;
}) {
  const { llm } = settings;
  const [provider, setProvider] = useState(llm.provider);
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState(llm.baseURL);
  const [model, setModel] = useState(llm.model);
  const [contextTokens, setContextTokens] = useState(llm.contextTokens);
  const [character, setCharacter] = useState(settings.character);
  const [location, setLocation] = useState(settings.location);
  const [saved, setSaved] = useState(false);

  if (saved) {
    return (
      <p
        role="status"
        className="border-b border-stone-200 py-8 text-[14px] text-stone-800"
      >
        Saved. okaeri is restarting…
      </p>
    );
  }

  const modelDraft: SettingsDraft["llm"] =
    provider === "openai"
      ? { provider, apiKey }
      : { provider, baseURL, model, contextTokens };
  // Sent back untouched, what the environment supplies would be stored, or
  // refused for the key that isn't shown.
  const leftToEnvironment =
    llm.source === "environment" &&
    provider === llm.provider &&
    apiKey === "" &&
    baseURL === llm.baseURL &&
    model === llm.model &&
    contextTokens === llm.contextTokens;

  return (
    <form
      className="border-b border-stone-200 pb-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save({
          llm: leftToEnvironment ? undefined : modelDraft,
          character,
          location,
        }).then(setSaved);
      }}
    >
      <Section title="Model" empty={null}>
        {llm.source === "environment" && (
          <li className="mt-1 text-[13px] leading-relaxed text-stone-500">
            Set by the environment now. What you save here is used instead.
          </li>
        )}
        {llm.source === "unreadable" && (
          <li className="mt-1 text-[13px] leading-relaxed text-stone-500">
            What was saved couldn&apos;t be read. Enter your key or your server
            again.
          </li>
        )}
        <li
          role="radiogroup"
          aria-label="Model"
          className="mt-2 flex gap-6 text-[14px] text-stone-800"
        >
          {(["openai", "local"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="provider"
                checked={provider === value}
                onChange={() => setProvider(value)}
                className="size-4 accent-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-800"
              />
              {value === "openai" ? "OpenAI" : "Local server"}
            </label>
          ))}
        </li>
        {provider === "local" && llm.keyStored && (
          <li className="mt-2 text-[13px] leading-relaxed text-stone-500">
            Saving a local server removes your saved OpenAI key.
          </li>
        )}
        {provider === "openai" ? (
          <Field
            id="openai-key"
            label="OpenAI key"
            hint={llm.keyStored ? "Saved. Leave it empty to keep it." : null}
          >
            <input
              id="openai-key"
              aria-describedby="openai-key-hint"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              className={`w-full ${INPUT}`}
            />
          </Field>
        ) : (
          <>
            <Field id="base-url" label="Base URL">
              <input
                id="base-url"
                value={baseURL}
                onChange={(event) => setBaseURL(event.target.value)}
                placeholder="http://127.0.0.1:11434/v1"
                spellCheck={false}
                className={`w-full ${INPUT}`}
              />
            </Field>
            <Field id="model-name" label="Model name">
              <input
                id="model-name"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="qwen3:8b"
                spellCheck={false}
                className={`w-full ${INPUT}`}
              />
            </Field>
            <Field
              id="context-size"
              label="Context size"
              hint="In tokens, the same as the server is set to. Empty, it is 4096."
            >
              <input
                id="context-size"
                aria-describedby="context-size-hint"
                value={contextTokens}
                onChange={(event) => setContextTokens(event.target.value)}
                placeholder="4096"
                inputMode="numeric"
                className={`w-full ${INPUT}`}
              />
            </Field>
          </>
        )}
      </Section>

      <Section title="Character and location" empty={null}>
        <Field id="character" label="Character">
          <div className="relative">
            <select
              id="character"
              value={character}
              onChange={(event) => setCharacter(event.target.value)}
              className={`w-full appearance-none pr-10 ${INPUT}`}
            >
              {settings.characters.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <svg
              viewBox="0 0 16 16"
              className="pointer-events-none absolute top-1/2 right-4 size-3.5 -translate-y-1/2 text-stone-500"
              aria-hidden="true"
            >
              <path
                d="M3.5 6l4.5 4.5L12.5 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </Field>
        <Field
          id="location"
          label="Location"
          hint={`Your latitude and longitude, for the weather in ${name}'s window. It is sent to Open-Meteo, rounded to about a kilometre. Empty, nothing is sent.`}
        >
          <input
            id="location"
            aria-describedby="location-hint"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="37.57,126.98"
            className={`w-full ${INPUT}`}
          />
        </Field>
      </Section>

      <div className="mt-6 flex items-center gap-6">
        <p className="flex-1 text-[13px] leading-relaxed text-stone-500">
          Saving restarts okaeri. A conversation whose memory isn&apos;t
          finished yet is read by the model chosen here.
        </p>
        <button type="submit" disabled={busy} className={BUTTON}>
          Save
        </button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  /** The control's; its hint's is this with `-hint`. */
  id: string;
  label: string;
  hint?: string | null;
  children: ReactNode;
}) {
  return (
    <li className="mt-3">
      <label htmlFor={id} className="mb-1.5 block text-[14px] text-stone-800">
        {label}
      </label>
      {children}
      {hint && (
        <p
          id={`${id}-hint`}
          className="mt-1.5 text-[13px] leading-relaxed text-stone-500"
        >
          {hint}
        </p>
      )}
    </li>
  );
}

function SessionBody({ session }: { session: MemoryView["sessions"][number] }) {
  if (session.status === "open") {
    return <p className="mt-1 text-[13px] text-stone-500">Not closed yet</p>;
  }
  if (session.status === "closing") {
    return <p className="mt-1 text-[13px] text-stone-500">Summarizing…</p>;
  }
  if (session.status === "stuck") {
    return (
      <p className="mt-1 text-[13px] text-amber-700">
        Couldn&apos;t be summarized after three tries.
      </p>
    );
  }
  return session.summary === null ? (
    <p className="mt-1 text-[13px] text-stone-400">No summary</p>
  ) : (
    <p className="mt-1.5 text-[14px] leading-relaxed text-stone-700">
      {session.summary}
    </p>
  );
}

/** What the camera row says: what turning it on does, or why it isn't on. */
function cameraHint(name: string, { on, status }: CameraControl): string {
  if (on && status === "denied") {
    return "The camera was blocked. Allow it for okaeri in System Settings, under Privacy & Security.";
  }
  if (on && status === "unavailable") return "No camera was found.";
  if (on && status === "failed") {
    return "The camera didn't start. Turn it off and on to try again.";
  }
  return `With the camera on, ${name} looks at you where you are and notices when you step away and come back. The video stays on this computer.`;
}

function Setting({
  id,
  label,
  hint,
  on,
  disabled,
  onToggle,
}: {
  id: string;
  label: string;
  hint: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-stone-200 py-5">
      <div>
        <p id={id} className="text-[15px] font-medium text-stone-800">
          {label}
        </p>
        <p className="mt-1 text-[13px] leading-relaxed text-stone-500">
          {hint}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-labelledby={id}
        aria-checked={on}
        disabled={disabled}
        onClick={onToggle}
        className={`relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-800 disabled:opacity-50 motion-reduce:transition-none ${
          on ? "bg-stone-800" : "bg-stone-300"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${
            on ? "translate-x-4" : ""
          }`}
        />
      </button>
    </div>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string | null;
  children: ReactNode;
}) {
  return (
    <section className="mt-7">
      <h4 className="text-[13px] font-medium text-stone-500">{title}</h4>
      {empty ? (
        <p className="mt-2 text-[13px] leading-relaxed text-stone-400">
          {empty}
        </p>
      ) : (
        <ul className="mt-1">{children}</ul>
      )}
    </section>
  );
}

function Row({
  children,
  aside,
  label,
  disabled,
  onDelete,
}: {
  children: ReactNode;
  aside?: string;
  label: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-baseline gap-3 border-b border-stone-200 py-2.5">
      <span className="min-w-0 flex-1 text-[14px] leading-relaxed text-stone-800">
        {children}
      </span>
      {aside && (
        <span className="shrink-0 text-[12px] text-stone-400">{aside}</span>
      )}
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onDelete}
        className="-mr-1 shrink-0 self-center rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 focus-visible:text-stone-700 focus-visible:outline-2 focus-visible:outline-stone-800"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
          <path
            d="M4 4l8 8m0-8l-8 8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </li>
  );
}

function TextButton({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="text-stone-500 hover:text-stone-800 hover:underline focus-visible:outline-2 focus-visible:outline-stone-800 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** Tab and Shift-Tab go round the sheet's controls, not out behind it. */
function keepFocusIn(sheet: HTMLElement | null, event: KeyboardEvent): void {
  if (!sheet) return;
  const controls = [
    ...sheet.querySelectorAll<HTMLElement>("button, input, select"),
  ].filter((control) => !control.hasAttribute("disabled"));
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  // Focus on a control that went away (a deleted row) fell out of the sheet.
  if (!sheet.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && (active === first || active === sheet)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/** `Dec 9` */
function shortDate(at: number): string {
  return new Date(at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

/** `Dec 15, 21:00` */
function longDate(at: number): string {
  const day = shortDate(at);
  const time = new Date(at).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

/** A thread's `YYYY-MM-DD` at local midnight. */
function localDay(date: string): number {
  return new Date(`${date}T00:00`).getTime();
}
