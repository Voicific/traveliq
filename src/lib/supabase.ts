import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabasePublic.ts';

import { IS_TRAVELIQ_STAGING } from '../config';

const stagedUrl = import.meta.env.VITE_TRAVELIQ_STAGING_SUPABASE_URL?.trim().replace(/\/$/, '');
const stagedKey = import.meta.env.VITE_TRAVELIQ_STAGING_SUPABASE_ANON_KEY?.trim();
const stagingConfigured = Boolean(stagedUrl && stagedKey && stagedUrl !== SUPABASE_URL && stagedKey !== SUPABASE_ANON_KEY && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(stagedUrl));
// A review must not accidentally use production Supabase for sign-in, data reads or writes.
const supabaseUrl = IS_TRAVELIQ_STAGING ? (stagingConfigured ? stagedUrl! : 'https://preview-disabled.invalid') : (import.meta.env.VITE_SUPABASE_URL || SUPABASE_URL);
const supabaseAnonKey = IS_TRAVELIQ_STAGING ? (stagingConfigured ? stagedKey! : 'staging-not-configured') : (import.meta.env.VITE_SUPABASE_ANON_KEY || SUPABASE_ANON_KEY);

export const isSupabaseConfigured = true;

let _client: SupabaseClient | null = null;

export const supabase: SupabaseClient = (() => {
  if (!_client) {
    _client = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }
    );
  }
  return _client;
})();

export type SupplierRole = 'supplier' | 'admin';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  company_name: string | null;
  role: SupplierRole;
  supplier_id: string | null;
  is_approved: boolean | null;
  created_at: string;
}
