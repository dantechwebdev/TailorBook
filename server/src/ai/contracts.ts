export type RelayStageName = 'vision' | 'reasoning' | 'design' | 'review';

export interface RelayInput {
  task: 'chat' | 'design';
  prompt: string;
  context?: Record<string, unknown>;
  referenceImages?: Array<{ base64: string; mimeType: string; role: 'outfit' | 'fabric' }>;
}

export interface StageRequest {
  stage: RelayStageName;
  model: string;
  prompt: string;
  context: Record<string, unknown>;
  referenceImages: RelayInput['referenceImages'];
}

export interface StageResult {
  text?: string;
  imageData?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
}

export interface AIProviderAdapter {
  readonly id: string;
  run(request: StageRequest): Promise<StageResult>;
}

export interface RelayStageResult {
  stage: RelayStageName;
  provider: string;
  model: string;
  result: StageResult;
}