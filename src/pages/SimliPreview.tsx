import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { LogLevel, SimliClient } from "simli-client";
import { VEE_ELEVENLABS_AGENT_ID } from "../constants";
import { supabase } from "../lib/supabase";
import { useSupabaseAuth } from "../context/SupabaseAuthContext";

export default function SimliPreview() {
  const { isLoading, user, profile, refreshProfile } = useSupabaseAuth();
  if (isLoading) return <p>Checking access…</p>;
  if (!user || profile?.id !== user.id || profile.role !== "admin") {
    return (
      <main className="bg-slate-950 text-white px-6 pt-32 pb-16 text-center space-y-5">
        <h1 className="text-3xl font-semibold">Vee’s Simli preview</h1>
        {user && (
          <p role="status">
            We couldn't confirm admin access for this account.
            <button
              className="ml-2 underline"
              onClick={() => void refreshProfile()}
            >
              Check again
            </button>
          </p>
        )}
        <Link
          className="inline-block rounded-full bg-teal-300 text-slate-950 px-6 py-3"
          to="/login"
          state={{ from: { pathname: "/preview/vee/simli" } }}
        >
          {user ? "Switch to an admin account" : "Sign in to preview Vee"}
        </Link>
      </main>
    );
  }
  return <Call key={user.id} />;
}

