import { useState } from "react";

import { MAX_INPUT_CHARS } from "../api/chat-limits";

export function MessageInput({
  disabled,
  onSend,
}: {
  disabled: boolean;
  onSend(text: string): void;
}) {
  const [draft, setDraft] = useState("");
  const canSend = !disabled && draft.trim() !== "";

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend) return;
        onSend(draft);
        setDraft("");
      }}
    >
      <input
        aria-label="Message"
        className="min-w-0 flex-1 rounded-full border border-stone-300 bg-white px-4 py-2.5 text-[15px] outline-none focus:border-stone-500 disabled:bg-stone-100"
        value={draft}
        maxLength={MAX_INPUT_CHARS}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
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
        className="rounded-full bg-stone-800 px-5 py-2.5 text-[15px] text-white disabled:bg-stone-300"
        disabled={!canSend}
      >
        Send
      </button>
    </form>
  );
}
