import { getCharacter } from "../character";
import { Companion } from "./components/Companion";

// Rendered per request, as the layout says: she isn't baked in at build.
export default function Page() {
  const { character, background } = getCharacter();
  return (
    <Companion
      character={character}
      room={background && { lamp: background.lamp }}
    />
  );
}
