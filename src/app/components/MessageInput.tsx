import { useEffect, useState } from "react";

import { MAX_INPUT_CHARS } from "../api/chat-limits";

export function MessageInput({
  name,
  disabled,
  onSend,
  onTyping,
}: {
  /** Hers, for the placeholder. */
  name: string;
  disabled: boolean;
  onSend(text: string): void;
  /** Whether the user is writing: a draft in the focused field. Stable. */
  onTyping(typing: boolean): void;
}) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  // A field disabled while focused loses its focus without a blur event, so
  // it is let go here; else a draft kept through it would read as writing.
  const [wasDisabled, setWasDisabled] = useState(disabled);
  if (disabled !== wasDisabled) {
    setWasDisabled(disabled);
    if (disabled) setFocused(false);
  }
  const canSend = !disabled && draft.trim() !== "";
  const typing = canSend && focused;
  useEffect(() => onTyping(typing), [typing, onTyping]);

  return (
    <form
      className="flex w-full max-w-xl items-center gap-2 rounded-full border border-white/25 bg-white/10 py-1.5 pr-1.5 pl-5 backdrop-blur-md transition-colors focus-within:border-white/70 focus-within:bg-white/15 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-white/70 has-[input:disabled]:opacity-60"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend) return;
        onSend(draft);
        setDraft("");
      }}
    >
      <input
        aria-label="Message"
        placeholder={`Talk to ${name}`}
        className="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] text-white outline-none placeholder:text-white/60"
        value={draft}
        maxLength={MAX_INPUT_CHARS}
        disabled={disabled}
        onChange={(event) => {
          setDraft(event.target.value);
          // Typing means the field has focus, whatever events were missed.
          setFocused(true);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // Enter that commits a Korean or Japanese syllable must not also send,
        // or the syllable is left behind in the emptied input.
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.nativeEvent.isComposing) {
            event.preventDefault();
          }
        }}
      />
      <button
        type="submit"
        aria-label="Send"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:bg-white/15 disabled:text-white/60"
        disabled={!canSend}
      >
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          className="size-[18px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 16V4M5 9l5-5 5 5" />
        </svg>
      </button>
    </form>
  );
}
