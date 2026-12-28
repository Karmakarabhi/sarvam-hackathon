const KEY = "call-maa:called-at";
const SOONEST_MS = 20_000;
const LATEST_MS = 3 * 60 * 60_000;

/** A quick return means the call didn't connect; hours later it's no longer fresh. */
export function justCalled(calledAt: number, now: number): boolean {
  const since = now - calledAt;
  return calledAt > 0 && since >= SOONEST_MS && since <= LATEST_MS;
}

export function noteCall(): void {
  try {
    window.localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Without storage the prompt after the call is simply skipped.
  }
}

/** True once per call, when the person comes back to the app. */
export function takeFinishedCall(): boolean {
  try {
    const calledAt = Number(window.localStorage.getItem(KEY));
    if (!justCalled(calledAt, Date.now())) return false;
    window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
