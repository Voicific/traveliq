import { AffiliateSettlementAdmin } from '../components/AffiliateSettlement';
import React, { useState, useEffect, useCallback } from 'react';
import { BetaAdmin } from './FoundingBetaPage.tsx';
import { supabase } from '../lib/supabase.ts';
import {
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Linkedin,
  Mail,
  Building2,
  Globe,
  Calendar,
  TrendingUp,
  PoundSterling,
  AlertCircle,
  Star,
} from 'lucide-react';

/* ─── Types ─────────────────────────────────────────────────────────── */
interface Application {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  country: string;
  role: string;
  company: string | null;
  linkedin: string | null;
  experience: string;
  supplier_types: string[];
  network_size: string | null;
  methods: string[];
  notes: string | null;
  status: string;
  created_at: string;
}

interface Introduction {
  id: string;
  affiliate_id: string;
  supplier_company: string;
  contact_name: string;
  contact_email: string;
  supplier_type: string;
  status: string;
  subscription_type: string | null;
  subscription_value: number | null;
  signed_at: string | null;
  admin_notes: string | null;
  registered_at: string;
  accepted_at: string | null;
  protected_until: string | null;
  affiliate_name?: string;
  affiliate_email?: string;
  affiliate_tier?: string;
  commission_rate?: number;
  affiliate_referral_events?: {event_type:string;occurred_at:string;recorded_at:string;evidence_reference:string}[];
}

interface CommissionRow {
  id: string;
  affiliate_id: string;
  introduction_id: string;
  period_label: string;
  subscription_type: string;
  subscription_value: number;
  commission_rate: number;
  commission_amount: number;
  status: string;
  due_date: string | null;
  paid_at: string | null;
  payment_reference: string | null;
  supplier_company?: string;
  affiliate_name?: string;
}

interface AffiliateProfile {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  tracking_code: string;
  tier: string;
  commission_rate: number;
  status: string;
  accepted_at: string;
  founding_slot: number | null;
  total_introductions?: number;
  signed_count?: number;
  annual_count?: number;
  monthly_count?: number;
  total_commission_earned?: number;
  commission_pending?: number;
}

/* ─── Helpers ────────────────────────────────────────────────────────── */
const fmt = (v: number | null | undefined) =>
  v == null ? '—' : `£${Number(v).toFixed(2)}`;

const fmtDate = (s: string | null | undefined) => {
  if (!s) return '—';
  return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const generateTrackingCode = (_firstName: string, _lastName: string) => {
  return 'TIQ-'+crypto.randomUUID().replace(/-/g,'').slice(0,16).toUpperCase();
};

const PIPELINE_STATUSES = [
  'registered', 'contacted', 'demo_scheduled', 'demo_done',
  'proposal_sent', 'signed', 'lost', 'duplicate',
];

const STATUS_COLOURS: Record<string, string> = {
  registered:      'bg-gray-700/40 text-gray-300',
  contacted:       'bg-blue-900/40 text-blue-300',
  demo_scheduled:  'bg-cyan-900/40 text-cyan-300',
  demo_done:       'bg-teal-900/40 text-teal-300',
  proposal_sent:   'bg-amber-900/40 text-amber-300',
  signed:          'bg-green-900/40 text-green-300',
  lost:            'bg-red-900/40 text-red-300',
  duplicate:       'bg-gray-900/40 text-gray-500',
};

/* ─── Shared UI ─────────────────────────────────────────────────────── */
const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="mb-8">
    <h2 className="text-xl font-bold text-white mb-4">{title}</h2>
    {children}
  </div>
);

