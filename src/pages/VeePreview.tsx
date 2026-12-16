import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { createNuanceConversation } from "@nuancelabs/js-sdk";
import { supabase } from "../lib/supabase";
import { useSupabaseAuth } from "../context/SupabaseAuthContext";

export default function VeePreview() {
  const { isLoading, user, profile, refreshProfile } = useSupabaseAuth();
  if (isLoading) return <p>Checking access…</p>;
  if (!user || profile?.id !== user.id || profile.role !== "admin") {
    return (
      <main className="bg-slate-950 text-white px-6 pt-32 pb-16 text-center space-y-5">
        <h1 className="text-3xl font-semibold">Vee’s private video preview</h1>
        {user && <p role="status">We couldn't confirm admin access for this account.
          <button className="ml-2 underline" onClick={() => void refreshProfile()}>Check again</button>
        </p>}
        <Link className="inline-block rounded-full bg-teal-300 text-slate-950 px-6 py-3"
          to="/login" state={{ from: { pathname: "/preview/vee/video" } }}>
          {user ? "Switch to an admin account" : "Sign in to preview Vee"}
        </Link>
      </main>
    );
  }
  return <Call key={user.id} />;
}

type Conversation = ReturnType<typeof createNuanceConversation>;
function Call() {
  const [caption,setCaption]=useState("");
  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null);
  const active = useRef<Conversation | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ready when you are.");
  function stop(message: string) {
    const current = active.current;
    active.current = null;
    current?.disconnect();
    if (video.current) video.current.srcObject = null;
    if (audio.current) audio.current.srcObject = null;
    setBusy(false);
    setStatus(message);
  }
  useEffect(() => {
    const leave = () => stop("Call ended.");
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  async function start(scripted=false) {
    if (active.current) return;
    setBusy(true);setCaption("");
    setStatus("Joining Vee…");
    let failure = "Could not connect. Check your network and microphone, then retry.";
    let greeted = false;
    let call: Conversation | undefined;
    try {
      const session: Conversation = createNuanceConversation({
        maxSessionSeconds: 90,
        mediaDevices: { cameraEnabled: false },
        token: async () => {
          const { data, error } = await supabase.functions.invoke(
            "vee-preview",
            { body: {} },
          );
          if (error || !data?.token) {
            failure = error?.context?.status === 429
              ? "Please wait before trying again."
              : "Video is unavailable. Check preview access and server setup.";
            throw Error("Preview unavailable");
          }
          if (active.current !== session) throw Error("Cancelled");
          return data.token;
        },
      });
      call = session;
      active.current = session;
      if(scripted) session.onInterfaceEvent((e:any)=>{if(active.current===session && e.type==="session.output_transcript.delta")setCaption(prev=>prev+e.delta)});
      session.onChange((e) => {
        if (active.current !== session) return;
        if (e.type === "tracks-changed" && video.current && audio.current) {
          session.avatar.videoTrack?.attach(video.current);
          session.avatar.audioTrack?.attach(audio.current);
        }
        if (e.type === "avatar-presented" && !greeted) {
          greeted = true;
          setStatus("Connected · Ask Vee a question");
          session.sendInterfaceEvent({
            type: "response.create",
            response: {
              instructions: scripted ? "Answer this visitor question directly. I run a hotel. How can I arrange a demo? Please use fictional details only and do not submit anything." : "Introduce yourself as Vee, the TravelIQ AI guide. Ask if the visitor is an agent or a supplier.",
            },
          });
        }
        if (!scripted && e.type === "media-failed") {
          stop("Allow microphone access and try again.");
        }
        if (e.type === "session-ended") {
          stop("Call ended. You can start again.");
        }
      });
      await session.connect();
      if (active.current !== session) session.disconnect();
    } catch (err) {
      if(scripted && err instanceof Error)setCaption(err.name);
      if (!call || active.current === call) stop(failure);
    }
  }
  return (
    <main className="bg-slate-950 text-white pt-28 pb-12 px-5">
      <section className="max-w-md mx-auto space-y-4">
        <p className="text-teal-300 text-sm">TRAVELIQ / PRIVATE PREVIEW</p>
        <h1 className="text-4xl font-semibold">Meet Vee</h1>
        <p>Ask how to join as a supplier or find a brand as an agent.</p>
        <p role="status">{status}</p>
        <button
          className="block w-full font-semibold rounded-full px-6 py-3 text-slate-950 bg-teal-300"
          onClick={busy ? () => stop("Call ended.") : () => start()}
        >
          {busy ? "End call" : "Start video"}
        </button>
        {!busy && <button className="underline" onClick={()=>start(true)}>Test hotel enquiry · uses credits</button>}
        <p>{caption}</p>
        <p className="text-sm text-slate-300">
          90-second AI demo with Nuance’s Mira face and voice. Starting uses
          credits and shares microphone audio with Nuance. Your camera stays
          off. Please omit personal and booking details.
        </p>
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          className="bg-slate-900 w-full rounded-2xl h-[40vh]"
          aria-label="AI video guide"
        />
        <audio ref={audio} autoPlay />
        <a className="block underline" href="/">
          Return to TravelIQ for voice or chat
        </a>
      </section>
    </main>
  );
}
