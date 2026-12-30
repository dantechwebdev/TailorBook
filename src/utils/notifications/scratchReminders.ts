import { scheduleAt, cancel, ScheduleOutcome } from './scheduler';
import { scratchIdentifier } from './reminderLogic';

export async function scheduleScratchReminderDetailed(
  noteId: string,
  scheduledAt: Date,
  text: string
): Promise<ScheduleOutcome> {
  return scheduleAt(
    scratchIdentifier(noteId),
    {
      title: '📝 Scratch Pad Reminder',
      body: text.length > 80 ? text.slice(0, 77) + '…' : text,
      data: { noteId, type: 'scratch' },
    },
    scheduledAt
  );
}

export async function scheduleScratchReminder(
  noteId: string,
  scheduledAt: Date,
  text: string
): Promise<string | null> {
  return (await scheduleScratchReminderDetailed(noteId, scheduledAt, text)).identifier;
}

export async function cancelScratchReminder(identifier: string): Promise<void> {
  await cancel(identifier);
}
