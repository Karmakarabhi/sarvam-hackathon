export type Heard = "waiting" | "talking" | "finished" | "nothing";

const START_WITHIN_MS = 7_000;
const PAUSE_MS = 1_400;
const LONGEST_MS = 20_000;
const MIN_SPEECH_MS = 200;
const SETTLE_MS = 350;

/**
 * Decides when someone has finished asking, so they never press a button to
 * stop. Speech must be clearly louder than the quietest the room has been.
 */
export function createListener({ pauseMs = PAUSE_MS, longestMs = LONGEST_MS }: { pauseMs?: number; longestMs?: number } = {}) {
  let floor = Infinity;
  let last = 0;
  let speech = 0;
  let quietSince = 0;

  return (level: number, elapsed: number): Heard => {
    const step = elapsed - last;
    last = elapsed;
    // The first moments read as pure silence while the microphone starts up.
    if (elapsed < SETTLE_MS) return "waiting";
    if (level > 0) floor = Math.min(floor, Math.max(level, 0.002));
    const loud = level > Math.max(0.015, Math.min(floor * 3, 0.08));
    if (loud) {
      speech += step;
      quietSince = elapsed;
    }
    const spoke = speech >= MIN_SPEECH_MS;
    if (spoke && (elapsed - quietSince >= pauseMs || elapsed >= longestMs)) return "finished";
    if (!spoke && elapsed >= START_WITHIN_MS) return "nothing";
    return spoke ? "talking" : "waiting";
  };
}
