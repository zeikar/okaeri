/**
 * Her model's stand-in: an OpenAI-compatible server on a loopback port, which
 * keeps every request it gets, whatever its path.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

type Message = { role: string; content: string };
type StubRequest = {
  path: string | undefined;
  kind: "line" | "face" | "extractor" | "summary";
  messages: Message[];
};

/** Her line in answer to `line`, so a test sees the reply to its own. */
export const replyTo = (line: string) => `You said: ${line}`;
export const SUMMARY = "They planted tomatoes on the balcony.";

export async function startStub() {
  const requests: StubRequest[] = [];
  const held = new Map<string, { received: boolean; closed: boolean }>();

  const server = createServer(async (request, response) => {
    const body = await text(request.setEncoding("utf8"));
    const messages: Message[] = body ? JSON.parse(body).messages : [];
    const kind = kindOf(messages);
    requests.push({ path: request.url, kind, messages });

    const line = messages.at(-1)?.content ?? "";
    const hold = held.get(line);
    if (hold) {
      hold.received = true;
      response.on("close", () => (hold.closed = true));
      return;
    }
    const content = {
      line: replyTo(line),
      face: '{"expression": "smile", "motion": null}',
      extractor: '{"items": []}',
      summary: JSON.stringify({ summary: SUMMARY }),
    }[kind];
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content },
            finish_reason: "stop",
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );

  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    /** Those of one kind: a face is asked for beside each line. */
    asked: (kind: StubRequest["kind"]) =>
      requests.filter((request) => request.kind === kind),
    /** Never answers `line`; says whether it came and its caller hung up. */
    hold(line: string) {
      const hold = { received: false, closed: false };
      held.set(line, hold);
      return hold;
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Told by the JSON a close's instructions ask for; her lines ask for none. */
function kindOf(messages: Message[]): StubRequest["kind"] {
  const instructions = messages[0]?.content ?? "";
  if (instructions.includes('{"items":')) return "extractor";
  if (instructions.includes('{"summary":')) return "summary";
  if (instructions.includes('{"expression":')) return "face";
  return "line";
}
