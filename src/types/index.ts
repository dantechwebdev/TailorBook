// ─── Customer Types ───────────────────────────────────────────────────────────

export interface Customer {
  id: string;
  name: string;
  phone: string;
  whatsappPhone?: string;
  notes?: string;
  avatar?: string;
  /** Content-hash key for the avatar photo once saved online. */
  remoteKey?: string;
  createdAt: string;
  updatedAt: string;
  /** Tombstone: set when deleted; queries hide the record. */
  deletedAt?: string | null;
}

// ─── Measurement Types ────────────────────────────────────────────────────────

export type MeasurementTemplate =
  | 'mens_senator'
  | 'agbada'
  | 'suit'
  | 'womens_gown'
  | 'shirt'
  | 'trouser'
  | 'kaftan'
  | 'blouse'
  | 'skirt'
  | 'custom';

export interface Measurements {
  id: string;
  customerId: string;
  template: MeasurementTemplate;
  data: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  label?: string;
  deletedAt?: string | null;
}

// ─── Job Types ────────────────────────────────────────────────────────────────

export type OutfitType =
  | 'Agbada'
  | 'Senator'
  | 'Suit'
  | 'Shirt'
  | 'Trouser'
  | 'Gown'
  | 'Kaftan'
  | 'Skirt'
  | 'Blouse'
  | 'Other';

export type JobStatus =
  | 'Pending'
  | 'Cutting'
  | 'Sewing'
  | 'Finishing'
  | 'Ready'
  | 'Delivered';

export type DeliveryType = 'pickup' | 'waybill';

