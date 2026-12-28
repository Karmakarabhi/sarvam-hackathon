import { Recorder } from "@/components/Recorder";

export default function Home() {
  return (
    <main className="page">
      <p className="brand">Call Maa</p>
      <Recorder />
      <p className="privacy">
        Audio and photos go to Sarvam AI to be read, and Call Maa doesn&rsquo;t save them. Sarvam may keep
        photos for up to 45 days. Maa&rsquo;s city is saved only on this device, and is looked up with Open-Meteo and the U.S. Geological Survey. Your transcript and the
        memories you save open only in this browser and stay until you delete them. Clearing cookies loses them. If you turn on notifications,
        each reminder is stored privately until it is sent. Ask your
        family before adding their voice.
      </p>
    </main>
  );
}
