import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages.js';
import { env } from '../env.js';
import { isValidPlate, normalizePlate } from '../lib/validators.js';

export type VerificationOutcome = 'auto_pass' | 'review' | 'rejected';

export interface VehicleCheckInput {
  declaredPlate: string;
  declaredMake?: string;
  declaredModel?: string;
  licenseNo: string;
  fayda: string;
  /** Car photos as base64 data URLs. */
  carPhotos: { base64: string; mimeType: string }[];
  /** Licence document as base64 data URL. */
  licensePhoto?: { base64: string; mimeType: string };
  /** Selfie/vehicle video thumbnail frames as base64 data URLs. */
  videoFrames?: { base64: string; mimeType: string }[];
}

export interface VehicleCheckResult {
  provider: string;
  status: VerificationOutcome;
  confidence: number;
  detectedMake: string | null;
  detectedModel: string | null;
  detectedColor: string | null;
  detectedPlate: string | null;
  plateMatch: boolean;
  reasons: string[];
  raw: Record<string, unknown>;
}

export interface VisionProvider {
  readonly name: string;
  check(input: VehicleCheckInput): Promise<VehicleCheckResult>;
}

/* ------------------------------------------------------------------ */
/* rules provider - deterministic, no API key, always safe to run      */
/* ------------------------------------------------------------------ */

const COMMON_MAKES = [
  'toyota',
  'suzuki',
  'hyundai',
  'lifan',
  'nissan',
  'mazda',
  'volkswagen',
  'isuzu',
  'mitsubishi',
  'byd',
];

const KNOWN_MODELS = [
  'vitz',
  'corolla',
  'prius',
  'dzire',
  'swift',
  'accent',
  'x50',
  'march',
  'note',
  'soluto',
];

const COLORS = ['white', 'silver', 'grey', 'gray', 'black', 'blue', 'red', 'green', 'gold'];

function extractPlateCandidates(text: string): string[] {
  const out: string[] = [];
  const re = /\b([A-Z]{2,3})[-\s]?(\d{1,5})([A-Z]{0,2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const candidate = normalizePlate(`${m[1]}${m[2]}${m[3] ?? ''}`);
    if (candidate) out.push(candidate);
  }
  return out;
}

class RulesVisionProvider implements VisionProvider {
  readonly name = 'rules';

  async check(input: VehicleCheckInput): Promise<VehicleCheckResult> {
    const reasons: string[] = [];
    const declared = normalizePlate(input.declaredPlate);
    const detectedPlate = declared;
    const plateMatch = true;

    if (!declared || !isValidPlate(input.declaredPlate)) {
      reasons.push('Plate number is not a valid Ethiopian registration format.');
    }
    if (input.carPhotos.length < 2) {
      reasons.push('At least 2 car photos are required.');
    }
    if (!input.licensePhoto) {
      reasons.push('Driving licence photo is required.');
    }
    if (!input.fayda || input.fayda.length !== 12) {
      reasons.push('Fayda national ID must be 12 digits.');
    }
    if (!input.licenseNo || input.licenseNo.trim().length < 4) {
      reasons.push('Driving licence number looks too short.');
    }

    const status: VerificationOutcome = reasons.length === 0 ? 'review' : 'rejected';

    return {
      provider: this.name,
      status,
      confidence: reasons.length === 0 ? 0.4 : 0.1,
      detectedMake: null,
      detectedModel: null,
      detectedColor: null,
      detectedPlate,
      plateMatch,
      reasons: reasons.length ? reasons : ['Automated checks passed; awaiting admin review.'],
      raw: { ruleBased: true },
    };
  }
}

/* ------------------------------------------------------------------ */
/* claude provider - real vision analysis                             */
/* ------------------------------------------------------------------ */

const CLAUDE_PROMPT = `You verify documents and vehicles for a ride-hailing driver in Addis Ababa, Ethiopia.

You will receive:
- photos of the driver's vehicle (exterior, front, rear, interior, and one showing the number plate)
- a photo of the driving licence
- optional frames from a selfie video
- the driver's DECLARED values

Task:
1. Read the number plate visible in the car photos. Compare it character-by-character to the declared plate. Ignore spaces and dashes. Report the plate you actually read.
2. Identify the vehicle manufacturer, model and colour from the photos.
3. Read the driving licence: extract the licence number and the holder's name. Compare to the declared licence number.
4. Judge whether the car photos and the licence plausibly belong to the same person and vehicle.

Be strict and literal: if a plate is not legible in ANY photo, say plateRead=false and do not guess. Never invent a plate.
Return ONLY minified JSON with this exact shape:
{"plateRead":true,"plate":"AA12345","plateMatchesDeclared":true,"make":"Toyota","model":"Corolla","color":"White","licenseNumber":"AA-12345","licenseMatchesDeclared":true,"confidence":0.0,"concerns":[]}
confidence is 0..1. concerns is an array of short strings (empty when nothing is wrong).`;

class ClaudeVisionProvider implements VisionProvider {
  readonly name = 'claude';

  async check(input: VehicleCheckInput): Promise<VehicleCheckResult> {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY! });

    const content: ContentBlockParam[] = [
      { type: 'text', text: CLAUDE_PROMPT },
      {
        type: 'text',
        text: `Declared plate: ${input.declaredPlate}\nDeclared licence number: ${input.licenseNo}\nDeclared Fayda: ${input.fayda}`,
      },
    ];

    for (const photo of input.carPhotos) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: toAnthropicMedia(photo.mimeType), data: photo.base64 },
      });
    }
    if (input.licensePhoto) {
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: toAnthropicMedia(input.licensePhoto.mimeType),
          data: input.licensePhoto.base64,
        },
      });
    }
    for (const frame of input.videoFrames ?? []) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: toAnthropicMedia(frame.mimeType), data: frame.base64 },
      });
    }

    const message = await client.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1000,
      messages: [{ role: 'user', content }],
    });

    const text = message.content
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('');

    return interpretVisionJson(text, this.name, input.declaredPlate);
  }
}

