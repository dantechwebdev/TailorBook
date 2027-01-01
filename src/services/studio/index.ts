// Tailor Studio service layer — single import point for screens.
export * from './studioTypes';
export * from './fitLanguage';
export * from './studioLogic';
export * from './studioImages';
export {
  planShareImage, needsPermanentCopy, isPermanentUri, isCacheUri,
  extensionOfUri, utiForMimeType, shareFileName, buildShareCaption,
} from './shareLogic';
export type { ShareImagePlan, ShareImageSource, ShareCaptionInput } from './shareLogic';
export { ensureStudioConnection, reconnectStudio } from './studioConfig';
export type { StudioConnection } from './studioConfig';
export {
  generateDesign,
  fetchCredits,
  refineBrief,
  sendStudioFeedback,
} from './studioClient';
export type { RefinedBrief } from './studioClient';
