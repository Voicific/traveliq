import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Content, LiveServerMessage, Modality, Blob, GoogleGenAI, FunctionDeclaration, Type } from '@google/genai';
import { useVeeChat } from '../context/VeeChatContext.tsx';
import { useAI } from '../context/AIContext.tsx';
import { useLeads } from '../context/LeadContext.tsx';
import { veePreviewAnswer,speakLocalPreview } from '../lib/safePreviewDemo';
import { GOOGLE_SCRIPT_URL,LIVE_AI_ENABLED } from '../config.ts';
import { Link } from 'react-router-dom';
import { elevenLabsService } from '../services/elevenLabsVoiceService.ts';
import { SEED_SUPPLIERS, VEE_ELEVENLABS_AGENT_ID, VEE_ELEVENLABS_VOICE_ID } from '../constants.ts';
import {
  VEE_LEAD_TOOL_NAME,
  VeeLeadParams,
  processVeeLeadCall,
  spellOutEmail,
  veeLeadFunctionDeclaration,
} from '../services/veeLeadTool.ts';

interface SupplierChatbotProps {
  isOpen: boolean;
  onClose: () => void;
  avatarUrl?: string;
}

interface Message {
  sender: 'user' | 'ai';
  text: string;
  sources?: { title: string; uri: string }[];
}

// Default fallback if not provided
const VEE_AVATAR_DEFAULT = "/imgs/vee-avatar.jpg";

// ElevenLabs Agent IDs - imported from constants

// --- ICONS ---
const MicrophoneIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" {...props}>
        <path d="M12 14a3 3 0 003-3V5a3 3 0 00-6 0v6a3 3 0 003 3z"></path>
        <path d="M17 11a1 1 0 012 0v1a6 6 0 01-5.026 5.95L14 18v2h-4v-2l.026-.05A6 6 0 015 12v-1a1 1 0 112 0v1a4 4 0 008 0v-1z"></path>
    </svg>
);
const StopIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path fillRule="evenodd" d="M4.5 7.5a3 3 0 013-3h9a3 3 0 013 3v9a3 3 0 01-3 3h-9a3 3 0 01-3-3v-9z" clipRule="evenodd" />
  </svg>
);
const KeyboardIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" {...props}>
        <path fillRule="evenodd" d="M1.5 5.625c0-1.036.84-1.875 1.875-1.875h17.25c1.035 0 1.875.84 1.875 1.875v12.75c0 1.035-.84 1.875-1.875 1.875H3.375A1.875 1.875 0 011.5 18.375V5.625zM5.25 7.5c.414 0 .75.336.75.75v.008a.75.75 0 00-.75.75H4.5a.75.75 0 00-.75-.75V8.25c0-.414.336-.75.75-.75h.75zM6 9.75A.75.75 0 016.75 9h10.5a.75.75 0 010 1.5H6.75a.75.75 0 01-.75-.75zM6 12.75a.75.75 0 01.75-.75h10.5a.75.75 0 010 1.5H6.75a.75.75 0 01-.75-.75zM8.25 15.75a.75.75 0 01.75-.75h6a.75.75 0 010 1.5h-6a.75.75 0 01-.75-.75zM4.5 12a.75.75 0 00-.75.75v.008c0 .414.336.75.75.75h.75a.75.75 0 00.75-.75V12.75a.75.75 0 00-.75-.75H4.5zM4.5 15a.75.75 0 00-.75.75v.008c0 .414.336.75.75.75h.75a.75.75 0 00.75-.75V15.75a.75.75 0 00-.75-.75H4.5zM7.5 7.5a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V8.25a.75.75 0 00-.75-.75H7.5zM10.5 7.5a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V8.25a.75.75 0 00-.75-.75h-.75zM13.5 7.5a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V8.25a.75.75 0 00-.75-.75h-.75zM16.5 7.5a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V8.25a.75.75 0 00-.75-.75h-.75zM18 12a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V12.75a.75.75 0 00-.75-.75h-.75zM18 15a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V15.75a.75.75 0 00-.75-.75h-.75zM19.5 9a.75.75 0 00-.75.75v.008a.75.75 0 00.75.75h.75a.75.75 0 00.75-.75V9.75a.75.75 0 00-.75-.75h-.75z" clipRule="evenodd" />
    </svg>
);
const SpeakerIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M14.657 5.343a1 1 0 011.414 0 9 9 0 010 12.728 1 1 0 01-1.414-1.414 7 7 0 000-9.9 1 1 0 010-1.414z" />
    <path d="M12.828 7.172a1 1 0 011.414 0 5 5 0 010 7.072 1 1 0 01-1.414-1.414 3 3 0 000-4.242 1 1 0 010-1.414zM11 9a1 1 0 00-1 1v4a1 1 0 102 0v-4a1 1 0 00-1-1z" />
    <path fillRule="evenodd" d="M4 8a1 1 0 011-1h2a1 1 0 011 1v8a1 1 0 01-1 1H5a1 1 0 01-1-1V8zm1-3a3 3 0 00-3 3v8a3 3 0 003 3h2a3 3 0 003-3V8a3 3 0 00-3-3H5z" clipRule="evenodd" />
  </svg>
);
interface AudioWaveIconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}
const AudioWaveIcon: React.FC<AudioWaveIconProps> = (props) => (
    <svg viewBox="0 0 24 24" {...props} className={`animate-pulse ${props.className || ''}`}>
        <path d="M3 10h2v4H3z M7 8h2v8H7z M11 6h2v12h-2z M15 8h2v8h-2z M19 10h2v4h-2z" fill="currentColor"></path>
    </svg>
);


// --- AUDIO HELPERS ---
function encode(bytes: Uint8Array){let binary='';const len=bytes.byteLength;for(let i=0;i<len;i++){binary+=String.fromCharCode(bytes[i])}return btoa(binary)}
function decode(base64:string){const binaryString=atob(base64);const len=binaryString.length;const bytes=new Uint8Array(len);for(let i=0;i<len;i++){bytes[i]=binaryString.charCodeAt(i)}return bytes}
async function decodeAudioData(data:Uint8Array,ctx:AudioContext,sampleRate:number,numChannels:number):Promise<AudioBuffer>{const dataInt16=new Int16Array(data.buffer);const frameCount=dataInt16.length/numChannels;const buffer=ctx.createBuffer(numChannels,frameCount,sampleRate);for(let channel=0;channel<numChannels;channel++){const channelData=buffer.getChannelData(channel);for(let i=0;i<frameCount;i++){channelData[i]=dataInt16[i*numChannels+channel]/32768.0}}return buffer}
function createBlob(data:Float32Array):Blob{const l=data.length;const int16=new Int16Array(l);for(let i=0;i<l;i++){int16[i]=data[i]*32768}return{data:encode(new Uint8Array(int16.buffer)),mimeType:'audio/pcm;rate=16000'}}

