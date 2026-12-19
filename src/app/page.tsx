import { getCharacter } from "../character";
import { Companion } from "./components/Companion";

// Not baked in at build: OKAERI_CHARACTER picks her when the server starts.
export const dynamic = "force-dynamic";

export default function Page() {
  return <Companion character={getCharacter().character} />;
}
