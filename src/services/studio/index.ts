// Tailor Studio service layer — single import point for screens.
//   import { generateDesign, buildBriefFromJob, saveGeneratedImage }
//     from '../../services/studio';

export * from './studioTypes';
export * from './workerUrl';
export * from './fitLanguage';
export * from './studioLogic';
export * from './studioImages';
export {
  STUDIO_WORKER_URL_KEY,
  STUDIO_TOKEN_KEY,
  getStudioConfig,
  getWorkerUrl,
  getPilotToken,
  setStudioConfig,
  setWorkerUrl,
  setPilotToken,
  clearStudioConfig,
  isStudioConfigured,
} from './studioConfig';
export type { StudioConfig } from './studioConfig';
export { generateDesign, fetchCredits, checkHealth } from './studioClient';