export interface Job {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  outfitType: string;
  style?: string;
  fabric?: string;
  deliveryDate: string;
  deliveryType: DeliveryType;
  deliveryAddress?: string;
  price: number;
  deposit: number;
  balance: number;
  status: JobStatus;
  measurementId?: string;
  photoUris?: string[];
  /** Content-hash keys parallel to photoUris (null where unknown yet). */
  photoRemoteKeys?: (string | null)[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

// ─── Notification Types ───────────────────────────────────────────────────────

export type NotificationType =
  | 'overdue'
  | 'due_today'
  | 'due_soon'
  | 'completed'
  | 'payment'
  | 'system';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  jobId?: string;
  customerId?: string;
  read: boolean;
  createdAt: string;
}

// ─── Settings Types ───────────────────────────────────────────────────────────

export interface TailorSettings {
  tailorName: string;
  shopName: string;
  phone: string;
  location: string;
  currency: string;
  workDays: string;
  defaultApparel: string;
  onboardingComplete: string;
  profilePhotoUri?: string;
  profilePhotoRemoteKey?: string;
  appearance?: string;
  notificationsEnabled?: string;
  reminderFrequency?: string;
  reminderMorningHour?: string;
  reminderEveningHour?: string;
  reminderQuietStart?: string;
  reminderQuietEnd?: string;
  /** JSON map jobId -> frequency override for that job only. */
  jobReminderOverrides?: string;
  /** JSON map jobId -> {date, frequency} boost for that day alone. */
  jobBoosts?: string;
  dailyReminderEnabled?: string; // '1' | '0', default on
  dailyReminderPauseUntil?: string; // yyyy-mm-dd inclusive
  reminderIntervalMinutes?: string;
  reminderDigest?: string;
  // Cloud sync settings (stored as strings for SQLite key-value compatibility)
  syncEnabled?: string;       // '1' | '0'
  syncMode?: string;          // 'wifi_only' | 'wifi_and_data'
  autoSync?: string;          // '1' | '0'
  syncTime?: string;          // HH:MM e.g. '02:00'
  lastBackupAt?: string;      // ISO timestamp
  lastSyncAt?: string;        // ISO timestamp
}

// ─── Today Task ───────────────────────────────────────────────────────────────

export type TaskType =
  | 'pickup_today'
  | 'waybill_today'
  | 'overdue'
  | 'balance_due'
  | 'ready_notify'
  | 'in_progress';

export interface TodayTask {
  id: string;
  type: TaskType;
  label: string;
  subLabel?: string;
  job: Job;
}

// ─── Reminder Types ───────────────────────────────────────────────────────────

export interface JobReminder {
  id: string;
  jobId: string;
  scheduledAt: string;
  label: string;
  minutesBeforeDelivery?: number;
  daysBefore?: number;
  repeatEvery?: number;
  isRecurringOverdue?: boolean;
  notifIdentifier?: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface ReminderPreset {
  key: string;
  label: string;
  minutesBefore: number;
}

// ─── Scratch Note Types ───────────────────────────────────────────────────────

export interface ScratchNote {
  id: string;
  /** Plain-text mirror for search, previews and reminders. */
  text: string;
  title?: string;
  /** Sanitized rich-text HTML body. Absent on notes made before the editor. */
  content?: string;
  noteType?: 'note'|'invoice'|'price_list'|'design_note';
  payload?: string;
  reminderAt?: string;
  notifIdentifier?: string;
  isDone: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

// ─── Navigation Types ─────────────────────────────────────────────────────────

export type DrawerParamList = {
  HomeTab: undefined;
  CustomersStack: undefined;
  JobsStack: undefined;
  NotificationsScreen: undefined;
  AccountScreen: undefined;
  SubscriptionScreen: undefined;
  HelpScreen: undefined;
};

export type HomeStackParamList = {
  Home: undefined;
};

export type CustomerStackParamList = {
  CustomerList: undefined;
  CustomerDetail: { customerId: string };
  CustomerCreate: undefined;
  CustomerEdit: { customerId: string };
};

export type JobStackParamList = {
  JobList: undefined;
  JobDetail: { jobId: string };
  NewOrderFlow: { customerId?: string; step?: number };
  JobEdit: { jobId: string };
  CustomerDetail: { customerId: string };
  MeasurementForm: {
    customerId: string;
    jobId?: string;
    template?: MeasurementTemplate;
    existingMeasurementId?: string;
  };
};

// ─── Authentication Types ─────────────────────────────────────────────────────

export type AuthProvider = 'email' | 'google' | 'apple';

export type AuthStatus =
  | 'idle'
  | 'unauthenticated'
  | 'authenticated'
  | 'loading';

export interface AuthUser {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  provider: AuthProvider;
  createdAt: string;
  plan?: 'free' | 'pro' | 'enterprise';
  planExpiresAt?: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: AuthUser;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  session: AuthSession | null;
  error: string | null;
}

export interface SignInCredentials {
  email: string;
  password: string;
}

export interface SignUpCredentials {
  email: string;
  password: string;
  displayName?: string;
}

export interface AuthResult {
  success: boolean;
  user?: AuthUser;
  error?: string;
}

// ─── Cloud Sync Types ─────────────────────────────────────────────────────────

export type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'success'
  | 'error'
  | 'offline';

export interface CloudSyncState {
  status: SyncStatus;
  lastSyncAt: string | null;
  lastBackupAt: string | null;
  errorMessage: string | null;
  isEnabled: boolean;
  autoSync: boolean;
  syncMode: 'wifi_only' | 'wifi_and_data';
  syncTime: string;
}

export interface SyncResult {
  success: boolean;
  itemsSynced: number;
  conflicts: number;
  timestamp: string;
  error?: string;
}

// ─── Workshop Health Types ────────────────────────────────────────────────────

export type HealthStatus = 'excellent' | 'good' | 'attention' | 'critical';

export interface WorkshopHealth {
  status: HealthStatus;
  score: number;
  headline: string;
  items: HealthItem[];
}

export interface HealthItem {
  type: 'positive' | 'warning' | 'critical' | 'neutral';
  message: string;
}

// ─── AI Types ─────────────────────────────────────────────────────────────────

export type AIProvider = 'gateway' | 'gemini' | 'openai' | 'claude' | 'mock';

export interface AIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
}

export interface AIContext {
  screen: string;
  jobId?: string;
  customerId?: string;
  data?: Record<string, unknown>;
}

export interface AIConversation {
  id: string;
  messages: AIMessage[];
  context: AIContext;
  createdAt: string;
  updatedAt: string;
}

export interface AICompletionRequest {
  messages: AIMessage[];
  context?: AIContext;
  maxTokens?: number;
  temperature?: number;
}

export interface AICompletionResponse {
  content: string;
  provider: AIProvider;
  tokensUsed?: number;
}

// ─── Business Insights Types ──────────────────────────────────────────────────

export interface BusinessInsight {
  period: 'week' | 'month' | 'all';
  totalRevenue: number;
  totalDeposits: number;
  totalOutstanding: number;
  totalJobs: number;
  completedJobs: number;
  overdueJobs: number;
  totalCustomers: number;
  newCustomers: number;
  topOutfitType: string | null;
  completionRate: number;
  averageJobValue: number;
  narratives: BusinessNarrative[];
}

export interface BusinessNarrative {
  type: 'positive' | 'warning' | 'neutral';
  message: string;
}

// ─── Job Image Galleries ──────────────────────────────────────────────────────
// Extends the simple `photoUris` field with categorized galleries as required
// by the AI operating layer. `photoUris` is preserved for backward
// compatibility — it continues to represent "Customer Photos / Reference
// Images" as it always has. The new `imageGallery` support is additive so
// existing jobs created before this feature keep working unmodified.

export type JobImageCategory =
  | 'customer_photo'    // Customer Photos — supplied by the customer
  | 'reference'          // Reference Images — inspiration pulled from elsewhere
  | 'ai_concept'         // AI Generated Concepts — from TailorStudio / Studio tool
  | 'approved_design'    // Approved Designs — concept the tailor/customer picked
  | 'production_photo'   // Production Photos — in-progress garment photos
  | 'final_delivery';    // Final Delivery Photos — completed garment before handoff

export interface JobImage {
  id: string;
  jobId: string;
  category: JobImageCategory;
  uri: string;
  /** Content-hash key for this photo once saved online. */
  remoteKey?: string;
  caption?: string;
  sourceConceptId?: string; // If saved from a Studio concept, links back to it
  /** The job's one locked chosen design (see approvalLogic). */
  isApproved?: boolean;
  approvedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

// ─── AI Context Engine Types ──────────────────────────────────────────────────
// Every screen registers its live, structured context here. The assistant reads
// this instead of asking the user what they mean. Screens supply facts; the AI
// performs reasoning over those facts — it never guesses or requests data the
// app already has on hand.

export type AIScreenName =
  | 'Dashboard'
  | 'CustomerList'
  | 'CustomerDetail'
  | 'JobList'
  | 'JobDetail'
  | 'Measurements'
  | 'BusinessInsights'
  | 'Notifications'
  | 'Schedule'
  | 'TailorStudio';

export interface AIActiveContext {
  screen: AIScreenName;
  customer?: Customer;
  job?: Job;
  measurements?: Measurements[];
  recentActions?: string[];
  selectedItems?: string[];
  extra?: Record<string, unknown>;
  updatedAt: string;
}

// ─── AI Tool System ────────────────────────────────────────────────────────────
// Every capability the assistant can perform is expressed as a Tool. The AI
// chooses which tool(s) to invoke based on the user's request and the active
// context; tools do the actual work (reading/writing app state). The AI layer
// itself never touches SQLite, the repositories, or UI state directly.

export type AIToolCategory =
  | 'customer'
  | 'estimation'
  | 'document'
  | 'insight'
  | 'reminder'
  | 'communication'
  | 'media'
  | 'note';

export interface AIToolParamSchema {
  [paramName: string]: {
    type: 'string' | 'number' | 'boolean' | 'array';
    description: string;
    required: boolean;
    enumValues?: string[];
  };
}

export interface AIToolResult {
  success: boolean;
  summary: string;           // Short human-readable outcome, shown/spoken to the tailor
  data?: Record<string, unknown>;
  error?: string;
}

export interface AIToolDefinition {
  name: string;
  description: string;
  category: AIToolCategory;
  // Which of the active-context fields must be present for this tool to run
  requiredContext: Array<'customer' | 'job' | 'measurements'>;
  // Which screens this tool is relevant/offered on (for screen-adaptive quick actions)
  supportedScreens: AIScreenName[];
  params: AIToolParamSchema;
}

// ─── Image Generation Types ────────────────────────────────────────────────────

export type ImageProviderName =
  | 'gateway-image'
  | 'gemini-image'
  | 'openai-image'
  | 'mock-image'
  | 'cloudflare-flux'
  | 'tailor-studio';

export interface ImageGenerationReference {
  /** Base64-encoded image bytes. */
  base64: string;
  mimeType: string;
  role: 'outfit' | 'fabric';
}

export interface ImageGenerationRequest {
  prompt: string;
  referenceImages?: ImageGenerationReference[];
  count?: number;
  aspectRatio?: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
}

export interface GeneratedImage {
  id: string;
  uri: string;
  /** Content-hash key for this sample once saved online. */
  remoteKey?: string;
  prompt: string;
  provider: ImageProviderName;
  createdAt: string;
}

export interface ImageGenerationResult {
  success: boolean;
  images: GeneratedImage[];
  error?: string;
}

// ─── TailorStudio Concept Types ────────────────────────────────────────────────
// Studio is the creative workspace — separate from the productivity assistant.
// Concepts support versioning: each iteration is a new StudioConcept linked to
// its parent via `parentConceptId`, so the tailor can browse history.

export type StudioStyleMode =
  | 'luxury'
  | 'minimalist'
  | 'traditional'
  | 'modern'
  | 'streetwear';

/**
 * Where a concept stands with the customer. Older concepts (created before
 * this field existed) read back as 'draft'.
 */
export type StudioConceptStatus =
  | 'draft'             // Generated, not yet shown to the customer
  | 'sent'              // Shared with the customer for review
  | 'approved'          // Customer approved this direction
  | 'changes_requested'; // Customer asked for changes

export interface StudioConcept {
  id: string;
  jobId?: string;
  customerId?: string;
  parentConceptId?: string; // Set when this concept is an iteration of another
  prompt: string;
  images: GeneratedImage[];
  outfitType?: string;
  colorNotes?: string;
  embroideryNotes?: string;
  fabricNotes?: string;
  styleMode?: StudioStyleMode;
  createdAt: string;
  // ── Tailor Studio pilot additions (all optional for backward compat) ──
  status?: StudioConceptStatus;
  favourite?: boolean;
  /** Main colour from the design brief, e.g. "deep emerald green". */
  colour?: string;
  /** Occasion from the design brief, e.g. "wedding guest". */
  occasion?: string;
  /** JSON-serialized StudioBrief used to generate this concept. */
  briefJson?: string;
  /** GeneratedImage.id the tailor/customer picked as the chosen sample. */
  selectedImageId?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}


/** One message in a Design Studio chat thread (persisted per job / free). */
export interface StudioChatMessageRecord {
  id: string;
  threadKey: string;
  role: 'tailor' | 'ai';
  kind: 'text' | 'understanding' | 'samples' | 'error' | 'photo';
  text: string;
  conceptId?: string;
  imageUri?: string;
  payloadJson?: string;
  /** Content-hash key for an attached photo once saved online. */
  remoteKey?: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

/** Saved tinkering chat metadata. Job chats are bound to their job and
 *  never appear in the saved tinkering list. */
export interface StudioChatThreadRecord {
  threadKey: string;
  title: string;
  saved: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}
