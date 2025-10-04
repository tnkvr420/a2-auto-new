
export type Angle = "front_3q" | "rear_3q" | "side" | "interior_cabin" | "wheel_closeup";
export type Background = "dealer_showroom" | "urban_street" | "coastal_highway" | "mountain_pass" | "night_city" | "white_cyclorama";
export type Style = "photoreal" | "glossy_ad" | "cinematic" | "social_square" | "story_vertical";
export type Size = "1:1" | "4:5" | "16:9" | "9:16";

export interface FormData {
  stockId: string;
  numberOfOutputs: number;
  angles: Angle[];
  backgrounds: Background[];
  styles: Style[];
  sizes: Size[];
  watermark: boolean;
  tenantId: string; // Kept for plan summary, not user-editable
}

export interface Plan {
  tenant_id: string;
  stock_id: string;
  number_of_outputs: number;
  angles: Angle[];
  backgrounds: Background[];
  styles: Style[];
  sizes: Size[];
  watermark: boolean;
  credits_estimate: number;
}

export interface Result {
  id?: string;
  angle: Angle;
  background: Background;
  style: Style;
  size: Size;
  cdn_url: string;
  seed: number;
  model_version: string;
  latency_ms: number;
  audit: {
    prompt: string;
    negative_prompt: string;
    guidance_scale: number;
  };
  isRegenerating?: boolean;
}

export type AppState = 'idle' | 'generating' | 'done' | 'error';

export interface MusicTrack {
  name: string;
  url: string | null;
}
