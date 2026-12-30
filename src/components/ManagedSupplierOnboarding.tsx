import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import PrivateApprovedAnswers from './PrivateApprovedAnswers';

type Draft = { id: string; name: string };
type Account = { id: string; email: string; company_name: string | null; is_approved: boolean | null };
const field = 'block w-full rounded bg-slate-900 border border-cyan-400/20 p-3 text-white';

export default function ManagedSupplierOnboarding({ accounts }: { accounts: Account[] }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftId, setDraftId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [kb, setKb] = useState('');
  const [kbLoaded, setKbLoaded] = useState(false);
  const selected = drafts.find(d => d.id === draftId);
  const account = accounts.find(a => a.id === accountId);

  async function refresh() {
    const { data, error } = await supabase.rpc('admin_managed_supplier_drafts');
    if (error) { setDrafts([]); setDraftId(''); setNote(error.message); return; }
    setDrafts((data ?? []) as Draft[]);
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    setConfirmed(false);
    setKb(''); setKbLoaded(false);
    if (!draftId) return;
    let cancelled = false;
    void supabase.from('supplier_private_config').select('knowledge_base_text').eq('supplier_id', draftId).maybeSingle().then(({ data, error }) => {
      if (cancelled) return;
      if (error) { setNote(error.message); return; }
      setKb(data?.knowledge_base_text ?? ''); setKbLoaded(true);
    });
    return () => { cancelled = true; };
  }, [draftId]);
  useEffect(() => { setConfirmed(false); }, [accountId]);

  async function saveContent(e: React.FormEvent) {
    e.preventDefault();
    if (!draftId || !kbLoaded || busy) return;
    setBusy(true);
    const { error } = await supabase.from('supplier_private_config').upsert({ supplier_id: draftId, knowledge_base_text: kb });
    setNote(error?.message || 'Private test content saved.'); setBusy(false);
  }
  async function handover() {
    if (!selected || !account || !confirmed || !kbLoaded || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_handover_supplier_draft', { p_supplier: selected.id, p_account: account.id });
    if (error) { setNote(error.message); setBusy(false); return; }
    setDraftId(''); setAccountId(''); setConfirmed(false);
    setNote('Draft assigned. Review the supplier account and approve access separately. No email was sent.');
    await refresh(); setBusy(false);
  }
  return <section className="my-6 p-5 rounded-xl border border-cyan-400/20 bg-[#0f1c2e] space-y-4">
    <h3 className="text-xl font-bold text-white">Managed supplier onboarding</h3>
    <p className="text-sm text-gray-300">Create an unpublished, non-demo profile in Suppliers, then prepare its test content here. Only public or fictional information is permitted. The supplier must first register and verify their work email. Do not approve their portal access until you have confirmed their authority and linked the correct draft.</p>
    <button type="button" onClick={() => void refresh()} disabled={busy} className="text-cyan-300 underline">Refresh unassigned drafts</button>
    <label className="block">Unassigned draft<select value={draftId} onChange={e => setDraftId(e.target.value)} disabled={busy} className={field}><option value="">Select a supplier draft</option>{drafts.map(d => <option key={d.id} value={d.id}>{d.name} ({d.id.slice(0, 8)})</option>)}</select></label>
    {!drafts.length && <p className="text-sm text-gray-400">No unassigned non-demo drafts available.</p>}
    {selected && <>
      <form onSubmit={saveContent} className="space-y-2">
        <label className="block">Private test content<textarea className={field} rows={5} value={kb} disabled={!kbLoaded || busy} onChange={e => setKb(e.target.value)} /></label>
        <button disabled={busy || !kbLoaded} className="rounded bg-cyan-600 p-2 disabled:opacity-50">Save private test content</button>
      </form>
      <PrivateApprovedAnswers key={selected.id} supplierId={selected.id} />
      <label className="block">Supplier account<select className={field} value={accountId} onChange={e => setAccountId(e.target.value)} disabled={busy}><option value="">Select verified supplier account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.email} ({a.company_name || 'No company'})</option>)}</select></label>
      {account && <label className="flex gap-2 items-start"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} /><span>I have verified that {account.email} is authorised to manage {selected.name}. I understand this transfers access to its draft and private test content.</span></label>}
      <button type="button" onClick={() => void handover()} disabled={!account || !confirmed || !kbLoaded || busy} className="rounded bg-cyan-600 p-2 disabled:opacity-50">Assign draft to supplier account</button>
    </>}
    <p role="status" className="text-sm text-gray-200">{note}</p>
  </section>;
}
