// In a review build these are replaced by Vite with isolated settings.
export const GOOGLE_SCRIPT_URL = __TRAVELIQ_GOOGLE_SCRIPT_URL__;
export const IS_TRAVELIQ_STAGING = __TRAVELIQ_STAGING__;
export const STAGING_FORMS_AVAILABLE = IS_TRAVELIQ_STAGING && Boolean(GOOGLE_SCRIPT_URL);

// Intentionally hard-disabled. A future reviewed, scoped authenticated provider gateway must replace the broad proxy before enabling live AI.
export const LIVE_AI_ENABLED = false;
