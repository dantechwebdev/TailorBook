import { create } from 'zustand';
import { Customer, Job, Measurements, AppNotification, JobStatus, TailorSettings, JobReminder, ScratchNote } from '../types';
import * as db from '../utils/database';
import { generateId } from '../utils/helpers';
import { isJobStatus } from '../utils/jobStatus';
import { mergeSettings } from '../utils/themeLogic';
import { seedDemoDataIfEmpty } from '../utils/seedData';
import {
  scheduleJobReminder,
  cancelJobReminder,
  cancelAllJobNotifications,
  cancelAllTailorBookNotifications,
  rescheduleJobReminder,
  startOrExtendRecurringOverdue,
  stopRecurringOverdue,
  reconcileReminders,
  scheduleScratchReminderDetailed,
  cancelScratchReminder,
  ScheduleReminderResult,
} from '../utils/notifications';
import {
  planDefaultReminders,
  parseDeliveryDate,
  scratchIdentifier,
} from '../utils/notifications/reminderLogic';

// ─── Store Interface ──────────────────────────────────────────────────────────

interface TailorBookState {
  customers: Customer[];
  jobs: Job[];
  measurements: Measurements[];
  notifications: AppNotification[];
  jobReminders: JobReminder[];

  dueToday: Job[];
  overdueJobs: Job[];
  pendingJobs: Job[];
  recentJobs: Job[];
  readyJobs: Job[];
  pendingWaybills: Job[];
  outstandingBalances: Job[];
  unreadNotificationCount: number;

  settings: TailorSettings;
  isLoading: boolean;
  isInitialized: boolean;

  initialize: () => Promise<void>;
  reconcileNotifications: () => Promise<void>;
  refreshJobs: () => Promise<void>;
  refreshCustomers: () => Promise<void>;
  refreshNotifications: () => Promise<void>;

  loadSettings: () => Promise<void>;
  saveSettings: (settings: Partial<TailorSettings>) => Promise<void>;
  updateSettings: (patch: Partial<TailorSettings>) => Promise<void>;

  addCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Customer>;
  updateCustomer: (customer: Customer) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
  getCustomer: (id: string) => Customer | undefined;