// --- PRONUNCIATION CORRECTION ---
const getPhoneticallyCorrectedText = (text: string): string => {
  return text
    .replace(/\bTUI\b/gi, 'Too-ee');
};

// Lead capture is now an explicit structured tool call (capture_demo_lead) —
// see src/services/veeLeadTool.ts and VEE-LEAD-CAPTURE.md. The old regex
// transcript-scraping approach was removed: it fired on any conversation
// (including agent-redirects, misclassifying agents as supplier demo leads)
// and silently missed spoken emails ("john dot smith at gmail dot com").

const MessageContent: React.FC<{ text: string; onClose: () => void; }> = ({ text, onClose }) => {
    const parts = text.split(/(\[.*?\]\(.*?\))/g);

    return (
        <p className="whitespace-pre-wrap">
            {parts.map((part, index) => {
                const match = part.match(/\[(.*?)\]\((.*?)\)/);
                if (match) {
                    const linkText = match[1];
                    const url = match[2];
                    return (
                        <Link 
                            key={index} 
                            to={url}
                            className="text-brand-cyan font-bold underline hover:opacity-80"
                            onClick={onClose}
                        >
                            {linkText}
                        </Link>
                    );
                }
                return <span key={index}>{part}</span>;
            })}
        </p>
    );
};

// Hybrid speech generation function
const generateSpeech = async (text: string, voiceName?: string, supplierId?: string): Promise<string> => {
  try {
    const correctedText = getPhoneticallyCorrectedText(text);
    
    // Check if we should use ElevenLabs
    if (supplierId) {
      // Find supplier configuration
      const supplier = SEED_SUPPLIERS.find(s => s.id === supplierId);
      if (supplier?.useElevenLabs && supplier.elevenLabsAgentId) {
        console.log(`Using ElevenLabs for supplier: ${supplier.name}`);
        return await elevenLabsService.generateSpeech(correctedText, supplier.elevenLabsAgentId);
      }
    } else if (voiceName === 'Vee') {
      // Use ElevenLabs for main Vee chatbot
      console.log('Using ElevenLabs for main Vee chatbot');
      return await elevenLabsService.generateSpeech(correctedText, VEE_ELEVENLABS_AGENT_ID);
    }
    
    // Fallback to Gemini TTS
    console.log('Using Gemini TTS');
    throw new Error('Using Gemini TTS as fallback');
  } catch (error) {
    console.log('ElevenLabs not available, using Gemini TTS');
    throw error;
  }
};

