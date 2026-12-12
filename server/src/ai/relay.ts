import { env } from '../config/env.js';
import type { RelayInput, RelayStageName, RelayStageResult } from './contracts.js';
import { providerRegistry } from './provider-registry.js';

const stages: Array<{ name: RelayStageName; provider?: string; model?: string }> = [
  { name: 'vision', provider: env.AI_STAGE_VISION_PROVIDER, model: env.AI_STAGE_VISION_MODEL },
  { name: 'reasoning', provider: env.AI_STAGE_REASONING_PROVIDER, model: env.AI_STAGE_REASONING_MODEL },
  { name: 'design', provider: env.AI_STAGE_DESIGN_PROVIDER, model: env.AI_STAGE_DESIGN_MODEL },
  { name: 'review', provider: env.AI_STAGE_REVIEW_PROVIDER, model: env.AI_STAGE_REVIEW_MODEL }
];

export async function runRelay(input: RelayInput) {
  const missing = stages.filter((stage) => !stage.provider || !stage.model || !providerRegistry.get(stage.provider));
  if (missing.length) {
    throw Object.assign(new Error(`AI relay is not configured. Missing adapters or stage settings: ${missing.map((stage) => stage.name).join(', ')}`), {
      code: 'AI_RELAY_NOT_CONFIGURED',
      status: 503
    });
  }

  const results: RelayStageResult[] = [];
  let previousOutput = input.prompt;

  for (const stage of stages) {
    const adapter = providerRegistry.get(stage.provider!)!;
    const result = await adapter.run({
      stage: stage.name,
      model: stage.model!,
      prompt: previousOutput,
      context: { ...(input.context ?? {}), task: input.task, priorStages: results.map((item) => ({ stage: item.stage, result: item.result })) },
      referenceImages: stage.name === 'vision' || stage.name === 'design' ? input.referenceImages : undefined
    });
    results.push({ stage: stage.name, provider: adapter.id, model: stage.model!, result });
    previousOutput = result.text ?? previousOutput;
  }

  const finalResult = { ...(results[results.length - 1]?.result ?? {}) };
  const designResult = results.find((item) => item.stage === 'design')?.result;
  // A reviewer may return text only. Preserve the generated image as the
  // final artifact while still allowing the review stage to add its verdict.
  if (!finalResult.imageData && designResult?.imageData) {
    finalResult.imageData = designResult.imageData;
    finalResult.mimeType = designResult.mimeType;
  }
  return { output: finalResult, stages: results };
}