function Call() {
  const [caption,setCaption]=useState("");
  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null);
  const end = useRef<((msg: string) => void) | null>(null);
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState("Ready when you are.");
  useEffect(() => {
    const leave = () => end.current?.("Call ended.");
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  async function start(scripted=false) {
    if (end.current) return;
    let avatar: SimliClient | undefined,
      ws: WebSocket | undefined,
      ctx: AudioContext | undefined,
      mic: MediaStream | undefined,
      processor: ScriptProcessorNode | undefined;
    let timer: number | undefined;
    let waiting: number | undefined;
    let pending = false;
    function awaitReply() {
      pending = true;
      window.clearTimeout(waiting);
      setStatus("Waiting for Vee’s reply…");
      waiting = window.setTimeout(() => {
        if (current() && pending) {
          setStatus(
            "Still waiting for audio. Try asking Vee to continue, or end and restart the call.",
          );
        }
      }, 10000);
    }
    function stop(message: string) {
      if (end.current !== stop) return;
      end.current = null;
      window.clearTimeout(waiting);
      window.clearTimeout(timer);
      if (processor) {
        processor.onaudioprocess = null;
        processor.disconnect();
      }
      mic?.getTracks().forEach((t) => t.stop());
      ws?.close();
      void ctx?.close().catch(() => {});
      void avatar?.stop().catch(() => {});
      if (video.current) video.current.srcObject = null;
      if (audio.current) audio.current.srcObject = null;
      setBusy(false);
      setStatus(message);
    }
    end.current = stop;
    const current = () => end.current === stop;
    setBusy(true);setCaption("");
    setStatus("Allow microphone access to speak with Vee.");
    let error = "Please allow microphone access in your browser and try again.";
    try {
      ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.resume();
      if (!current()) return;
      mic = scripted ? ctx.createMediaStreamDestination().stream : await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (!current()) {
        mic.getTracks().forEach((t) => t.stop());
        return;
      }
      setStatus("Connecting to Simli…");
      timer = window.setTimeout(
        () => stop("Connection timed out. Please retry."),
        40000,
      );
      error = "Could not open the private session. Sign in again and retry.";
      const result = await supabase.functions.invoke("vee-simli", { body: {} });
      if (!current()) return;
      if (result.error) {
        const response = result.error.context;
        const code = await response?.json?.().catch(() => null);
        if (code?.code === "missing_key") {
          error = "SIMLI_API_KEY is missing from TravelIQ’s Supabase secrets.";
        }
        if (code?.code === "key_rejected") {
          error = "Simli rejected the saved API key.";
        }
        if (code?.code === "simli_rejected") {
          error =
            "Simli declined the session. Check the avatar status and available minutes.";
        }
        if (response?.status === 429) {
          error = "Please wait 15 seconds before retrying.";
        }
        return stop(error);
      }
      if (!result.data?.session_token || !video.current || !audio.current) {
        return stop(error);
      }
      error =
        "Simli could not load Vee. Check the Face ID and available minutes.";
      avatar = new SimliClient(
        result.data.session_token,
        video.current,
        audio.current,
        null,
        LogLevel.ERROR,
        "livekit",
      );
      avatar.on(
        "error",
        () =>
          stop(
            "Simli reported a session error. Check the avatar and available minutes.",
          ),
      );
      avatar.on("stop", () => stop("Video session ended."));
      avatar.on("speaking", () => {
        if (current()) {
          pending = false;
          window.clearTimeout(waiting);
          setStatus("Vee is speaking");
        }
      });
      avatar.on("silent", () => {
        if (current() && !pending) setStatus(scripted?"Scripted test":"Listening · Microphone on");
      });
      await avatar.start();
      if (!current()) {
        await avatar.stop();
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => stop("Preview finished."), 90000);
      setStatus("Connecting Vee’s voice…");
      error = "Vee’s voice could not connect. Please retry.";
      const socket = new WebSocket(
        "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=" +
          encodeURIComponent(VEE_ELEVENLABS_AGENT_ID),
      );
      ws = socket;
      const source = ctx.createMediaStreamSource(mic);
      const node = ctx.createScriptProcessor(4096, 1, 1);
      processor = node;
      socket.onopen = () => {
        if (!current()) return;
        node.onaudioprocess = (e) => {
          if (socket.readyState !== WebSocket.OPEN || !current()) return;
          const floats = e.inputBuffer.getChannelData(0);
          const pcm = Int16Array.from(
            floats,
            (v) => Math.max(-32768, Math.min(32767, v * 32768)),
          );
          socket.send(
            JSON.stringify({
              user_audio_chunk: btoa(
                String.fromCharCode(...new Uint8Array(pcm.buffer)),
              ),
            }),
          );
        };
        source.connect(node);
        node.connect(node.context.destination);
      };
      socket.onmessage = (e) => {
        if (!current()) return;
        try {
          const m = JSON.parse(e.data);
          if (m.type === "conversation_initiation_metadata") {
            const meta = m.conversation_initiation_metadata_event;
            if (
              [meta?.agent_output_audio_format, meta?.user_input_audio_format]
                .some((f) => f && f !== "pcm_16000")
            ) {
              return stop(
                "Vee’s voice needs 16 kHz PCM audio for this preview.",
              );
            }
            socket.send(JSON.stringify({
              type: "contextual_update",
              text:
                "This is a private TravelIQ test. Do not collect real contact information, promise a follow-up or claim a booking. For a demo request, explain how to use Book a Demo on TravelIQ and ask if the visitor has another question.",
            }));
            setStatus(scripted?"Scripted test":"Listening · Microphone on");
          }
          if (m.type === "user_transcript") awaitReply();
          if (m.type === "client_tool_call") {
            const call = m.client_tool_call;
            if (!call?.tool_call_id) {
              return stop(
                "Could not process the request. No lead was submitted by this preview.",
              );
            }
            const lead = call.tool_name === "capture_demo_lead";
            if (call.expects_response !== false) {
              socket.send(JSON.stringify({
                type: "client_tool_result",
                tool_call_id: call.tool_call_id,
                is_error: true,
                result: lead
                  ? "Lead capture is disabled in this private preview. No details were submitted. Do not retry. Tell the visitor this, direct them to Book a Demo on TravelIQ for a real enquiry and ask if they have another question."
                  : "This action is unavailable in preview. Do not retry. Explain the limitation and continue the conversation.",
              }));
            }
            awaitReply();
            if (lead) {
              setStatus(
                "Test only · No sales lead submitted. Waiting for Vee…",
              );
            }
            return;
          }
          if(scripted && m.type==="agent_response")setCaption(m.agent_response_event.agent_response);
          if(scripted && m.type==="conversation_initiation_metadata")window.setTimeout(()=>{if(current() && socket.readyState===1)socket.send(JSON.stringify({type:"user_message",text:"I run a hotel. How can I arrange a demo? Please use fictional details only and do not submit anything."}))},8500);
          if (m.type === "ping") {
            socket.send(
              JSON.stringify({ type: "pong", event_id: m.ping_event.event_id }),
            );
          }
          if (m.type === "audio") {
            avatar?.sendAudioData(
              Uint8Array.from(
                atob(m.audio_event.audio_base_64),
                (c) => c.charCodeAt(0),
              ),
            );
          }
          if (m.type === "interruption") avatar?.ClearBuffer();
          if (m.type === "error") stop(error);
        } catch {
          stop("Audio interrupted. Please restart the preview.");
        }
      };
      socket.onerror = () => stop(error);
      socket.onclose = () => stop("Vee’s voice session ended.");
    } catch {
      stop(error);
    }
  }
  return (
    <main className="bg-slate-950 text-white pt-28 pb-16 px-5">
      <section className="max-w-md mx-auto space-y-4">
        <p className="text-teal-300 text-sm">TRAVELIQ / PRIVATE PREVIEW</p>
        <h1 className="text-4xl font-semibold">Meet Vee</h1>
        <p>
          Try Vee’s custom Simli avatar with her TravelIQ voice. Ask how a
          supplier joins the network.
        </p>
        <p role="status">{status}</p>
        <button
          type="button"
          className="block w-full font-semibold rounded-full px-6 py-3 text-slate-950 bg-teal-300"
          onClick={busy ? () => end.current?.("Call ended.") : () => start()}
        >
          {busy ? "End call" : "Start video"}
        </button>
        {!busy && <button className="underline" onClick={()=>start(true)}>Test hotel enquiry · uses credits</button>}
        <p>{caption}</p>
        <p className="text-sm text-slate-300">
          Up to 90 seconds. ElevenLabs receives your microphone audio and Simli
          receives Vee’s speech. Your camera stays off. This uses credits. Lead
          capture is disabled here. Please use fictional details only.
        </p>
        <video
          className="rounded-2xl w-full aspect-square bg-slate-900 object-contain"
          ref={video}
          muted
          autoPlay
          playsInline
          aria-label="Vee’s video"
        />
        <audio ref={audio} autoPlay controls={busy} className="w-full" />
        <Link className="block underline" to="/preview/vee/video">
          Compare with Mira
        </Link>
      </section>
    </main>
  );
}