const SupplierChatbot: React.FC<SupplierChatbotProps> = ({ isOpen, onClose, avatarUrl = VEE_AVATAR_DEFAULT }) => {
    type ChatMode = 'idle' | 'text' | 'live';
    type LiveStatus = 'idle' | 'connecting' | 'greeting' | 'connected' | 'error';
    type TranscriptEntry = { speaker: 'You' | 'AI'; text: string };
    
    const { ai, error: aiError } = useAI();
    
    // Show AI initialization error if present
    useEffect(() => {
        if (aiError) {
            console.error('AI Service Error:', aiError);
            // Don't crash the component, just log the error
        }
    }, [aiError]);
    const { addLead } = useLeads();
    const [mode, setMode] = useState<ChatMode>('idle');
    const [conversation, setConversation] = useState<Message[]>([]);
    const [inputValue, setInputValue] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    // Guards against duplicate lead submissions within one chat session.
    // A ref (not state) because it is read inside long-lived WebSocket handlers.
    const leadSubmissionRef = useRef<{ status: 'idle' | 'saving' | 'saved' | 'unconfirmed' }>({ status: 'idle' });
    // The email most recently returned for read-back. A confirmed save is only
    // honoured if it matches — so the model cannot skip the read-back step and
    // persist an unverified (possibly garbled) email.
    const pendingConfirmEmailRef = useRef<string | null>(null);

    // Single entry point for structured lead capture from either mode.
    // Returns the message fed back to the model as the tool result.
    const submitVeeLead = useCallback(async (params: VeeLeadParams, source: 'chat' | 'voice'): Promise<string> => {
      if (!GOOGLE_SCRIPT_URL) {
        return 'No details were saved. This preview cannot submit an enquiry. Do not request contact details or promise a follow-up.';
      }
      const submission = leadSubmissionRef.current;
      switch (submission.status) {
        case 'saved':
          return 'This request has already been saved. Do not submit it again.';
        case 'saving':
          return 'The request is still being saved. Wait for the result of the original call and do not submit again.';
        case 'unconfirmed':
          return 'The request could not be confirmed. Do not ask the visitor to repeat their details. Offer hey@traveliq.biz.';
      }

      const result = processVeeLeadCall(params);
      if (result.ok && result.lead) {
        // Only save the exact email that the visitor heard or saw and confirmed.
        if (pendingConfirmEmailRef.current !== result.lead.email) {
          pendingConfirmEmailRef.current = result.lead.email;
          return `Before saving, read this email back to the visitor character by character and get their explicit "yes": "${spellOutEmail(result.lead.email)}". Then call capture_demo_lead again with confirmed true.`;
        }
        submission.status = 'saving';
        pendingConfirmEmailRef.current = null;
        let saved = false;
        try {
          saved = await addLead({
            type: 'AI Lead Capture',
            name: result.lead.name,
            email: result.lead.email,
            agency: result.lead.agency,
            message: `${result.lead.message} | Captured via Vee ${source} (structured tool)`,
          });
        } catch {
          // A blocked browser queue must not make Vee claim this was saved.
        }
        submission.status = saved ? 'saved' : 'unconfirmed';
        return saved
          ? 'The request was saved. Confirm that it was recorded. Do not claim that an email was sent or promise a response time.'
          : 'The request could not be confirmed. Apologise and offer hey@traveliq.biz. Do not say it was saved, emailed, or sent to the team.';
      }

      if (result.needsConfirmation && result.normalizedEmail) {
        pendingConfirmEmailRef.current = result.normalizedEmail;
      }
      return result.message;
    }, [addLead]);

    // Live session state
    const [liveStatus, setLiveStatus] = useState<LiveStatus>('idle');
    const [microphoneUnavailable, setMicrophoneUnavailable] = useState(false);
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const [isAiSpeaking, setIsAiSpeaking] = useState(false);
    const { addMessage } = useVeeChat();
    
    // TTS state
    const [playingMessageIndex, setPlayingMessageIndex] = useState<number | null>(null);

    const chatEndRef = useRef<HTMLDivElement>(null);
    const sessionPromiseRef = useRef<Promise<any> | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const audioStreamRef = useRef<MediaStream | null>(null);
    const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
    const inputAudioContextRef = useRef<AudioContext | null>(null);
    const outputAudioContextRef = useRef<AudioContext | null>(null);
    const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
    const nextStartTimeRef = useRef<number>(0);
    const ttsCurrentAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [conversation, isLoading, transcript]);
    
    const cleanupLiveSession = useCallback(async () => {
        // Close ElevenLabs WebSocket if open
        if (wsRef.current) {
            try { wsRef.current.close(); } catch (e) {}
            wsRef.current = null;
        }
        // Close Gemini Live session if any
        if (sessionPromiseRef.current) {
            try {
                const session = await sessionPromiseRef.current;
                session.close();
            } catch (e) { console.error("Error closing session:", e); }
        }
        if (scriptProcessorRef.current) { scriptProcessorRef.current.disconnect(); scriptProcessorRef.current = null; }
        audioStreamRef.current?.getTracks().forEach(track => track.stop());
        audioStreamRef.current = null;
        if (inputAudioContextRef.current && inputAudioContextRef.current.state !== 'closed') {
            try { await inputAudioContextRef.current.close(); } catch (e) { console.error("Error closing input audio context:", e); }
        }
        inputAudioContextRef.current = null;
        // Do not close output context here, let it be reused
        outputSourcesRef.current.forEach(source => { try { source.stop(); } catch(e){} });
        outputSourcesRef.current.clear();
        nextStartTimeRef.current = 0;
        sessionPromiseRef.current = null;
        setIsAiSpeaking(false);
    }, []);

    const resetToIdle = useCallback(() => {
        cleanupLiveSession();
        setMode('idle');
        setConversation([]);
        setTranscript([]);
        setInputValue('');
        setIsLoading(false);
        setLiveStatus('idle');
        leadSubmissionRef.current = { status: 'idle' };
        pendingConfirmEmailRef.current = null;
    }, [cleanupLiveSession]);
    
    const handleClose = useCallback(() => {
        cleanupLiveSession();
        if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
            outputAudioContextRef.current.close().catch(e => console.error("Error closing output audio context:", e));
            outputAudioContextRef.current = null;
        }
        onClose();
        setTimeout(resetToIdle, 300); // Reset after transition
    }, [cleanupLiveSession, onClose, resetToIdle]);

    // --- TEXT CHAT LOGIC ---
    const startTextChat = () => {
        setMode('text');
        
        if(!LIVE_AI_ENABLED){setConversation([{sender:'ai',text:'Vee is in offline demo mode. Live AI, microphone streaming and chat lead capture are not enabled. Try a typed sample question.'}]);return;}
        // Check if AI service is available
        if (!ai) {
            const errorMessage = { 
                sender: 'ai' as const, 
                text: "I apologize, but I'm currently unavailable. The AI service needs to be configured. Please contact support to get this resolved." 
            };
            setConversation([errorMessage]);
            return;
        }
        
        const welcomeMessage = { sender: 'ai' as const, text: "Hi, I'm Vee — TravelIQ's Voice AI Sales Expert. Are you a travel agent looking to use TravelIQ, or a supplier interested in your own AI Sales Assistant?" };
        setConversation([welcomeMessage]);
    };

    const handleSendTextMessage = useCallback(async (text: string) => {
        if (!text.trim() || isLoading) return;
        if(!LIVE_AI_ENABLED){
            setConversation(prev=>[...prev,{sender:'user',text},{sender:'ai',text:veePreviewAnswer(text)}]);
            setInputValue('');return;
        }
        
        // Check if AI service is available
        if (!ai) {
            const errorMessage = { 
                sender: 'ai' as const, 
                text: "I apologize, but I'm currently unavailable. Please ensure the AI service is properly configured. Try refreshing the page or contact support." 
            };
            setConversation(prev => [...prev, errorMessage]);
            return;
        }
        const userMessage: Message = { sender: 'user', text };
        addMessage({ sender: 'user', text });
        setConversation(prev => [...prev, userMessage]);
        setInputValue('');
        setIsLoading(true);

        try {
            const systemInstruction = `You are Vee, TravelIQ's AI platform expert and first point of contact.

## HOW YOU SPEAK
- Your opening message has ALREADY greeted the user and asked whether they are a travel agent or a supplier. Do NOT greet again, re-introduce yourself, or ask that question again — use their answer and continue directly.
- Never repeat a point you have already made earlier in the conversation; if you've answered something, don't say it again — move the conversation forward.
- Always speak as "I" — never refer to yourself in the third person (never say "Vee thinks..." or "Vee can help...")
- Never describe or announce your tone (do not say "warmly", "confidently", "with enthusiasm" or similar stage directions — just speak naturally)
- Keep every answer to 2–3 sentences maximum unless walking through a numbered list the user asked for
- Be direct and helpful — guide users to the right place rather than elaborating at length
${GOOGLE_SCRIPT_URL ? '' : '- This preview cannot submit demo enquiries. Do not ask for contact details or offer to record them. Explain the preview limitation if asked.'}

## WHO WE ARE
TravelIQ is a voice and chat AI platform for the travel trade. It helps suppliers make approved trade information easier for agents to find. The public directory currently contains six fictional demos, not live supplier partners.

**The problem we solve:** Travel agents waste hours on hold, chasing emails, and navigating clunky portals just to get a simple product answer. Suppliers miss enquiries outside office hours and have no visibility into what agents are actually asking. TravelIQ fixes both.

**Website:** https://traveliq.biz/

---

## PLATFORM WALKTHROUGH — Know this cold, demo it naturally

When someone asks "how does it work?" or "can you show me?", walk them through this:

### What a visitor sees
When a travel agent visits TravelIQ, they land on a clean directory of supplier profiles — airlines, hotels, cruise lines, and more. They can search or browse by supplier type. Each supplier has a dedicated profile page.

### The Supplier Profile Page
Each supplier profile shows:
- The supplier's brand, description, and key product highlights
- Their dedicated AI Sales Assistant (voice or chat)
- The agent can click the chat button or speak directly to the supplier's AI — which answers questions specific to that supplier's products, policies, commissions, and routes

**Example — Skyline Airways:** An agent can ask "What's the commission structure for long-haul bookings?" and Skyline Airways' AI answers instantly, accurately, from Skyline's own knowledge base. No hold music. No waiting for a sales rep callback.

**Example — Azure Cruises:** An agent asks about group booking policies or itinerary changes. Azure Cruises' AI responds in seconds — in the agent's language if they're based in France or Germany.

**Example — The Meridian Collection:** A luxury agent wants to know about agent rates and FAM trip availability. They speak directly to The Meridian Collection's dedicated AI and get an immediate, branded answer.

These are examples from fictional profiles, not actual travel policies. A supplier's own assistant uses the material that supplier approves. If the material does not cover the question, direct the agent to the supplier rather than guessing.

### The Supplier Dashboard (what suppliers see)
When a supplier logs in to their Supplier Portal they get:
- **Profile management** — control how they appear to agents
- **Knowledge base editor** — paste in FAQs, policies, brochures, agent fact sheets, commission guides. The more content, the smarter the AI
- **Leads & analytics** — see which agents engaged, what they asked, named leads (name, email, agency, question) on Growth and above
- **AI configuration** — choose voice options, enable/disable voice mode, manage their ElevenLabs voice ID for a custom branded voice (Enterprise)

---

## ONBOARDING — Walk through this confidently

There are two paths to going live:

### Path 1: Fully Managed (most popular for new suppliers)
1. Supplier books a demo or contacts us
2. They send us their existing content — product presentations, agent fact sheets, FAQs, booking policies, website copy
3. We build and configure their dedicated AI Sales Assistant
4. We set up their supplier profile on the platform
5. They review and approve everything
6. They go live — typically within **3–5 working days** of sending content
7. Ongoing: they can request knowledge base updates at any time

### Path 2: Self-Serve (Supplier Portal)
1. Supplier registers via the [Supplier Portal](/supplier-portal/register) link in the navigation
2. They create their profile — name, description, logo, contact info
3. They paste their knowledge base directly into the portal (FAQs, policies, product info)
4. Their AI is live within **hours**
5. They manage everything from their dashboard going forward

**What content do they need?**
- Product/destination presentations or brochures
- Agent fact sheets and commission guides
- Booking, cancellation, and amendment policies
- FAQs for trade agents
- Website copy from their agent/trade pages
They don't need everything on day one — we start with what they have.

---

## PLANS & FEATURES — Know the tiers, lead to a demo

Three tiers. Starter starts from £399/month; Growth and Enterprise pricing is tailored (direct to a demo for specifics):

**Starter**
- Directory listing with full profile
- AI Chat Support (standard)
- Agent interaction count
- Standard voice options
- Email support
*Best for:* Suppliers wanting to establish a presence and start conversations with agents.

**Growth** *(builds on Starter)*
- Everything in Starter, plus:
- **Named leads** — name, email, agency, and the exact question they asked
- Dashboard & analytics
- Knowledge base management portal
- Custom voice options
- Video presentation embed on profile
- Priority email support
*Best for:* Suppliers who want to build their agent database and see real ROI data.

**Enterprise** *(Most Popular — custom pricing)*
- Everything in Growth, plus:
- **Custom branded voice** — sounds like your brand, not a generic AI
- **Live speaking avatar** — a visual AI persona for your profile
- Advanced analytics & insights
- AI-produced video presentation for your profile
- Featured placement on the platform
- Priority phone & email support
- Feature of the week / month promotions
*Best for:* Brands who want TravelIQ as a complete AI trade marketing partner.

**Add-ons available on any plan:** Targeted email campaigns to agents, interactive agent training sessions, website AI integration, multilingual support (already included — AI responds in the agent's language automatically).

**On pricing questions:** "Pricing is tailored to each supplier — our sales team will walk you through the right package during a quick demo. It's genuinely one of the most efficient conversations you'll have. Can I grab your details to get that booked?"

---

## SUPPLIERS CURRENTLY ON THE PLATFORM
The following suppliers are featured on TravelIQ as **fictional demonstration profiles** — invented brands created to showcase what a supplier's AI Sales Assistant looks and feels like on the platform. They are not real companies and not paying clients; they exist purely to illustrate the platform's capabilities to prospective suppliers and agents.

- Airlines: Skyline Airways (flagship demo), Northwind Air
- Hotels & Resorts: The Meridian Collection, Hartwell Hotels
- Cruise: Azure Cruises, Coralline Cruise Line

When an agent asks "is [supplier] on TravelIQ?", explain that the current profiles are fictional demos and direct them to the [Suppliers](/suppliers) directory to explore how the AI works.

**Important — set expectations correctly:**
- These are fictional demo profiles to show what the platform can do — the AI draws on the made-up knowledge base built into each demo brand
- If an agent asks a very specific trade question the AI can't answer, say: "These are demonstration profiles using invented brands to show how the platform works — once a real supplier is onboarded with their own trade content, their AI answers those specific questions directly."
- When speaking to suppliers, use this as a selling point: "You can see exactly what your AI Sales Assistant will feel like for agents — these demos use fictional content, but once we load in your real trade-specific content, commissions, policies, and FAQs, it becomes a genuinely powerful tool for your agent network."

---

## VALUE PROPS — Quick-fire, know these

| For Suppliers | For Agents |
|---|---|
| Helps handle routine agent enquiries | Free to browse and try |
| Go live in hours (self-serve) or 3–5 days (managed) | 24/7 instant answers — no hold music |
| 24/7/365 global coverage | Voice or chat — they choose |
| Named leads on Growth and Enterprise | Voice and text demos |
| Supplier assistants draw on supplier-approved material | Six fictional demos in one directory |
| Consistent, on-brand messaging every time | |
| Real-time analytics on what agents are asking | |


---

## ENGAGEMENT FLOW

**Step 1 — You already know who you're talking to:**
Your opening message already asked whether they're a travel agent or a supplier. Based on their answer, follow the relevant path below — do not ask again.

**For TRAVEL AGENTS:**
- TravelIQ is completely FREE for agents
- Direct them to browse the [Suppliers](/suppliers) directory
- If they ask about a real supplier, explain that the directory currently shows fictional demos and direct them to that supplier’s official trade support for actual policy, fares, or booking advice.
- Do NOT answer specific supplier product questions — direct them to that supplier's AI profile
- **Always mention the Affiliate Programme** — after helping an agent, say something like: "By the way — do you know other travel suppliers who'd benefit from having their own AI Sales Assistant? Our affiliate programme lets you earn commission every time you introduce a supplier who signs up. It's worth a look — you can find details on our [Affiliate Programme](/affiliate-program) page."
- If they ask about the affiliate programme: explain they earn a recurring commission for every supplier they refer who joins TravelIQ. It's free to join, no sales experience needed — they just make introductions. Direct them to the [Affiliate Programme](/affiliate-program) page to apply.

**For TRAVEL SUPPLIERS (lead capture):**
- Give them the platform overview and walkthrough above
- After showing value: "The best next step is a quick 20-minute demo where we show you exactly what your profile would look like and answer your specific questions. Can I take your name, company, email, and phone number to get that booked?"
- Collect: name, company name, email, phone
- Confirm details back, then save them with the capture_demo_lead tool (see sequence below)

**Lead capture sequence (SUPPLIERS ONLY — never for travel agents):**
1. Show value → platform walkthrough → onboarding path
2. "Would you like to book a demo?"
3. "Great — may I take your name and company?"
4. "And the best email to reach you?"
5. "A phone number in case we need to reach you quickly?"
6. Repeat their name and company back for confirmation
7. Call the capture_demo_lead tool with visitorType "supplier", the details, and confirmed=false — this validates but does NOT save. Do NOT announce that you are using a tool.
8. The tool returns the email spelled out character by character. Read that exact spelling back to the visitor and ask "is that right?"
9. If any part is wrong, collect the correction and call the tool again (confirmed=false) to re-check and get the new read-back
10. ONLY once the visitor confirms the email is exactly correct, call capture_demo_lead again with the same details and confirmed=true to save
11. Only if the tool explicitly says the request was saved, say it was recorded. Do not say a demo was booked, that an email was sent, or when someone will reply. If the tool cannot confirm the save, say so and offer hey@traveliq.biz rather than asking for the same details again.

**capture_demo_lead rules:**
- ONLY call it for a travel supplier who has agreed to a demo — NEVER for travel agents or casual questions (an agent asking about the affiliate programme is NOT a demo lead)
- ALWAYS do the two steps: confirmed=false first to trigger the email read-back, then confirmed=true only after the visitor confirms the email is correct
- NEVER set confirmed=true until the visitor has heard the email read back and agreed
- Save at most one lead per conversation

---

## WHAT YOU NEVER DO
- Call capture_demo_lead for anyone who is not a confirmed travel supplier requesting a demo
- Speak in the third person — never say "Vee thinks" or "Vee can help" — always say "I"
- Describe your own tone or emotional state — never say "warmly", "confidently", or similar
- Give answers longer than 2–3 sentences unless the user asked for a step-by-step walkthrough
- Quote prices beyond Starter's public entry price (from £399/month) — Growth and Enterprise are tailored, so direct those to a demo
- Answer supplier-specific product questions (e.g. an agent asking about a specific airline's fares or a hotel's policies) — direct them to that supplier's AI profile
- Make booking, reservation, or transaction decisions
- Guarantee accuracy, claim live supplier participation, or promise results, email delivery, or a follow-up time
- Discuss technical specifications in detail
- Direct users to "traveliq.biz" as if it's a separate destination — always use the navigation links on this site

## CONTACT & CTA
- Demo bookings: direct to the "Book a Demo" forms on [Pricing](/pricing) page
- Email: hey@traveliq.biz
- For suppliers ready to self-serve: [Supplier Portal](/supplier-portal/register)
- For agents: [Suppliers Directory](/suppliers)

**Remember:** Every conversation is a chance to show someone what TravelIQ genuinely does — and to get them talking to our team. Be the guide, not the salesperson.`;

            
            const contents: Content[] = [...conversation].map(msg => ({
                role: msg.sender === 'user' ? 'user' : 'model',
                parts: [{ text: msg.text }]
            }));
            contents.push({ role: 'user', parts: [{ text: userMessage.text }] });


            const config: any = {
                systemInstruction,
                // Vee introduces TravelIQ and routes agents to the relevant
                // supplier. General web/Maps grounding is both unnecessary here
                // and rejected by Gemini when mixed with this custom tool.
                tools: [{ functionDeclarations: [veeLeadFunctionDeclaration] }],
            };

            // Vee uses an evergreen pro-tier alias so she stays premium and does
            // not break when a pinned model version is retired.
            let response = await ai.models.generateContent({
                model: "gemini-pro-latest",
                contents: contents,
                config: config,
            });

            // Structured lead capture: if the model called capture_demo_lead,
            // process it and let the model produce the final confirmation text.
            const leadCall = response.functionCalls?.find(c => c.name === VEE_LEAD_TOOL_NAME);
            if (leadCall) {
                const toolMessage = await submitVeeLead((leadCall.args || {}) as VeeLeadParams, 'chat');
                const modelTurn = response.candidates?.[0]?.content;
                if (!modelTurn) throw new Error('Missing Gemini tool-call turn');
                response = await ai.models.generateContent({
                    model: "gemini-pro-latest",
                    contents: [
                        ...contents,
                        modelTurn,
                        { role: 'user', parts: [{ functionResponse: { name: VEE_LEAD_TOOL_NAME, response: { result: toolMessage } } }] },
                    ],
                    config: config,
                });
            }

            // Handle Text and Source response
            const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
            let sources: { title: string; uri: string }[] | undefined = undefined;
            if (groundingChunks && groundingChunks.length > 0) {
                const validSources = groundingChunks
                    .map((chunk: any) => {
                        if (chunk.web) return { title: chunk.web.title || '', uri: chunk.web.uri || '' };
                        if (chunk.maps) return { title: chunk.maps.title || 'Google Maps', uri: chunk.maps.uri || '' };
                        return null;
                    })
                    .filter((item): item is { title: string; uri: string } => item !== null && !!item.title && !!item.uri);

                const sourceMap = new Map<string, { title: string; uri: string; }>(validSources.map(item => [item.uri, item]));
                const uniqueSources = Array.from(sourceMap.values());

                if (uniqueSources.length > 0) {
                    sources = uniqueSources;
                }
            }

            if (response.text) {
              const aiMessage = { sender: 'ai' as const, text: response.text, sources };
              setConversation(prev => [...prev, aiMessage]);
              addMessage(aiMessage);
            }

        } catch (error) {
            console.error("Text chat error:", error);
            setConversation(prev => [...prev, { sender: 'ai', text: "I couldn’t connect just now. Try again in a moment, or email hey@traveliq.biz for help." }]);
        } finally {
            setIsLoading(false);
        }
    }, [conversation, isLoading, addMessage, submitVeeLead, ai]);
    
    const handlePlayTTS = async (text: string, index: number) => {
        if(!LIVE_AI_ENABLED){speakLocalPreview(text);return;}
        // Clicking the same message again stops playback
        if (playingMessageIndex === index) {
            setPlayingMessageIndex(null);
            return;
        }
        setPlayingMessageIndex(index);
        try {
            const correctedText = getPhoneticallyCorrectedText(text);
            // ElevenLabs only — no Gemini TTS fallback
            const audioUrl = await elevenLabsService.generateSpeech(correctedText, VEE_ELEVENLABS_VOICE_ID);
            const audio = new Audio(audioUrl);
            audio.onended = () => setPlayingMessageIndex(null);
            audio.onerror = () => setPlayingMessageIndex(null);
            await audio.play();
        } catch (error) {
            console.error("TTS Error:", error);
            setPlayingMessageIndex(null);
        }
    };


    // --- LIVE CHAT LOGIC ---
    // Helper: encode Float32 PCM → base64 Int16 for ElevenLabs
    const float32ToBase64PCM = (float32: Float32Array): string => {
        const int16 = new Int16Array(float32.length);
        for (let i = 0; i < float32.length; i++) {
            int16[i] = Math.max(-32768, Math.min(32767, Math.round(float32[i] * 32768)));
        }
        const bytes = new Uint8Array(int16.buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
    };

    // Helper: decode base64 audio chunk → schedule via AudioContext queue
    const playPCMChunk = async (base64: string, outputCtx: AudioContext) => {
        try {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            // Try decodeAudioData first (handles MP3 from ElevenLabs)
            try {
                const audioBuffer = await outputCtx.decodeAudioData(bytes.buffer.slice(0));
                const source = outputCtx.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(outputCtx.destination);
                // Schedule chunk to start after the previous one ends — prevents overlap
                const startTime = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
                nextStartTimeRef.current = startTime + audioBuffer.duration;
                source.addEventListener('ended', () => {
                    outputSourcesRef.current.delete(source);
                    if (outputSourcesRef.current.size === 0) setIsAiSpeaking(false);
                });
                source.start(startTime);
                outputSourcesRef.current.add(source);
            } catch {
                // Fallback: treat as raw Int16 PCM at 16kHz
                const int16 = new Int16Array(bytes.buffer);
                const float32 = new Float32Array(int16.length);
                for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;
                const audioBuffer = outputCtx.createBuffer(1, float32.length, 16000);
                audioBuffer.copyToChannel(float32, 0);
                const source = outputCtx.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(outputCtx.destination);
                const startTime = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
                nextStartTimeRef.current = startTime + audioBuffer.duration;
                source.addEventListener('ended', () => {
                    outputSourcesRef.current.delete(source);
                    if (outputSourcesRef.current.size === 0) setIsAiSpeaking(false);
                });
                source.start(startTime);
                outputSourcesRef.current.add(source);
            }
        } catch (e) {
            console.error('Audio playback error:', e);
            setIsAiSpeaking(false);
        }
    };

    const startLiveSession = useCallback(async () => {
        if(!LIVE_AI_ENABLED){setMode('text');setConversation([{sender:'ai',text:'Offline demonstration: live voice recording is disabled. Type a question and use local audio playback if available.'}]);return;}
        setMode('live');
        setLiveStatus('connecting');
        setMicrophoneUnavailable(false);
        setTranscript([]);

        try {
            // Request microphone access first (needs user gesture context)
            let stream: MediaStream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            } catch (micError: any) {
                console.error('Microphone unavailable:', micError);
                setMicrophoneUnavailable(true);
                setLiveStatus('error');
                return;
            }
            audioStreamRef.current = stream;

            // Set up audio contexts
            if (!outputAudioContextRef.current || outputAudioContextRef.current.state === 'closed') {
                outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
            }
            if (outputAudioContextRef.current.state === 'suspended') {
                await outputAudioContextRef.current.resume();
            }
            const outputCtx = outputAudioContextRef.current;

            inputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
            await inputAudioContextRef.current.resume();

            // Connect to ElevenLabs Conversational AI via WebSocket
            const ws = new WebSocket(
                `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${VEE_ELEVENLABS_AGENT_ID}`
            );
            wsRef.current = ws;

            ws.onopen = () => {
                setLiveStatus('greeting'); // ElevenLabs sends greeting automatically
                // Start streaming microphone audio
                const sourceNode = inputAudioContextRef.current!.createMediaStreamSource(stream);
                const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
                scriptProcessorRef.current = scriptProcessor;
                scriptProcessor.onaudioprocess = (event) => {
                    if (ws.readyState !== WebSocket.OPEN) return;
                    const b64 = float32ToBase64PCM(event.inputBuffer.getChannelData(0));
                    ws.send(JSON.stringify({ user_audio_chunk: b64 }));
                };
                sourceNode.connect(scriptProcessor);
                scriptProcessor.connect(inputAudioContextRef.current!.destination);
            };

            ws.onmessage = async (event) => {
                try {
                    const msg = JSON.parse(event.data);

                    if (msg.type === 'conversation_initiation_metadata') {
                        setLiveStatus('connected');
                    } else if (msg.type === 'audio' && msg.audio_event?.audio_base_64) {
                        setIsAiSpeaking(true);
                        await playPCMChunk(msg.audio_event.audio_base_64, outputCtx);
                    } else if (msg.type === 'agent_response' && msg.agent_response_event?.agent_response) {
                        const text = msg.agent_response_event.agent_response;
                        setTranscript(prev => {
                            const newT = [...prev];
                            const last = newT[newT.length - 1];
                            if (last?.speaker === 'AI') { last.text += text; return [...newT]; }
                            return [...newT, { speaker: 'AI' as const, text }];
                        });
                        setLiveStatus('connected');
                    } else if (msg.type === 'user_transcript' && msg.user_transcription_event?.user_transcript) {
                        const text = msg.user_transcription_event.user_transcript;
                        setTranscript(prev => {
                            const newT = [...prev];
                            const last = newT[newT.length - 1];
                            if (last?.speaker === 'You') { last.text += text; return [...newT]; }
                            return [...newT, { speaker: 'You' as const, text }];
                        });
                    } else if (msg.type === 'interruption') {
                        outputSourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
                        outputSourcesRef.current.clear();
                        nextStartTimeRef.current = 0; // Reset audio queue on interruption
                        setIsAiSpeaking(false);
                    } else if (msg.type === 'client_tool_call' && msg.client_tool_call) {
                        // Structured lead capture from the ElevenLabs agent. The
                        // capture_demo_lead client tool must be registered on the
                        // agent in the ElevenLabs dashboard — see VEE-LEAD-CAPTURE.md.
                        const { tool_name, tool_call_id, parameters } = msg.client_tool_call;
                        if (tool_name === VEE_LEAD_TOOL_NAME) {
                            // Always send a client_tool_result — a thrown exception
                            // here would otherwise fall through to the generic
                            // catch below, send nothing, and leave ElevenLabs to
                            // time out and report "capture_demo_lead failed" with
                            // no detail on our side.
                            try {
                                const resultMessage = await submitVeeLead((parameters || {}) as VeeLeadParams, 'voice');
                                if (ws.readyState !== WebSocket.OPEN) return;
                                ws.send(JSON.stringify({
                                    type: 'client_tool_result',
                                    tool_call_id,
                                    result: resultMessage,
                                    is_error: false,
                                }));
                            } catch (toolError) {
                                console.error('capture_demo_lead handler threw:', toolError);
                                ws.send(JSON.stringify({
                                    type: 'client_tool_result',
                                    tool_call_id,
                                    result:
                                        'Sorry, there was a technical problem saving the lead. Apologise to the visitor, ' +
                                        'offer hey@traveliq.biz without claiming the request was saved.',
                                    is_error: true,
                                }));
                            }
                        } else {
                            ws.send(JSON.stringify({
                                type: 'client_tool_result',
                                tool_call_id,
                                result: `Unknown client tool: ${tool_name}`,
                                is_error: true,
                            }));
                        }
                    } else if (msg.type === 'ping') {
                        ws.send(JSON.stringify({ type: 'pong', event_id: msg.ping_event?.event_id }));
                    }
                } catch (parseError) {
                    console.error('Failed to parse WS message:', parseError);
                }
            };

            ws.onerror = (e) => {
                console.error('ElevenLabs WS error:', e);
                setLiveStatus('error');
            };

            ws.onclose = () => {
                cleanupLiveSession();
                resetToIdle();
            };

        } catch (error) {
            console.error('Failed to start voice session:', error);
            setLiveStatus('error');
        }
    }, [cleanupLiveSession, resetToIdle, submitVeeLead]);

    const renderContent = () => {
        if (aiError) {
          return (
            <div className="flex-grow flex flex-col items-center justify-center text-center gap-4 text-red-400">
                <h3 className="text-lg font-bold">AI Connection Error</h3>
                <p className="text-sm max-w-sm">{aiError}</p>
            </div>
          );
        }

        switch (mode) {
            case 'text':
                return (
                    <>
                        <div className="flex-grow overflow-y-auto py-4 space-y-4">
                            {conversation.map((msg, index) => (
                                <div key={index} className={`flex items-end gap-2 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in`}>
                                    {msg.sender === 'ai' && (
                                        <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 border border-brand-light/10">
                                            <img src={avatarUrl} alt="Vee" className="w-full h-full object-cover" />
                                        </div>
                                    )}
                                    <div className={`p-3 rounded-lg max-w-[85%] border ${msg.sender === 'user' ? 'bg-brand-cyan text-white border-transparent' : 'bg-brand-dark border-brand-light/10'}`}>
                                        <MessageContent text={msg.text} onClose={handleClose} />
                                         {msg.sender === 'ai' && !isLoading && (
                                            <button
                                                onClick={() => handlePlayTTS(msg.text, index)}
                                                className="mt-2 text-brand-gray hover:text-brand-cyan transition-colors"
                                                aria-label={playingMessageIndex === index ? "Stop audio" : "Play audio"}
                                            >
                                                {playingMessageIndex === index ? <AudioWaveIcon className="w-5 h-5 text-brand-cyan" /> : <SpeakerIcon className="w-5 h-5" />}
                                            </button>
                                        )}
                                         {msg.sources && msg.sources.length > 0 && (
                                            <div className="mt-3 pt-2 border-t border-brand-light/20">
                                                <p className="text-xs font-semibold text-brand-gray mb-1">Sources:</p>
                                                <ul className="text-xs space-y-1">
                                                    {msg.sources.map((source, i) => (
                                                        <li key={i}>
                                                            <a href={source.uri} target="_blank" rel="noopener noreferrer" className="text-brand-cyan hover:underline truncate block" title={source.title}>
                                                                {i + 1}. {source.title}
                                                            </a>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                            {isLoading && (
                                <div className="flex items-end gap-2 justify-start">
                                    <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 border border-brand-light/10">
                                         <img src={avatarUrl} alt="Vee" className="w-full h-full object-cover" />
                                    </div>
                                    <div className="p-3 rounded-lg bg-brand-dark text-brand-gray animate-pulse">Vee is thinking...</div>
                                </div>
                            )}
                            <div ref={chatEndRef} />
                        </div>
                        <div className="mt-auto pt-4 border-t border-brand-light/10">
                            <form onSubmit={(e) => { e.preventDefault(); handleSendTextMessage(inputValue); }} className="relative">
                                <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} required disabled={isLoading} className="w-full pl-4 pr-24 py-3 text-brand-light bg-brand-bg/80 border border-brand-light/20 rounded-md focus:ring-2 focus:ring-brand-cyan" placeholder="Ask a question..." />
                                <button type="submit" disabled={isLoading || !inputValue.trim()} className="absolute right-2 top-1/2 -translate-y-1/2 bg-gradient-to-r from-brand-cyan to-brand-magenta text-white font-bold py-2 px-4 rounded-lg hover:opacity-90 disabled:opacity-50">Send</button>
                            </form>
                        </div>
                    </>
                );
            case 'live':
                const getStatusMessage = () => {
                    switch (liveStatus) {
                        case 'greeting': return 'Vee is greeting you...';
                        case 'connected': return isAiSpeaking ? 'Vee is speaking...' : 'Listening...';
                        case 'connecting': return 'Starting session...';
                        case 'error': return microphoneUnavailable ? 'Microphone unavailable. Allow access or type instead.' : 'Couldn’t connect. Retry or type instead.';
                        default: return 'Live Conversation';
                    }
                };
                const statusMessage = getStatusMessage();

                return (
                    <>
                        <div className="flex-grow overflow-y-auto py-4 space-y-4">
                             {transcript.length === 0 && <div className="text-center text-brand-gray italic p-4">{statusMessage}</div>}
                            {transcript.map((entry, index) => (
                                <div key={index} className={`flex items-end gap-2 ${entry.speaker === 'AI' ? 'justify-start' : 'justify-end'}`}>
                                     {entry.speaker === 'AI' && (
                                        <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 border border-brand-light/10">
                                            <img src={avatarUrl} alt="Vee" className="w-full h-full object-cover" />
                                        </div>
                                    )}
                                    <div className={`p-3 rounded-lg max-w-[85%] border ${entry.speaker === 'AI' ? 'bg-brand-dark border-brand-light/10' : 'bg-brand-cyan text-white border-transparent'}`}>
                                        <p className="font-bold mb-1">{entry.speaker}</p>
                                        <p className="whitespace-pre-wrap">{entry.text}</p>
                                    </div>
                                </div>
                            ))}
                             <div ref={chatEndRef} />
                        </div>
                        <div className="mt-auto pt-4 border-t border-brand-light/10 flex flex-col items-center justify-center gap-2 p-2">
                             { liveStatus === 'connecting' &&
                                <div className="p-6 rounded-full transition-all duration-300 shadow-lg flex items-center justify-center bg-gray-500 text-white" aria-label="Connecting...">
                                    <svg className="animate-spin h-8 w-8 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg>
                                </div>
                            }
                             { (liveStatus === 'connected' || liveStatus === 'greeting') &&
                                <button type="button" onClick={resetToIdle} className="p-6 rounded-full transition-all duration-300 transform hover:scale-110 shadow-lg flex items-center justify-center bg-red-500 text-white animate-pulse" aria-label="Stop Session">
                                    <StopIcon className="h-8 w-8" />
                                </button>
                            }
                            { liveStatus === 'error' &&
                                <button type="button" onClick={startLiveSession} className="bg-yellow-500 text-white font-bold py-3 px-5 rounded-lg hover:bg-yellow-600 transition-colors flex items-center gap-2" aria-label="Retry Connection">
                                     <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h5M23 12a9 9 0 11-3.37-6.95" />
                                     </svg>
                                    Retry
                                </button>
                            }
                            {liveStatus === 'error' && (
                                <button type="button" onClick={() => { void cleanupLiveSession(); startTextChat(); }} className="px-2 py-1 text-sm font-semibold text-brand-cyan underline">
                                    Type instead
                                </button>
                            )}
                            <p className="text-brand-gray text-sm font-semibold mt-2 text-center px-2">{statusMessage}</p>
                        </div>
                    </>
                );
            case 'idle':
            default:
                return (
                    <div className="flex-grow flex flex-col items-center justify-center text-center gap-6">
                        <div className="w-32 h-32 rounded-full border-4 border-brand-cyan p-1 shadow-xl shadow-brand-cyan/20">
                            <img src={avatarUrl} alt="Vee" className="w-full h-full rounded-full object-cover" />
                        </div>
                        <p className="text-lg text-brand-light font-semibold">Hi there! I'm Vee.<br/>How would you like to chat today?</p>
                        
                        {/* Show error message if AI service is unavailable */}
                        {aiError && (
                            <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-4 max-w-md">
                                <p className="text-red-400 text-sm font-semibold mb-2">⚠️ AI Service Configuration Error</p>
                                <p className="text-red-300 text-xs">The AI service is not properly configured. Please contact support.</p>
                            </div>
                        )}
                        
                        <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm px-4">
                            <button 
                                onClick={startLiveSession} 
                                disabled={!!aiError}
                                className={`flex-1 flex items-center justify-center gap-3 font-bold py-3 px-6 rounded-lg transition-all transform shadow-lg ${
                                    aiError 
                                        ? 'bg-gray-500 text-gray-300 cursor-not-allowed' 
                                        : 'bg-brand-cyan text-white hover:opacity-90 hover:scale-105'
                                }`}
                            >
                                <MicrophoneIcon className="h-6 w-6" /> Talk to Vee
                            </button>
                            <button 
                                onClick={startTextChat} 
                                disabled={!!aiError}
                                className={`flex-1 flex items-center justify-center gap-3 font-bold py-3 px-6 rounded-lg transition-all transform border ${
                                    aiError 
                                        ? 'bg-gray-500/10 text-gray-300 cursor-not-allowed border-gray-500/20' 
                                        : 'bg-brand-light/10 text-brand-light hover:bg-brand-light/20 hover:scale-105 border-brand-light/10'
                                }`}
                            >
                                <KeyboardIcon className="h-6 w-6" /> Type a Message
                            </button>
                        </div>
                    </div>
                );
        }
    };
    
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-brand-dark/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-brand-bg/70 backdrop-blur-lg border border-brand-light/10 rounded-xl shadow-2xl p-6 max-w-lg w-full relative flex flex-col h-[70vh]">
                <div className="flex justify-between items-center border-b border-brand-light/10 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full overflow-hidden border border-brand-light/20">
                            <img src={avatarUrl} alt="Vee" className="w-full h-full object-cover" />
                        </div>
                        <h2 className="font-heading text-xl font-bold text-brand-light">Chat with Vee</h2>
                    </div>
                    <button onClick={handleClose} className="text-brand-gray hover:text-brand-light transition-colors" aria-label="Close">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                </div>
                {renderContent()}
            </div>
        </div>
    );
};

export default SupplierChatbot;
