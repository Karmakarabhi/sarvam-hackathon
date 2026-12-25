import { Recorder } from "@/components/Recorder";

export default function Home() {
  return (
    <main className="page">
      <p className="brand">Call Maa</p>
      <h1>What did Maa tell you?</h1>
      <p className="intro">
        Say it in your own words after a call, or add the voice note she sent. You&rsquo;ll get it back in writing.
      </p>
      <Recorder />
    </main>
  );
}