  addJob: (job: Omit<Job, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Job>;
  updateJob: (job: Job) => Promise<void>;
  updateJobStatus: (jobId: string, status: JobStatus) => Promise<void>;
  deleteJob: (id: string) => Promise<void>;
  getJob: (id: string) => Job | undefined;
  getJobsByCustomer: (customerId: string) => Job[];

  addMeasurement: (m: Omit<Measurements, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Measurements>;
  updateMeasurement: (m: Measurements) => Promise<void>;
  getMeasurementsByCustomer: (customerId: string) => Measurements[];

  markNotificationRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  addNotification: (n: Omit<AppNotification, 'id' | 'createdAt' | 'read'>) => Promise<void>;

  // ── Per-job custom reminders ──────────────────────────────────────────────
  addJobReminder: (jobId: string, scheduledAt: Date, label: string, minutesBeforeDelivery?: number) => Promise<ScheduleReminderResult | null>;
  removeJobReminder: (reminderId: string) => Promise<void>;
  getJobReminders: (jobId: string) => JobReminder[];
  hasRecurringOverdueReminder: (jobId: string) => boolean;
  setRecurringOverdueReminder: (jobId: string, enabled: boolean) => Promise<void>;

  // ── Scratch notes ─────────────────────────────────────────────────────────
  scratchNotes: ScratchNote[];
  addScratchNote: (text: string, reminderAt?: Date) => Promise<{ reminderScheduled: boolean }>;
  /** Create or update a rich note from the editor; returns the saved note. */
  saveScratchNote: (fields: { id?: string; title: string; text: string; content: string; noteType?: ScratchNote['noteType']; payload?: string }) => Promise<ScratchNote>;
  updateScratchNote: (note: ScratchNote, newReminderAt?: Date | null) => Promise<void>;
  toggleScratchNote: (id: string) => Promise<void>;
  deleteScratchNote: (id: string) => Promise<void>;
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS: TailorSettings = {
  tailorName: '',
  shopName: '',
  phone: '',
  location: '',
  currency: '₦',
  workDays: '["Mon","Tue","Wed","Thu","Fri","Sat"]',
  defaultApparel: '',
  onboardingComplete: '0',
  profilePhotoUri: '',
};

// ─── Store Implementation ─────────────────────────────────────────────────────

export const useStore = create<TailorBookState>((set, get) => ({
  customers: [],
  jobs: [],
  measurements: [],
  notifications: [],
  jobReminders: [],
  scratchNotes: [],
  dueToday: [],
  overdueJobs: [],
  pendingJobs: [],
  recentJobs: [],
  readyJobs: [],
  pendingWaybills: [],
  outstandingBalances: [],
  unreadNotificationCount: 0,
  settings: DEFAULT_SETTINGS,
  isLoading: false,
  isInitialized: false,

  initialize: async () => {
    set({ isLoading: true });
    try {
      await db.getDatabase();
      // Settings first, alone: appearance must be hydrated before any
      // themed surface paints, or the selected theme flashes wrong.
      const earlySettings = await db.getSettings();
      set({ settings: earlySettings });
      await seedDemoDataIfEmpty();

      const [customers, jobs, notifications, settings, jobReminders, scratchNotes] = await Promise.all([
        db.getAllCustomers(),
        db.getAllJobs(),
        db.getAllNotifications(),
        db.getSettings(),
        db.getAllJobReminders(),
        db.getAllScratchNotes(),
      ]);

      const measurementArrays = await Promise.all(
        customers.map((c) => db.getMeasurementsByCustomer(c.id))
      );
      const measurements = measurementArrays.flat();

      const [
        dueToday, overdueJobs, pendingJobs, recentJobs, readyJobs,
        pendingWaybills, outstandingBalances, unreadNotificationCount,
      ] = await Promise.all([
        db.getJobsDueToday(),
        db.getOverdueJobs(),
        db.getPendingJobs(),
        db.getRecentJobs(10),
        db.getReadyJobs(),
        db.getPendingWaybills(),
        db.getOutstandingBalances(),
        db.getUnreadNotificationCount(),
      ]);

      set({
        customers, jobs, measurements, notifications, jobReminders, scratchNotes,
        dueToday, overdueJobs, pendingJobs, recentJobs, readyJobs,
        pendingWaybills, outstandingBalances,
        unreadNotificationCount, settings,
        isLoading: false, isInitialized: true,
      });

      // Repair the OS schedule against the record book (missing/orphan/
      // stale reminders, permission granted since last launch, reboot).
      get().reconcileNotifications().catch((e) =>
        console.warn('Failed to reconcile notification reminders:', e)
      );
    } catch (error) {
      console.error('Failed to initialize store:', error);
      set({ isLoading: false, isInitialized: true });
    }
  },

  refreshJobs: async () => {
    const [
      jobs, dueToday, overdueJobs, pendingJobs, recentJobs, readyJobs,
      pendingWaybills, outstandingBalances,
    ] = await Promise.all([
      db.getAllJobs(),
      db.getJobsDueToday(),
      db.getOverdueJobs(),
      db.getPendingJobs(),
      db.getRecentJobs(10),
      db.getReadyJobs(),
      db.getPendingWaybills(),
      db.getOutstandingBalances(),
    ]);
    set({ jobs, dueToday, overdueJobs, pendingJobs, recentJobs, readyJobs, pendingWaybills, outstandingBalances });
  },

  refreshCustomers: async () => {
    const customers = await db.getAllCustomers();
    set({ customers });
  },

  refreshNotifications: async () => {
    const [notifications, unreadNotificationCount] = await Promise.all([
      db.getAllNotifications(),
      db.getUnreadNotificationCount(),
    ]);
    set({ notifications, unreadNotificationCount });
  },

  reconcileNotifications: async () => {
    const { jobs, jobReminders, scratchNotes, settings } = get();
    if (settings.notificationsEnabled === '0') {
      await cancelAllTailorBookNotifications();
      return;
    }
    // Backfill default reminders (7d/3d/1d/delivery-day) for active jobs
    // created before they existed or while permission was denied. Rows are
    // the desired state; reconcile below makes the OS match them.
    const created: JobReminder[] = [];
    for (const job of jobs) {
      if (job.status === 'Delivered') continue;
      const existingMinutes = new Set(
        jobReminders.filter((r) => r.jobId === job.id).map((r) => r.minutesBeforeDelivery)
      );
      for (const planned of planDefaultReminders(parseDeliveryDate(job.deliveryDate), new Date())) {
        if (existingMinutes.has(planned.minutesBefore)) continue;
        const reminder: JobReminder = {
          id: generateId(), jobId: job.id,
          scheduledAt: planned.fireAt.toISOString(),
          label: defaultReminderLabel(planned.minutesBefore),
          minutesBeforeDelivery: planned.minutesBefore,
          createdAt: new Date().toISOString(),
        };
        await db.addJobReminderRecord(reminder);
        created.push(reminder);
      }
      if (!jobReminders.some((r) => r.jobId === job.id && r.isRecurringOverdue)) {
        const overdue: JobReminder = {
          id: generateId(), jobId: job.id, scheduledAt: job.deliveryDate,
          label: 'Daily reminder while overdue', isRecurringOverdue: true,
          notifIdentifier: `job:${job.id}:overdue:`, createdAt: new Date().toISOString(),
        };
        await db.addJobReminderRecord(overdue);
        created.push(overdue);
      }
    }
    const allReminders = created.length > 0 ? [...jobReminders, ...created] : jobReminders;
    if (created.length > 0) set({ jobReminders: allReminders });
    await reconcileReminders(jobs, allReminders, scratchNotes);
  },

  loadSettings: async () => {
    const settings = await db.getSettings();
    set({ settings });
  },

  // Partial-merge semantics: a caller updating one key (currency, profile,
  // notifications) can never drop appearance or any other stored key, and
  // a stale spread from render time can't resurrect an old theme because
  // callers now pass only the keys they changed.
  saveSettings: async (patch) => {
    const wasEnabled = get().settings.notificationsEnabled !== '0';
    const settings = mergeSettings(get().settings as unknown as Record<string, unknown>, patch as Record<string, unknown>) as unknown as TailorSettings;
    set({ settings });
    // Persist only the changed keys: profile keys queue for the account,
    // device keys (theme, reminder switches) stay on this phone.
    await db.saveSettings(patch);
    const isEnabled = settings.notificationsEnabled !== '0';
    if (wasEnabled && !isEnabled) {
      await cancelAllTailorBookNotifications();
    } else if (!wasEnabled && isEnabled) {
      await get().reconcileNotifications();
    }
  },

  updateSettings: async (patch) => { await get().saveSettings(patch); },

  addCustomer: async (customerData) => {
    const now = new Date().toISOString();
    const customer: Customer = { ...customerData, id: generateId(), createdAt: now, updatedAt: now };
    await db.createCustomer(customer);
    set((state) => ({ customers: [...state.customers, customer] }));
    return customer;
  },

  updateCustomer: async (customer) => {
    const updated = { ...customer, updatedAt: new Date().toISOString() };
    await db.updateCustomer(updated);
    set((state) => ({
      customers: state.customers.map((c) => (c.id === customer.id ? updated : c)),
    }));
  },

  deleteCustomer: async (id) => {
    const customerJobs = get().jobs.filter((j) => j.customerId === id);
    await Promise.all(customerJobs.map((j) => cancelAllJobNotifications(j.id)));
    await db.deleteCustomer(id);
    set((state) => ({
      customers: state.customers.filter((c) => c.id !== id),
      jobs: state.jobs.filter((j) => j.customerId !== id),
    }));
    await get().refreshJobs();
  },

  getCustomer: (id) => get().customers.find((c) => c.id === id),

  addJob: async (jobData) => {
    const now = new Date().toISOString();
    const job: Job = { ...jobData, id: generateId(), createdAt: now, updatedAt: now };
    await db.createJob(job);

    await get().addNotification({
      type: 'system',
      title: 'New order created',
      message: `${job.outfitType} for ${job.customerName} — due ${formatDate(job.deliveryDate)}`,
      jobId: job.id,
      customerId: job.customerId,
    });

    set((state) => ({ jobs: [...state.jobs, job] }));

    // Seed default reminders (rows always recorded; OS scheduling inside
    // reports its real status and reconcile repairs it later if needed)
    const seededReminders = await seedDefaultReminders(
      job,
      get().settings.notificationsEnabled !== '0'
    );
    if (seededReminders.length > 0) {
      set((state) => ({ jobReminders: [...state.jobReminders, ...seededReminders] }));
    }

    await get().refreshJobs();
    return job;
  },

  updateJob: async (job) => {
    const previous = get().jobs.find((j) => j.id === job.id);
    const updated = { ...job, updatedAt: new Date().toISOString() };
    await db.updateJob(updated);
    await get().refreshJobs();
    if (previous && previous.deliveryDate !== job.deliveryDate) {
      await rescheduleRemindersForJob(job, get, set);
    }
  },

  updateJobStatus: async (jobId, status) => {
    if (!isJobStatus(status)) throw new Error(`Unknown job status: ${status}`);
    const now = new Date().toISOString();
    await db.updateJobStatus(jobId, status, now);

    const job = get().jobs.find((j) => j.id === jobId);
    if (job) {
      if (status === 'Ready') {
        const deliveryNote =
          job.deliveryType === 'waybill'
            ? `Ready to dispatch to ${job.deliveryAddress || 'customer'}`
            : 'Ready for pickup';
        await get().addNotification({
          type: 'completed',
          title: `${job.outfitType} is ready!`,
          message: `${job.customerName}'s ${job.outfitType} — ${deliveryNote}`,
          jobId: job.id,
          customerId: job.customerId,
        });
      } else if (status === 'Delivered') {
        await db.deleteNotificationsByJobId(jobId);
        await get().addNotification({
          type: 'system',
          title: 'Order delivered',
          message: `${job.customerName}'s ${job.outfitType} has been delivered.`,
          jobId: job.id,
          customerId: job.customerId,
        });
      }
    }

    if (status === 'Delivered') {
      await cancelAllJobNotifications(jobId);
      await stopRecurringOverdueForJob(jobId, get, set);
    } else if (status === 'Ready') {
      await stopRecurringOverdueForJob(jobId, get, set);
    }

    await get().refreshJobs();
    await get().refreshNotifications();
  },

  deleteJob: async (id) => {
    // Cancel all reminders for this job
    const reminders = get().jobReminders.filter((r) => r.jobId === id);
    await Promise.all(reminders.map((r) => cancelJobReminder(r)));
    await db.deleteAllJobRemindersForJob(id);
    await db.deleteNotificationsByJobId(id);
    await db.deleteJob(id);
    set((state) => ({ jobReminders: state.jobReminders.filter((r) => r.jobId !== id) }));
    await get().refreshJobs();
    await get().refreshNotifications();
  },

  getJob: (id) => get().jobs.find((j) => j.id === id),
  getJobsByCustomer: (customerId) => get().jobs.filter((j) => j.customerId === customerId),

  addMeasurement: async (measurementData) => {
    const now = new Date().toISOString();
    const measurement: Measurements = { ...measurementData, id: generateId(), createdAt: now, updatedAt: now };
    await db.createMeasurement(measurement);
    set((state) => ({ measurements: [...state.measurements, measurement] }));
    return measurement;
  },

  updateMeasurement: async (measurement) => {
    const updated = { ...measurement, updatedAt: new Date().toISOString() };
    await db.updateMeasurement(updated);
    set((state) => ({
      measurements: state.measurements.map((m) => (m.id === measurement.id ? updated : m)),
    }));
  },

  getMeasurementsByCustomer: (customerId) =>
    get().measurements.filter((m) => m.customerId === customerId),

  markNotificationRead: async (id) => {
    await db.markNotificationRead(id);
    set((state) => ({
      notifications: state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
      unreadNotificationCount: Math.max(0, state.unreadNotificationCount - 1),
    }));
  },

  markAllRead: async () => {
    await db.markAllNotificationsRead();
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
      unreadNotificationCount: 0,
    }));
  },

  addNotification: async (notifData) => {
    const notification: AppNotification = {
      ...notifData,
      id: generateId(),
      read: false,
      createdAt: new Date().toISOString(),
    };
    await db.createNotification(notification);
    set((state) => ({
      notifications: [notification, ...state.notifications],
      unreadNotificationCount: state.unreadNotificationCount + 1,
    }));
  },

  // ── Reminders ──────────────────────────────────────────────────────────────

  addJobReminder: async (jobId, scheduledAt, label, minutesBeforeDelivery) => {
    const job = get().jobs.find((j) => j.id === jobId);
    if (!job) return null;
    const id = generateId();
    const enabled = get().settings.notificationsEnabled !== '0';
    const result: ScheduleReminderResult = enabled
      ? await scheduleJobReminder({
          reminderId: id,
          job,
          label,
          minutesBeforeDelivery,
          specificDate: minutesBeforeDelivery !== undefined ? undefined : scheduledAt,
        })
      : { scheduledAt, identifier: null, status: 'disabled', catchUp: false };
    const reminder: JobReminder = {
      id, jobId, scheduledAt: result.scheduledAt.toISOString(), label,
      minutesBeforeDelivery,
      notifIdentifier: result.identifier || undefined,
      createdAt: new Date().toISOString(),
    };
    await db.addJobReminderRecord(reminder);
    set((state) => ({ jobReminders: [...state.jobReminders, reminder] }));
    return result;
  },

  removeJobReminder: async (reminderId) => {
    const reminder = get().jobReminders.find((r) => r.id === reminderId);
    if (reminder) {
      await cancelJobReminder(reminder);
    }
    await db.deleteJobReminderRecord(reminderId);
    set((state) => ({ jobReminders: state.jobReminders.filter((r) => r.id !== reminderId) }));
  },

  getJobReminders: (jobId) => get().jobReminders.filter((r) => r.jobId === jobId),

  hasRecurringOverdueReminder: (jobId) => {
    return get().jobReminders.some((r) => r.jobId === jobId && r.isRecurringOverdue);
  },

  setRecurringOverdueReminder: async (jobId, enabled) => {
    if (enabled) {
      const job = get().jobs.find((j) => j.id === jobId);
      if (!job) return;
      await startOrExtendRecurringOverdue(job);
      const existing = get().jobReminders.find((r) => r.jobId === jobId && r.isRecurringOverdue);
      if (!existing) {
        const reminder: JobReminder = {
          id: generateId(), jobId, scheduledAt: job.deliveryDate,
          label: 'Daily reminder while overdue', isRecurringOverdue: true,
          notifIdentifier: `job:${jobId}:overdue:`, createdAt: new Date().toISOString(),
        };
        await db.addJobReminderRecord(reminder);
        set((state) => ({ jobReminders: [...state.jobReminders, reminder] }));
      }
    } else {
      await stopRecurringOverdueForJob(jobId, get, set);
    }
  },

  // ── Scratch notes ─────────────────────────────────────────────────────────

  addScratchNote: async (text, reminderAt) => {
    const now = new Date().toISOString();
    const id = generateId();
    let notifIdentifier: string | undefined;
    let reminderScheduled = false;
    if (reminderAt && get().settings.notificationsEnabled !== '0') {
      const outcome = await scheduleScratchReminderDetailed(id, reminderAt, text);
      notifIdentifier = outcome.identifier ?? undefined;
      reminderScheduled = outcome.status === 'scheduled';
    }
    const note: ScratchNote = {
      id, text,
      reminderAt: reminderAt?.toISOString(),
      notifIdentifier,
      isDone: false,
      createdAt: now, updatedAt: now,
    };
    await db.createScratchNote(note);
    set((state) => ({ scratchNotes: [note, ...state.scratchNotes] }));
    return { reminderScheduled };
  },

  saveScratchNote: async (fields) => {
    const now = new Date().toISOString();
    const existing = fields.id ? get().scratchNotes.find((n) => n.id === fields.id) : undefined;
    if (existing) {
      const updated: ScratchNote = { ...existing, title: fields.title, text: fields.text, content: fields.content, noteType: fields.noteType ?? existing.noteType, payload: fields.payload ?? existing.payload, updatedAt: now };
      await db.updateScratchNote(updated);
      set((state) => ({ scratchNotes: [updated, ...state.scratchNotes.filter((n) => n.id !== updated.id)] }));
      return updated;
    }
    const note: ScratchNote = {
      id: fields.id ?? generateId(), title: fields.title, text: fields.text, content: fields.content, noteType: fields.noteType, payload: fields.payload,
      isDone: false, createdAt: now, updatedAt: now,
    };
    await db.createScratchNote(note);
    set((state) => ({ scratchNotes: [note, ...state.scratchNotes] }));
    return note;
  },

  updateScratchNote: async (note, newReminderAt) => {
    const now = new Date().toISOString();
    let updated = { ...note, updatedAt: now };

    if (newReminderAt !== undefined) {
      await cancelScratchReminder(note.notifIdentifier ?? scratchIdentifier(note.id));
      if (newReminderAt === null) {
        updated = { ...updated, reminderAt: undefined, notifIdentifier: undefined };
      } else {
        const outcome = get().settings.notificationsEnabled !== '0'
          ? await scheduleScratchReminderDetailed(note.id, newReminderAt, note.title?.trim() || note.text)
          : { identifier: null, status: 'disabled' as const };
        updated = {
          ...updated,
          reminderAt: newReminderAt.toISOString(),
          notifIdentifier: outcome.identifier ?? undefined,
        };
      }
    }

    await db.updateScratchNote(updated);
    set((state) => ({
      scratchNotes: state.scratchNotes.map((n) => (n.id === note.id ? updated : n)),
    }));
  },

  toggleScratchNote: async (id) => {
    const note = get().scratchNotes.find((n) => n.id === id);
    if (!note) return;
    const updated = { ...note, isDone: !note.isDone, updatedAt: new Date().toISOString() };
    if (updated.isDone) {
      await cancelScratchReminder(note.notifIdentifier ?? scratchIdentifier(note.id));
      updated.notifIdentifier = undefined;
      updated.reminderAt = undefined;
    }
    await db.updateScratchNote(updated);
    set((state) => ({
      scratchNotes: state.scratchNotes.map((n) => (n.id === id ? updated : n)),
    }));
  },

  deleteScratchNote: async (id) => {
    const note = get().scratchNotes.find((n) => n.id === id);
    if (note) await cancelScratchReminder(note.notifIdentifier ?? scratchIdentifier(note.id));
    await db.deleteScratchNote(id);
    set((state) => ({ scratchNotes: state.scratchNotes.filter((n) => n.id !== id) }));
  },
}));

