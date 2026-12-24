import { useLocalSearchParams } from "expo-router";

import { FirstWinSession } from "../src/components/first-win/first-win-session";

/**
 * "Primeira vitória" route (2026-12-23): pushed right after a
 * fresh goal choice arms the session, from Home's session-1 hero,
 * or from Settings as a no-save preview (`?preview=1`).
 */
export default function FirstWinRoute() {
  const params = useLocalSearchParams<{ preview?: string }>();
  return <FirstWinSession preview={params.preview === "1"} />;
}
