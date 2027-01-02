// In a review build these are replaced by Vite with isolated settings.
export const GOOGLE_SCRIPT_URL = __TRAVELIQ_GOOGLE_SCRIPT_URL__;
export const IS_TRAVELIQ_STAGING = __TRAVELIQ_STAGING__;
export const VERIFIED_STAGING_LEADS_ENABLED = IS_TRAVELIQ_STAGING && import.meta.env.VITE_TRAVELIQ_VERIFIED_LEADS === "true";
export const STAGING_FORMS_AVAILABLE = VERIFIED_STAGING_LEADS_ENABLED;

// Intentionally hard-disabled. A future reviewed, scoped authenticated provider gateway must replace the broad proxy before enabling live AI.
export const LIVE_AI_ENABLED = false;
