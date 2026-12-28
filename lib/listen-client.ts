import { createListener } from "./voice-activity";

const SHORTEST_MS = 400;

export type Listening = {
  /** The recording, or null if nothing was said or it was cancelled. */
  done: Promise<Blob | null>;
  /** Ends early. Pass false to throw the recording away. */
  stop: (keep: boolean) => void;
};

/** Records one spoken reply and stops by itself when the person stops talking. */
export async function listenOnce(options: {
  onLevel?: (level: number) => void;
  pauseMs?: number;
  longestMs?: number;
}): Promise<Listening> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    throw new Error("The microphone is blocked. Allow it in your browser settings.");
  }

  const recorder = new MediaRecorder(stream);
  const context = new AudioContext();
  void context.resume();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const heard = createListener(options);
  const startedAt = performance.now();
  const pieces: Blob[] = [];
  let stop: Listening["stop"] = () => {};

  const done = new Promise<Blob | null>((resolve) => {
    let ended = false;
    stop = (keep) => {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      options.onLevel?.(0);
      // Tapped by mistake: too short to hold a word, or to open as a recording.
      const tooShort = performance.now() - startedAt < SHORTEST_MS;
      const finish = () => {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        resolve(keep && !tooShort && pieces.length > 0 ? new Blob(pieces, { type: recorder.mimeType }) : null);
      };
      if (recorder.state === "inactive") return finish();
      recorder.onstop = finish;
      recorder.stop();
    };
    // A phone call or an unplugged headset can end the recording for us.
    recorder.onstop = () => stop(true);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      options.onLevel?.(Math.min(1, level * 6));
      const result = heard(level, performance.now() - startedAt);
      if (result === "finished") stop(true);
      if (result === "nothing") stop(false);
    }, 60);
  });
  recorder.ondataavailable = (event) => pieces.push(event.data);
  recorder.start();
  return { done, stop };
}