function formatDate(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
  } catch { return isoDate; }
}

// ─── Helper Types ─────────────────────────────────────────────────────────────

type Get = () => TailorBookState;
type Set = (fn: (state: TailorBookState) => Partial<TailorBookState>) => void;

// ─── Helper Functions ─────────────────────────────────────────────────────────

function defaultReminderLabel(minutesBefore: number): string {
  if (minutesBefore === 0) return 'On delivery day';
  if (minutesBefore === 24 * 60) return '1 day before delivery';
  if (minutesBefore === 3 * 24 * 60) return '3 days before delivery';
  if (minutesBefore === 7 * 24 * 60) return '7 days before delivery';
  return `${minutesBefore} min before`;
}

async function seedDefaultReminders(job: Job, enabled: boolean): Promise<JobReminder[]> {
  const created: JobReminder[] = [];
  for (const planned of planDefaultReminders(parseDeliveryDate(job.deliveryDate), new Date())) {
    const id = generateId();
    const label = defaultReminderLabel(planned.minutesBefore);
    const result: ScheduleReminderResult = enabled
      ? await scheduleJobReminder({
          reminderId: id, job, label,
          minutesBeforeDelivery: planned.minutesBefore,
          specificDate: planned.fireAt,
        })
      : { scheduledAt: planned.fireAt, identifier: null, status: 'disabled', catchUp: planned.catchUp };
    const reminder: JobReminder = {
      id, jobId: job.id, scheduledAt: result.scheduledAt.toISOString(),
      label, minutesBeforeDelivery: planned.minutesBefore,
      notifIdentifier: result.identifier || undefined,
      createdAt: new Date().toISOString(),
    };
    await db.addJobReminderRecord(reminder);
    created.push(reminder);
  }
  if (enabled) await startOrExtendRecurringOverdue(job);
  const overdueReminder: JobReminder = {
    id: generateId(), jobId: job.id, scheduledAt: job.deliveryDate,
    label: 'Daily reminder while overdue', isRecurringOverdue: true,
    notifIdentifier: `job:${job.id}:overdue:`, createdAt: new Date().toISOString(),
  };
  await db.addJobReminderRecord(overdueReminder);
  created.push(overdueReminder);
  return created;
}

