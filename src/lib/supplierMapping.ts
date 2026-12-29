import { SEED_SUPPLIERS } from '../constants.ts';
import { Supplier, SupplierType } from '../types.ts';

/**
 * Row ⇄ Supplier mapping for the `suppliers` table.
 *
 * Kept out of SupplierContext.tsx so non-context callers (the /preview/:token
 * route, which reads a row through the get_supplier_by_preview_token RPC rather
 * than the context) can share exactly the same mapping.
 */

export const SUPPLIER_DIRECTORY_FIELDS = 'id,name,type,logo_url,banner_url,video_url,short_description,long_description,avatar_image_url,website_url,is_published,is_demo,created_at,updated_at';
export const mapRowToSupplier = (row: Record<string, unknown>): Supplier => ({
  id: row.id as string,
  name: (row.name as string) || '',
  type: (row.type as SupplierType) || SupplierType.OtherTravelSupplier,
  logoUrl: (row.logo_url as string) || '',
  bannerUrl: (row.banner_url as string) || '',
  shortDescription: (row.short_description as string) || '',
  longDescription: (row.long_description as string) || '',
  avatarImageUrl: (row.avatar_image_url as string) || '',
  websiteUrl: (row.website_url as string) || '',
  knowledgeBaseUrl: '',
  knowledgeBaseText: row.is_demo === true ? (SEED_SUPPLIERS.find(s=>s.name===row.name)?.knowledgeBaseText || '') : '',
  geminiVoiceName: 'Zephyr',
  videoUrl: (row.video_url as string) || undefined,
  elevenLabsAgentId: undefined,
  useElevenLabs: false,
  isDemo: row.is_demo === true,
  isPublished: row.is_published === true,
  previewToken: undefined,
});

export const mapSupplierToRow = (s: Omit<Supplier, 'id'>) => ({
  name: s.name,
  type: s.type,
  logo_url: s.logoUrl || null,
  banner_url: s.bannerUrl || null,
  short_description: s.shortDescription || null,
  long_description: s.longDescription || null,
  avatar_image_url: s.avatarImageUrl || null,
  website_url: s.websiteUrl || null,
  video_url: s.videoUrl || null,
  is_demo: s.isDemo === true,
  // Carry the real value through. This used to be hardcoded `true`, which meant
  // ANY admin edit silently republished an unlisted supplier. Defaults to false
  // (matching the DB default) so a profile is never published by omission.
  is_published: s.isPublished === true,
  // preview_token is deliberately absent: it is managed in SQL, and omitting it
  // from the payload leaves an existing token untouched on update.
});