const Badge: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${className}`}>{children}</span>
);

const inputClass = 'px-3 py-2 text-sm text-white bg-[#0a1628]/80 border border-cyan-400/20 rounded-lg focus:ring-1 focus:ring-cyan-400 outline-none';

/* ─── Tab 1: Applications ────────────────────────────────────────────── */
const ApplicationsTab: React.FC = () => {
  const [apps, setApps] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [trackingCode, setTrackingCode] = useState('');
  const [acceptNotes, setAcceptNotes] = useState('');
  const [allocated, setAllocated] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<{ id: string; msg: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const q = supabase
      .from('affiliate_applications')
      .select('*')
      .order('created_at', { ascending: false });
    if (filter !== 'all') q.eq('status', filter);
    const { data } = await q;
    setApps(data ?? []);
    const slots = await supabase.from('founding_affiliate_allocations').select('slot',{count:'exact',head:true});
    setAllocated(slots.error ? null : slots.count);
    setLoading(false);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const handleAccept = async (app: Application) => {
    const code = trackingCode.trim() || generateTrackingCode(app.first_name, app.last_name);
    const { error } = await supabase.rpc('accept_affiliate_application', {
      p_application_id: app.id,
      p_tracking_code: code,
      p_notes: acceptNotes.trim(),
    });
    if (error) {
      setActionMessage({ id: app.id, msg: error.message, ok: false });
    } else {
      setActionMessage({ id: app.id, msg: `Accepted. Tracking code: ${code}`, ok: true });
      setAccepting(null);
      setTrackingCode('');
      setAcceptNotes('');
      load();
    }
  };

  const handleReject = async (appId: string) => {
    const { error } = await supabase
      .from('affiliate_applications')
      .update({ status: 'rejected' })
      .eq('id', appId);
    if (error) {
      setActionMessage({ id: appId, msg: error.message, ok: false });
    } else {
      setActionMessage({ id: appId, msg: 'Application rejected.', ok: true });
      load();
    }
  };

  return (
    <div>
      <p className="mb-4 text-cyan-300 text-sm">Founding places allocated: {allocated ?? "—"} / 50. The 51st application stays pending.</p>
      {/* Filter bar */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        {(['pending', 'approved', 'rejected', 'all'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
              filter === f ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/30' : 'text-gray-400 hover:text-white border border-transparent'
            }`}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
        <button onClick={load} className="ml-auto text-gray-500 hover:text-white transition-colors">
          <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {loading ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : apps.length === 0 ? (
        <p className="text-gray-500 text-sm">No {filter === 'all' ? '' : filter} applications.</p>
      ) : (
        <div className="space-y-3">
          {apps.map(app => (
            <div key={app.id} className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl overflow-hidden">
              {/* Summary row */}
              <div className="flex items-center gap-4 p-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{app.first_name} {app.last_name}</span>
                    <Badge className={
                      app.status === 'pending' ? 'bg-amber-900/40 text-amber-300' :
                      app.status === 'approved' ? 'bg-green-900/40 text-green-300' :
                      'bg-red-900/40 text-red-300'
                    }>{app.status}</Badge>
                  </div>
                  <div className="flex items-center gap-3 mt-0.5 text-xs text-gray-400 flex-wrap">
                    <span className="flex items-center gap-1"><Mail className="w-3 h-3" strokeWidth={1.5} />{app.email}</span>
                    {app.company && <span className="flex items-center gap-1"><Building2 className="w-3 h-3" strokeWidth={1.5} />{app.company}</span>}
                    <span className="flex items-center gap-1"><Globe className="w-3 h-3" strokeWidth={1.5} />{app.country}</span>
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" strokeWidth={1.5} />{fmtDate(app.created_at)}</span>
                  </div>
                </div>
                <button onClick={() => setExpanded(p => p === app.id ? null : app.id)}
                  className="text-gray-500 hover:text-white transition-colors shrink-0">
                  {expanded === app.id ? <ChevronUp className="w-5 h-5" strokeWidth={1.5} /> : <ChevronDown className="w-5 h-5" strokeWidth={1.5} />}
                </button>
              </div>

              {/* Expanded detail */}
              {expanded === app.id && (
                <div className="px-4 pb-4 border-t border-cyan-400/10 pt-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div><span className="text-gray-500">Role: </span><span className="text-gray-200">{app.role}</span></div>
                    <div><span className="text-gray-500">Experience: </span><span className="text-gray-200">{app.experience}</span></div>
                    {app.network_size && <div><span className="text-gray-500">Network size: </span><span className="text-gray-200">{app.network_size}</span></div>}
                    {app.phone && <div><span className="text-gray-500">Phone: </span><span className="text-gray-200">{app.phone}</span></div>}
                    {app.linkedin && (
                      <div className="flex items-center gap-1">
                        <Linkedin className="w-3.5 h-3.5 text-blue-400" strokeWidth={1.5} />
                        <a href={app.linkedin} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline text-xs truncate">{app.linkedin}</a>
                      </div>
                    )}
                  </div>
                  {app.supplier_types?.length > 0 && (
                    <div><span className="text-xs text-gray-500">Target supplier types: </span>
                      <span className="text-xs text-gray-300">{app.supplier_types.join(', ')}</span>
                    </div>
                  )}
                  {app.methods?.length > 0 && (
                    <div><span className="text-xs text-gray-500">Methods: </span>
                      <span className="text-xs text-gray-300">{app.methods.join(', ')}</span>
                    </div>
                  )}
                  {app.notes && (
                    <div className="bg-[#0a1628]/60 rounded-lg p-3 text-sm text-gray-300 border border-cyan-400/10">
                      <p className="text-xs text-gray-500 mb-1">Additional notes:</p>
                      {app.notes}
                    </div>
                  )}

                  {/* Action message */}
                  {actionMessage?.id === app.id && (
                    <p className={`text-sm font-semibold ${actionMessage.ok ? 'text-cyan-400' : 'text-red-400'}`}>
                      {actionMessage.msg}
                    </p>
                  )}

                  {/* Accept / Reject */}
                  {app.status === 'pending' && (
                    <div className="space-y-3 pt-2">
                      {accepting === app.id ? (
                        <div className="space-y-3 bg-cyan-400/5 border border-cyan-400/20 rounded-lg p-4">
                          <p className="text-sm text-cyan-300 font-semibold">Confirm acceptance</p>
                          <div>
                            <label className="text-xs text-gray-400">Tracking code <span className="text-gray-600">(auto-generated if blank)</span></label>
                            <input type="text" value={trackingCode}
                              onChange={e => setTrackingCode(e.target.value.toUpperCase())}
                              placeholder="Auto-generated code"
                              className={`${inputClass} w-full mt-1`} />
                          </div>

                          <label className="block text-xs text-gray-400">Signed partner agreement and eligibility verification reference<input value={acceptNotes} onChange={e=>setAcceptNotes(e.target.value)} maxLength={250} placeholder="Agreement reference; no private documents" className={inputClass+" w-full mt-1"}/></label>
                          <div className="flex gap-3">
                            <button disabled={acceptNotes.trim().length<8 || allocated===50} onClick={() => handleAccept(app)}
                              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-green-500/20 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-500/30 transition-colors">
                              <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} /> Confirm Accept
                            </button>
                            <button onClick={() => { setAccepting(null); setTrackingCode(''); setAcceptNotes(''); }}
                              className="px-4 py-2 text-sm text-gray-400 hover:text-white border border-transparent rounded-lg transition-colors">
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex gap-3">
                          <button onClick={() => setAccepting(app.id)}
                            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-green-500/20 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-500/30 transition-colors">
                            <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} /> Accept
                          </button>
                          <button onClick={() => handleReject(app.id)}
                            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-red-500/10 text-red-400 border border-red-500/20 rounded-lg hover:bg-red-500/20 transition-colors">
                            <XCircle className="w-4 h-4" strokeWidth={1.5} /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ─── Tab 2: Introductions ───────────────────────────────────────────── */
const IntroductionsTab: React.FC = () => {
  const [intros, setIntros] = useState<Introduction[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [editData, setEditData] = useState<Partial<Introduction>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ id: string; msg: string; ok: boolean } | null>(null);

  const [protectionRefs,setProtectionRefs] = useState<Record<string,string>>({});
  const [protectionTimes,setProtectionTimes] = useState<Record<string,string>>({});
  const [signatureTime,setSignatureTime] = useState('');
  const [signatureRef,setSignatureRef] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    // Fetch introductions joined with affiliate name/email/tier
    const { data: introData } = await supabase
      .from('affiliate_introductions')
      .select('*, affiliate_profiles(first_name, last_name, email, tier, commission_rate), affiliate_referral_events(event_type, occurred_at, recorded_at, evidence_reference)')
      .order('registered_at', { ascending: false });

    const rows: Introduction[] = (introData ?? []).map((r: any) => ({
      ...r,
      affiliate_name: r.affiliate_profiles
        ? `${r.affiliate_profiles.first_name} ${r.affiliate_profiles.last_name}` : '—',
      affiliate_email: r.affiliate_profiles?.email ?? '—',
      affiliate_tier: r.affiliate_profiles?.tier ?? '—',
      commission_rate: r.affiliate_profiles?.commission_rate ?? 20,
    }));

    setIntros(statusFilter === 'all' ? rows : rows.filter(r => r.status === statusFilter));
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);

  const recordProtection = async (intro:Introduction,extend:boolean) => {
    setSaving(true);
    const {error}=await supabase.rpc(extend ? "extend_founding_referral" : "accept_founding_referral",{p_id:intro.id,p_reference:protectionRefs[intro.id]?.trim(),p_occurred_at:new Date(protectionTimes[intro.id]).toISOString()});
    setSaving(false);
    setMessage({id:intro.id,msg:error?error.message:extend?"Written extension recorded.":"Written acceptance recorded. No email was sent.",ok:!error});
    if(!error){setProtectionRefs(p=>({...p,[intro.id]:""}));setProtectionTimes(p=>({...p,[intro.id]:""}));load();}
  };

  const handleSave = async (intro: Introduction) => {
    setSaving(true);
    const update: Record<string, any> = {
      status: editData.status ?? intro.status,
      subscription_type: editData.subscription_type ?? intro.subscription_type,
      subscription_value: editData.subscription_value ?? intro.subscription_value,
      admin_notes: null,
    };
    const newSignature=update.status === 'signed' && intro.status !== 'signed';
    if(newSignature && (!signatureTime || signatureRef.trim().length<8 || !update.subscription_type)){
      setSaving(false);
      setMessage({id:intro.id,msg:'Enter the actual contract signature date/time, evidence reference and subscription type.',ok:false});
      return;
    }
    const {error}=newSignature
      ? await supabase.rpc('record_founding_signature',{p_id:intro.id,p_reference:signatureRef.trim(),p_occurred_at:new Date(signatureTime).toISOString(),p_subscription_type:update.subscription_type,p_subscription_value:update.subscription_value})
      : await supabase.from('affiliate_introductions').update(update).eq('id',intro.id);

    setSaving(false);
    if (error) {
      setMessage({ id: intro.id, msg: error.message, ok: false });
    } else {
      // Signing is not a payment. Use the confirmed payment form below.
      setMessage({ id: intro.id, msg: 'Saved.', ok: true });
      setEditing(null);
      setEditData({});
      load();
    }
  };

  return (
    <div>
      {/* Filter */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        {['all', ...PIPELINE_STATUSES].map(f => (
          <button key={f} onClick={() => setStatusFilter(f)}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              statusFilter === f ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/30' : 'text-gray-500 hover:text-white border border-transparent'
            }`}>
            {f === 'all' ? 'All' : f.replace('_', ' ')}
          </button>
        ))}
        <button onClick={load} className="ml-auto text-gray-500 hover:text-white transition-colors">
          <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Annual-first nudge banner */}
      <div className="mb-5 flex items-start gap-3 bg-cyan-400/5 border border-cyan-400/20 rounded-lg p-4">
        <Star className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" strokeWidth={1.5} />
        <p className="text-xs text-cyan-200">
          <strong>Record actual billing terms.</strong> Both monthly and annual subscriptions qualify when eligible payments are received.
        </p>
      </div>

      {loading ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : intros.length === 0 ? (
        <p className="text-gray-500 text-sm">No introductions found.</p>
      ) : (
        <div className="space-y-3">
          {intros.map(intro => (
            <div key={intro.id} className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl overflow-hidden">
              <div className="p-4 space-y-2">
                {/* Header row */}
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-white">{intro.supplier_company}</span>
                      <Badge className={STATUS_COLOURS[intro.status] ?? 'bg-gray-800 text-gray-400'}>
                        {intro.status.replace('_', ' ')}
                      </Badge>
                      {intro.subscription_type === 'annual' && (
                        <Badge className="bg-cyan-900/40 text-cyan-300">Annual ★</Badge>
                      )}
                      {intro.subscription_type === 'monthly' && (
                        <Badge className="bg-amber-900/40 text-amber-300">Monthly</Badge>
                      )}
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5 flex gap-3 flex-wrap">
                      <span>{intro.contact_name} · {intro.contact_email}</span>
                      <span className="text-gray-600">|</span>
                      <span>Affiliate: <span className="text-gray-300">{intro.affiliate_name}</span> ({intro.affiliate_tier} · {intro.commission_rate}%)</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      Registered {fmtDate(intro.registered_at)}
                      {intro.accepted_at ? " · Written acceptance "+fmtDate(intro.accepted_at) : " · Awaiting written acceptance"}
                      {intro.protected_until ? " · Protected until "+fmtDate(intro.protected_until) : ""}
                      {intro.protected_until && !['signed','lost','duplicate'].includes(intro.status) && Date.parse(intro.protected_until)-Date.now()<14*864e5 &&
                        <span className="ml-2 text-amber-300">{Date.parse(intro.protected_until)<Date.now()?'Protection expired; review evidence before closing':'Protection expires within 14 days'}</span>}
                      {intro.signed_at ? ` · Signed ${fmtDate(intro.signed_at)}` : ''}
                      {intro.subscription_value ? ` · ${fmt(intro.subscription_value)}/year` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (editing === intro.id) { setEditing(null); setEditData({}); }
                      else { setEditing(intro.id); setSignatureTime(''); setSignatureRef(''); setEditData({ status: intro.status, subscription_type: intro.subscription_type, subscription_value: intro.subscription_value, admin_notes: intro.admin_notes }); }
                    }}
                    className="text-xs px-3 py-1.5 rounded-lg bg-cyan-400/10 text-cyan-300 border border-cyan-400/20 hover:bg-cyan-400/20 transition-colors shrink-0"
                  >
                    {editing === intro.id ? 'Cancel' : 'Update'}
                  </button>
                </div>

                {['registered','contacted','demo_scheduled','demo_done','proposal_sent'].includes(intro.status) && <div className="flex flex-wrap gap-2 items-center mt-3">
                  <label className="text-xs text-gray-400">Written {intro.accepted_at?'extension':'acceptance'} reference
                    <input value={protectionRefs[intro.id]??''} onChange={e=>setProtectionRefs(p=>({...p,[intro.id]:e.target.value}))} maxLength={250} className={inputClass+' block w-full'} placeholder="Record only after written confirmation"/>
                  </label>
                  <label className="text-xs text-gray-400">Actual written {intro.accepted_at?'extension':'acceptance'} time (local time)
                    <input type="datetime-local" step="1" value={protectionTimes[intro.id]??''} onChange={e=>setProtectionTimes(p=>({...p,[intro.id]:e.target.value}))} className={inputClass+' block w-full'}/>
                  </label>
                  <button type="button" disabled={saving||!protectionTimes[intro.id]||(protectionRefs[intro.id]?.trim().length??0)<8} onClick={()=>recordProtection(intro,!!intro.accepted_at)} className="px-3 py-2 text-xs rounded bg-cyan-600 text-white">{intro.accepted_at?'Record extension':'Record written acceptance'}</button>
                  <p className="text-xs text-gray-400 w-full">Use the actual written confirmation time, even when recording it later, and an internal evidence reference. Verify eligibility and existing opportunities before accepting. Recording does not send an email.</p>
                </div>}
                {!!intro.affiliate_referral_events?.length && <details className="mt-2 text-xs text-gray-400">
                  <summary className="cursor-pointer text-cyan-300">Written referral audit history</summary>
                  <ul className="mt-2 space-y-1">{[...intro.affiliate_referral_events].sort((a,b)=>Date.parse(a.recorded_at)-Date.parse(b.recorded_at)).map(event=>
                    <li key={event.event_type+event.recorded_at}>{event.event_type} · occurred {new Date(event.occurred_at).toLocaleString()} · recorded {new Date(event.recorded_at).toLocaleString()} · Ref: {event.evidence_reference}</li>)}</ul>
                </details>}
                {message?.id===intro.id && editing!==intro.id && <p role="status" className={message.ok?"text-cyan-300 text-xs":"text-red-400 text-xs"}>{message.msg}</p>}
                {/* Edit panel */}
                {editing === intro.id && (
                  <div className="mt-3 bg-[#0a1628]/60 border border-cyan-400/10 rounded-lg p-4 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Pipeline Status</label>
                        <select value={editData.status ?? intro.status}
                          onChange={e => setEditData(p => ({ ...p, status: e.target.value }))}
                          className={`${inputClass} w-full`}>
                          {PIPELINE_STATUSES.map(s => (
                            <option key={s} value={s}>{s.replace('_', ' ')}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">
                          Subscription Type
                          <span className="ml-1 text-cyan-400">← prefer Annual</span>
                        </label>
                        <select
                          value={editData.subscription_type ?? ''}
                          onChange={e => setEditData(p => ({ ...p, subscription_type: e.target.value || null }))}
                          className={`${inputClass} w-full`}>
                          <option value="">Not set</option>
                          <option value="annual">Annual ★ (recommended)</option>
                          <option value="monthly">Monthly</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Contract value (£ per billing period)</label>
                        <input type="number" min="0" step="0.01"
                          value={editData.subscription_value ?? ''}
                          onChange={e => setEditData(p => ({ ...p, subscription_value: parseFloat(e.target.value) || null }))}
                          placeholder="e.g. 3600"
                          className={`${inputClass} w-full`} />
                        {editData.subscription_value && intro.commission_rate && (
                          <p className="text-xs text-cyan-400 mt-1">
                            Illustrative commission if paid: {fmt((editData.subscription_value as number) * intro.commission_rate / 100)}
                          </p>
                        )}
                      </div>
                    </div>

                    {editData.status === 'signed' && intro.status !== 'signed' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="text-xs text-gray-400">Actual contract signature time (local time)
                          <input type="datetime-local" step="1" value={signatureTime} onChange={e=>setSignatureTime(e.target.value)} className={inputClass+' block w-full'} />
                        </label>
                        <label className="text-xs text-gray-400">Signed contract evidence reference
                          <input value={signatureRef} onChange={e=>setSignatureRef(e.target.value)} maxLength={250} placeholder="Internal approved contract reference" className={inputClass+' block w-full'}/>
                        </label>
                        <p className="text-xs text-gray-400 sm:col-span-2">Enter the actual signature time, even if recording it later. The reference is for internal audit; do not paste the contract or personal details.</p>
                      </div>
                    )}
                    {(editData.status === 'signed') && (
                      <div className="flex items-start gap-2 bg-green-900/20 border border-green-500/20 rounded-lg p-3">
                        <AlertCircle className="w-4 h-4 text-green-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                        <p className="text-xs text-green-300">
                          Marking as <strong>Signed</strong> does not create commission. Record each verified payment separately.
                        </p>
                      </div>
                    )}
                    {message?.id === intro.id && (
                      <p className={`text-sm font-semibold ${message.ok ? 'text-cyan-400' : 'text-red-400'}`}>{message.msg}</p>
                    )}
                    <button onClick={() => handleSave(intro)} disabled={saving}
                      className="px-5 py-2 text-sm font-semibold bg-gradient-to-r from-cyan-500 to-blue-600 text-white rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50">
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ─── Tab 3: Commissions ─────────────────────────────────────────────── */
const CommissionsTab: React.FC = () => {
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [updating, setUpdating] = useState<string | null>(null);
  const [paymentError,setPaymentError]=useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('affiliate_commissions')
      .select('*, affiliate_introductions(supplier_company), affiliate_profiles(first_name, last_name)')
      .order('created_at', { ascending: false });

    const enriched: CommissionRow[] = (data ?? []).map((r: any) => ({
      ...r,
      supplier_company: r.affiliate_introductions?.supplier_company ?? '—',
      affiliate_name: r.affiliate_profiles
        ? `${r.affiliate_profiles.first_name} ${r.affiliate_profiles.last_name}` : '—',
    }));

    setRows(statusFilter === 'all' ? enriched : enriched.filter(r => r.status === statusFilter));
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);

  const approve = async (commId: string) => {
    setUpdating(commId);
    const {error}=await supabase.from('affiliate_commissions').update({ status: 'approved' }).eq('id', commId);
    setPaymentError(error?.message??'');
    setUpdating(null);
    load();
  };

  const totalPending = rows
    .filter(r => r.status === 'pending' || r.status === 'approved')
    .reduce((s, r) => s + r.commission_amount, 0);

  const annualShare = rows.filter(r => r.subscription_type === 'annual').length;
  const totalCount = rows.length;

  return (
    <div>
      {paymentError&&<p role="alert" className="text-red-300 mb-3">{paymentError}</p>}
      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-4">
          <p className="text-2xl font-extrabold text-white">{fmt(totalPending)}</p>
          <p className="text-xs text-gray-400 mt-0.5">Pending / approved commission</p>
        </div>
        <div className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-cyan-400" strokeWidth={1.5} />
            <p className="text-2xl font-extrabold text-cyan-400">
              {totalCount > 0 ? Math.round(annualShare / totalCount * 100) : 0}%
            </p>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">Annual subscriptions (target: &gt;80%)</p>
        </div>
        <div className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-4">
          <p className="text-2xl font-extrabold text-white">{totalCount}</p>
          <p className="text-xs text-gray-400 mt-0.5">Commission records shown</p>
        </div>
      </div>

      {/* Filter */}
      <div className="flex items-center gap-2 mb-5 flex-wrap">
        {['pending', 'approved', 'paid', 'disputed', 'all'].map(f => (
          <button key={f} onClick={() => setStatusFilter(f)}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              statusFilter === f ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/30' : 'text-gray-500 hover:text-white border border-transparent'
            }`}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
        <button onClick={load} className="ml-auto text-gray-500 hover:text-white transition-colors">
          <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {loading ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-gray-500 text-sm">No {statusFilter === 'all' ? '' : statusFilter} commissions.</p>
      ) : (
        <div className="space-y-3">
          {rows.map(row => (
            <div key={row.id} className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-semibold text-white">{row.affiliate_name}</span>
                    <Badge className={
                      row.status === 'paid' ? 'bg-green-900/40 text-green-300' :
                      row.status === 'approved' ? 'bg-cyan-900/40 text-cyan-300' :
                      'bg-amber-900/40 text-amber-300'
                    }>{row.status}</Badge>
                    {row.subscription_type === 'annual'
                      ? <Badge className="bg-cyan-900/30 text-cyan-400">Annual ★</Badge>
                      : <Badge className="bg-amber-900/30 text-amber-400">Monthly</Badge>}
                  </div>
                  <div className="text-xs text-gray-400 flex gap-3 flex-wrap">
                    <span>{row.supplier_company} · {row.period_label}</span>
                    <span className="text-gray-600">|</span>
                    <span>Sub value: {fmt(row.subscription_value)}</span>
                    <span>Rate: {row.commission_rate}%</span>
                    <span className="font-semibold text-white">Commission: {fmt(row.commission_amount)}</span>
                  </div>
                  {row.due_date && <p className="text-xs text-gray-500 mt-0.5">Due: {fmtDate(row.due_date)}</p>}
                  {row.paid_at && <p className="text-xs text-green-400 mt-0.5">Paid {fmtDate(row.paid_at)} · Ref: {row.payment_reference ?? 'n/a'}</p>}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  {row.status === 'pending' && (
                    <button onClick={() => approve(row.id)} disabled={updating === row.id}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-400/10 text-cyan-300 border border-cyan-400/20 hover:bg-cyan-400/20 transition-colors disabled:opacity-50">
                      Approve
                    </button>
                  )}
                  {row.status !== 'disputed' && <button className="text-xs text-amber-300" onClick={async()=>{const {error}=await supabase.from('affiliate_commissions').update({status:'disputed'}).eq('id',row.id);setPaymentError(error?.message??'');load();}}>Flag dispute (refund amounts in settlement tab)</button>}
                  {row.status === 'approved' && <span className="text-xs text-amber-200">Use monthly payout preparation; actual transfer remains disabled</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ─── Tab 4: Affiliates ──────────────────────────────────────────────── */
const AffiliatesTab: React.FC = () => {
  const [affiliates, setAffiliates] = useState<AffiliateProfile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('affiliate_summary')
        .select('*')
        .order('accepted_at', { ascending: false });
      setAffiliates(data ?? []);
      setLoading(false);
    })();
  }, []);

  return (
    <div>
      {loading ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : affiliates.length === 0 ? (
        <p className="text-gray-500 text-sm">No affiliates yet. Accept applications in the Applications tab.</p>
      ) : (
        <div className="space-y-3">
          {affiliates.map(a => (
            <div key={a.id} className="bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-semibold text-white">{(a as AffiliateProfile & {full_name?:string}).full_name || (a.first_name+' '+a.last_name)}</span>
                    <Badge className="bg-cyan-400/10 text-cyan-300">{a.founding_slot ? `Founding ${a.founding_slot}/50 · 20%` : 'Legacy profile · review required'}</Badge>
                    <Badge className={(a as AffiliateProfile & {affiliate_status?:string}).affiliate_status === 'active' ? 'bg-green-900/30 text-green-400' : 'bg-red-900/30 text-red-400'}>
                      {(a as AffiliateProfile & {affiliate_status?:string}).affiliate_status}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-400">{a.email} · Accepted {fmtDate(a.accepted_at)}</p>
                  <div className="flex gap-4 mt-2 text-xs">
                    <span className="text-gray-400">Intros: <span className="text-white font-semibold">{a.total_introductions ?? 0}</span></span>
                    <span className="text-gray-400">Signed: <span className="text-green-400 font-semibold">{a.signed_count ?? 0}</span></span>
                    <span className="text-gray-400">Annual: <span className="text-cyan-400 font-semibold">{a.annual_count ?? 0}</span></span>
                    <span className="text-gray-400">Monthly: <span className="text-amber-400 font-semibold">{a.monthly_count ?? 0}</span></span>
                    <span className="text-gray-400">Earned: <span className="text-white font-semibold">{fmt(a.total_commission_earned)}</span></span>
                    <span className="text-gray-400">Pending: <span className="text-amber-300 font-semibold">{fmt(a.commission_pending)}</span></span>
                  </div>
                </div>

              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const ConfirmedPayments:React.FC=()=>{
  const [intros,setIntros]=useState<{id:string;supplier_company:string;subscription_type:string}[]>([]);const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{void (async()=>{const {data,error}=await supabase.from('affiliate_introductions').select('id,supplier_company,subscription_type').eq('status','signed');setIntros(data??[]);if(error)setMessage(error.message);})();},[]);
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;const d=new FormData(form);setBusy(true);const {error}=await supabase.rpc('record_confirmed_affiliate_payment',{p_id:d.get('intro'),p_reference:d.get('receipt'),p_net:Number(d.get('amount')),p_paid_at:new Date(String(d.get('paid'))+'T00:00:00Z').toISOString()});setMessage(error?error.message:'Payment recorded. Commission pending review.');if(!error)form.reset();setBusy(false);};
  return <form onSubmit={submit} className="max-w-xl space-y-4 text-gray-200"><h2 className="text-xl font-bold">Record a verified supplier payment</h2><p>Use the net GBP subscription amount actually received, excluding VAT, refunds and non-subscription fees. One record per unique supplier payment reference, flat 20%, 30-day hold. Monthly payout at £50 cleared unpaid earnings is the agreed rule, but record verified refunds and prepare monthly batches in the settlement tab. Actual payout remains disabled pending payment integration and approval.</p><label className="block">Signed introduction<select name="intro" required className={inputClass+' block w-full'}><option value="">Select</option>{intros.map(i=><option key={i.id} value={i.id}>{i.supplier_company} ({i.subscription_type})</option>)}</select></label><label className="block">Invoice / receipt reference<input name="receipt" required minLength={3} maxLength={120} className={inputClass+' block w-full'}/></label><label className="block">Net payment (£)<input name="amount" type="number" required min="0.01" step="0.01" className={inputClass+' block w-full'}/></label><label className="block">Received date<input name="paid" type="date" required max={new Date().toISOString().slice(0,10)} className={inputClass+' block w-full'}/></label><label className="block"><input type="checkbox" required/> I verified the received payment and supplier eligibility.</label><button disabled={busy} className="bg-cyan-600 rounded px-4 py-2">Record payment</button><p role="status">{message}</p></form>;
};
/* ─── Main Page ──────────────────────────────────────────────────────── */
type TabId = 'settlement' | 'beta' | 'payments' | 'applications' | 'introductions' | 'commissions' | 'affiliates';

const TABS: { id: TabId; label: string }[] = [
  { id: 'beta', label: 'Founding beta' },
  { id: 'payments', label: 'Record payments' },
  { id: 'settlement', label: 'Refunds & payout preparation' },
  { id: 'applications', label: 'Applications' },
  { id: 'introductions', label: 'Introductions' },
  { id: 'commissions', label: 'Commissions' },
  { id: 'affiliates', label: 'All Affiliates' },
];

const AffiliateAdminPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('applications');

  return (
    <div className="min-h-screen bg-[#0a1628] px-4 py-10">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-extrabold font-heading text-white">Affiliate Programme Admin</h1>
          <p className="text-gray-400 mt-1 text-sm">Review applications, track introductions, manage commissions, and oversee all affiliate partners.</p>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-8 bg-[#0f1c2e]/60 border border-cyan-400/10 rounded-xl p-1.5 flex-wrap">
          {TABS.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-cyan-400/15 text-white border border-cyan-400/20'
                  : 'text-gray-400 hover:text-white'
              }`}>
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        {activeTab === 'beta' && <BetaAdmin />}
        {activeTab === 'payments' && <ConfirmedPayments />}
        {activeTab === 'settlement' && <AffiliateSettlementAdmin />}
        {activeTab === 'applications' && <ApplicationsTab />}
        {activeTab === 'introductions' && <IntroductionsTab />}
        {activeTab === 'commissions' && <CommissionsTab />}
        {activeTab === 'affiliates' && <AffiliatesTab />}
      </div>
    </div>
  );
};

export default AffiliateAdminPage;
