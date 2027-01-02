import { GOOGLE_SCRIPT_URL, VERIFIED_STAGING_LEADS_ENABLED } from '../config.ts';
import React, { createContext, useState, useContext, ReactNode, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase.ts';
import {
  postToSheet,
  type PendingLead,
  getLeadsForAdmin,
  addPendingLead,
  flushPendingLeads,
  getPendingCount,
} from '../services/sheetsService.ts';

export interface Lead {
  type: 'Newsletter' | 'Demo Request' | 'Agent Chat' | 'Contact Inquiry' | 'AI Lead Capture' | 'Affiliate Inquiry';
  firstName?: string;
  lastName?: string;
  name?: string;
  email: string;
  agency?: string;
  supplierType?: string;
  plan?: string;
  message?: string;
  wantsDemo?: boolean;
  timestamp: string;
  notificationState?: string;
}

interface LeadContextType {
  /** Populated only for a signed-in admin, after refreshLeads(). */
  leads: Lead[];
  addLead: (lead: Omit<Lead, 'timestamp'>) => Promise<boolean>;
  pendingCount: number;
  isSyncing: boolean;
  flushPending: () => Promise<void>;
  refreshLeads: () => Promise<void>;
}

const LeadContext = createContext<LeadContextType | undefined>(undefined);

// Earlier versions fetched EVERY lead for every visitor and cached the list in
// localStorage under this key. Leads are personal data and must never reach a
// visitor's browser, so the fetch is gone and any cached copy is deleted the
// next time the site loads. Do not start writing to this key again.
const LEGACY_LEADS_STORAGE_KEY = 'collectedLeads';

export const LeadProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pendingCount, setPendingCount] = useState<number>(getPendingCount);
  const [isSyncing, setIsSyncing] = useState(false);
  // In-memory retry IDs only. No enquiry PII persisted in the browser.
  const attemptIds = useRef(new Map<string,string>());
  useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){attemptIds.current.clear();setLeads([]);}});return ()=>subscription.unsubscribe();},[]);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_LEADS_STORAGE_KEY);
    } catch {
      // Storage blocked (private mode): nothing was cached, nothing to clear.
    }
    // Retry any of this visitor's own submissions that failed to send earlier.
    flushPendingLeads().then(flushed => {
      if (flushed > 0) setPendingCount(getPendingCount());
    });
  }, []);

  // Admin only. The server checks the caller is a signed-in admin; for anyone
  // else it returns nothing and the list simply stays empty.
  const loadLeads = useCallback(async () => {
    if (VERIFIED_STAGING_LEADS_ENABLED) {
      const {data,error}=await supabase.from('verified_leads').select('received_at,lead_type,email,name,company,plan,message,supplier_type,lead_notification_outbox(state)').order('received_at',{ascending:false}).limit(200);
      if(error||!data){setLeads([]);return;}
      setLeads(data.map((r:any)=>({timestamp:r.received_at,type:r.lead_type,email:r.email,name:r.name,agency:r.company,plan:r.plan,message:r.message,supplierType:r.supplier_type,notificationState:Array.isArray(r.lead_notification_outbox)?r.lead_notification_outbox[0]?.state:r.lead_notification_outbox?.state})));
      return;
    }
    const remote = await getLeadsForAdmin();
    if (!remote) return;
    const sorted = [...(remote as Lead[])].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    setLeads(sorted);
  }, []);

  const addLead = useCallback(async (data: Omit<Lead, 'timestamp'>) => {
    if(VERIFIED_STAGING_LEADS_ENABLED){
      const {data:{user}}=await supabase.auth.getUser();
      if(!user?.email_confirmed_at || user.email?.toLowerCase()!==data.email.trim().toLowerCase() || !['Demo Request','Contact Inquiry','AI Lead Capture','Newsletter'].includes(data.type))return false;
      const payload={p_type:data.type,p_email:data.email.trim(),p_name:(data.name||[data.firstName,data.lastName].filter(Boolean).join(' ')).trim(),p_company:(data.agency||'').trim(),p_plan:data.plan??null,p_message:data.message??null,p_supplier_type:data.supplierType??null,p_consent:true};
      const key=JSON.stringify([user.id,payload]);
      const id=attemptIds.current.get(key)??crypto.randomUUID();
      if(attemptIds.current.size>=25&&!attemptIds.current.has(key))return false;
      attemptIds.current.set(key,id);
      for(let n=0;n<2;n++){
        try{const {data:received,error}=await supabase.rpc('submit_verified_lead',{p_id:id,...payload});if(!error&&received===id){return true;}if(error&&error.code==='P0001')return false;}catch{/* Same ID on ambiguous retry. */}
      }
      return false;
    }
    if (!GOOGLE_SCRIPT_URL) return false;
    const lead: PendingLead = { ...data, timestamp: new Date().toISOString(), submissionId: crypto.randomUUID() };

    const ok = await postToSheet('addLead', { lead });
    if (!ok) {
      // Kept in this visitor's own browser (it is their own submission) and
      // retried on their next visit.
      addPendingLead(lead);
      setPendingCount(getPendingCount());
    }
    return ok;
  }, []);

  const flushPending = useCallback(async () => {
    setIsSyncing(true);
    try {
      await flushPendingLeads();
      setPendingCount(getPendingCount());
      await loadLeads();
    } finally {
      setIsSyncing(false);
    }
  }, [loadLeads]);

  const refreshLeads = useCallback(async () => {
    setIsSyncing(true);
    try {
      await loadLeads();
    } finally {
      setIsSyncing(false);
    }
  }, [loadLeads]);

  return (
    <LeadContext.Provider value={{ leads, addLead, pendingCount, isSyncing, flushPending, refreshLeads }}>
      {children}
    </LeadContext.Provider>
  );
};

export const useLeads = () => {
  const context = useContext(LeadContext);
  if (!context) throw new Error('useLeads must be used within a LeadProvider');
  return context;
};