async function rescheduleRemindersForJob(job: Job, get: Get, set: Set): Promise<void> {
  const reminders = get().jobReminders.filter((r) => r.jobId === job.id);
  const updates = new Map<string, JobReminder>();
  for (const reminder of reminders) {
    if (reminder.isRecurringOverdue) {
      await startOrExtendRecurringOverdue(job);
      continue;
    }
    const result = await rescheduleJobReminder(reminder, job);
    if (!result) continue;
    const updated: JobReminder = {
      ...reminder,
      scheduledAt: result.scheduledAt.toISOString(),
      notifIdentifier: result.identifier || undefined,
    };
    await db.deleteJobReminderRecord(reminder.id);
    await db.addJobReminderRecord(updated);
    updates.set(reminder.id, updated);
  }
  if (updates.size > 0) {
    set((state) => ({ jobReminders: state.jobReminders.map((r) => updates.get(r.id) ?? r) }));
  }
}

async function stopRecurringOverdueForJob(jobId: string, get: Get, set: Set): Promise<void> {
  const reminder = get().jobReminders.find((r) => r.jobId === jobId && r.isRecurringOverdue);
  if (!reminder) return;
  await stopRecurringOverdue(jobId);
  await db.deleteJobReminderRecord(reminder.id);
  set((state) => ({ jobReminders: state.jobReminders.filter((r) => r.id !== reminder.id) }));
}
