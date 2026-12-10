import { TOKEN_MAX_LENGTH, TOKEN_MIN_LENGTH } from "@basket/shared";

// crypto.randomUUID only exists in secure contexts (https or localhost), so a
// phone opening the game through the local network would not have it
function createToken(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// The profile lets two tabs of the same browser be two different players
// while testing: http://localhost:3000/online?profile=b
function getProfile(): string {
  return (
    new URLSearchParams(window.location.search).get("profile") ?? "default"
  );
}

export function getToken(): string {
  const key = `basketball-tactics-token:${getProfile()}`;

  try {
    const saved = window.localStorage.getItem(key);
    if (
      saved &&
      saved.length >= TOKEN_MIN_LENGTH &&
      saved.length <= TOKEN_MAX_LENGTH
    ) {
      return saved;
    }

    const token = createToken();
    window.localStorage.setItem(key, token);
    return token;
  } catch {
    // Storage blocked (private mode): the token only lives until the page closes
    return createToken();
  }
}
