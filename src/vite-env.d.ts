/// <reference types="vite/client" />

interface Window {
  aistudio?: {
    randomPrompt?: () => void;
    reset?: () => void;
    hasSelectedApiKey?: () => Promise<boolean>;
    openSelectKey?: () => Promise<void>;
  };
}

declare const __TRAVELIQ_GOOGLE_SCRIPT_URL__: string;
declare const __TRAVELIQ_STAGING__: boolean;