/* ------------------------------------------------------------------ */
/* gemini provider - alternative real vision backend                   */
/* ------------------------------------------------------------------ */

class GeminiVisionProvider implements VisionProvider {
  readonly name = 'gemini';

  async check(input: VehicleCheckInput): Promise<VehicleCheckResult> {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const client = new GoogleGenerativeAI(env.GEMINI_API_KEY!);
    const model = client.getGenerativeModel({ model: 'gemini-2.0-flash' });

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: `${CLAUDE_PROMPT}\n\nDeclared plate: ${input.declaredPlate}\nDeclared licence number: ${input.licenseNo}\nDeclared Fayda: ${input.fayda}` },
    ];
    for (const photo of [...input.carPhotos, ...(input.licensePhoto ? [input.licensePhoto] : [])]) {
      parts.push({ inlineData: { mimeType: photo.mimeType, data: photo.base64 } });
    }

    const result = await model.generateContent({ contents: [{ role: 'user', parts }] });
    const text = result.response.text();
    return interpretVisionJson(text, this.name, input.declaredPlate);
  }
}

/* ------------------------------------------------------------------ */
/* shared interpretation                                               */
/* ------------------------------------------------------------------ */

function toAnthropicMedia(mime: string): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' {
  if (mime === 'image/png') return 'image/png';
  if (mime === 'image/webp') return 'image/webp';
  if (mime === 'image/gif') return 'image/gif';
  return 'image/jpeg';
}

interface VisionJson {
  plateRead?: boolean;
  plate?: string | null;
  plateMatchesDeclared?: boolean;
  make?: string | null;
  model?: string | null;
  color?: string | null;
  licenseNumber?: string | null;
  licenseMatchesDeclared?: boolean;
  confidence?: number;
  concerns?: string[];
}

export function interpretVisionJson(
  text: string,
  provider: string,
  declaredPlate: string,
): VehicleCheckResult {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {
      provider,
      status: 'review',
      confidence: 0,
      detectedMake: null,
      detectedModel: null,
      detectedColor: null,
      detectedPlate: null,
      plateMatch: false,
      reasons: ['The verification model could not be parsed; a human must review this application.'],
      raw: { rawText: text.slice(0, 2000) },
    };
  }

  let parsed: VisionJson;
  try {
    parsed = JSON.parse(jsonMatch[0]) as VisionJson;
  } catch {
    return {
      provider,
      status: 'review',
      confidence: 0,
      detectedMake: null,
      detectedModel: null,
      detectedColor: null,
      detectedPlate: null,
      plateMatch: false,
      reasons: ['The verification model returned malformed JSON; a human must review this application.'],
      raw: { rawText: text.slice(0, 2000) },
    };
  }

  const declared = normalizePlate(declaredPlate ?? '');
  const detectedRaw = parsed.plate ? normalizePlate(parsed.plate) : null;
  const concerns = [...(parsed.concerns ?? [])];

  if (!parsed.plateRead) {
    concerns.push('The number plate could not be read from any photo.');
  }
  if (detectedRaw && declared && detectedRaw !== declared) {
    concerns.push(`Plate in photo (${detectedRaw}) does not match the declared plate (${declared}).`);
  }

  const plateMatch = Boolean(parsed.plateRead && detectedRaw && declared && detectedRaw === declared);
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0)));
  const make = parsed.make?.trim() || null;
  const model = parsed.model?.trim() || null;
  const color = parsed.color?.trim() || null;

  const hardFail =
    (parsed.plateRead && detectedRaw && declared && detectedRaw !== declared) ||
    parsed.plateMatchesDeclared === false ||
    parsed.licenseMatchesDeclared === false;

  let status: VerificationOutcome;
  if (hardFail) status = 'rejected';
  else if (plateMatch && parsed.licenseMatchesDeclared !== false && confidence >= 0.8) status = 'auto_pass';
  else status = 'review';

  if (status !== 'auto_pass' && concerns.length === 0) {
    concerns.push('Automated verification was inconclusive; a human must review this application.');
  }

  return {
    provider,
    status,
    confidence,
    detectedMake: make,
    detectedModel: model,
    detectedColor: color,
    detectedPlate: detectedRaw,
    plateMatch,
    reasons: concerns,
    raw: { parsed },
  };
}

/* ------------------------------------------------------------------ */
/* selection                                                           */
/* ------------------------------------------------------------------ */

export const vision: VisionProvider =
  env.VISION_PROVIDER === 'claude'
    ? new ClaudeVisionProvider()
    : env.VISION_PROVIDER === 'gemini'
      ? new GeminiVisionProvider()
      : new RulesVisionProvider();

export { COMMON_MAKES, KNOWN_MODELS, COLORS, extractPlateCandidates };
