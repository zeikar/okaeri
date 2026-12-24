import { useEffect, useState } from "react";

/** The download takes minutes, so when it is seen matters little. */
const POLL_MS = 60_000;

/** Offers the restart into a newer version, once main has downloaded one. */
export function UpdateButton() {
  const [version, setVersion] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    const ask = async () => {
      const response = await fetch("/api/update");
      if (!response.ok) throw new Error(`/api/update: ${response.status}`);
      const body = (await response.json()) as { version: string | null };
      setVersion(body.version);
    };
    const poll = () =>
      void ask().catch((error: unknown) => {
        console.error("Failed to ask for an update:", error);
      });
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  if (version === null) return null;
  return (
    <button
      type="button"
      disabled={restarting}
      title={`okaeri ${version} is ready`}
      onClick={() => {
        setRestarting(true);
        fetch("/api/update", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        })
          .then((response) => {
            if (!response.ok) throw new Error(`answered ${response.status}`);
          })
          .catch((error: unknown) => {
            console.error("Failed to restart into the update:", error);
            setRestarting(false);
          });
      }}
      className="rounded-full bg-white px-4 py-1.5 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
    >
      {restarting ? "Restarting…" : "Restart to update"}
    </button>
  );
}
