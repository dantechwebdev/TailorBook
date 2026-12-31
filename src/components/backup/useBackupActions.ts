import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useStore } from '../../context/store';
import {
  exportBackup,
  pickBackupFile,
  restoreBackup,
} from '../../services/backup/BackupService';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** Shared save/bring-back actions with honest confirmations and errors. */
const TECHNICAL = /\b(token|worker|api|server|url|json|database|endpoint|sqlite|export|restore|backup)\b/i;
function plainError(e: any, fallback: string): string {
  const message = typeof e?.message === 'string' ? e.message.trim() : '';
  return message && !TECHNICAL.test(message) ? message : fallback;
}
export function useBackupActions(onDone?: () => void) {
  const initialize = useStore((s) => s.initialize);
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);

  const doExport = useCallback(async () => {
    if (busy) return;
    setBusy('export');
    try {
      const result = await exportBackup();
      const { summary } = result;
      const photoLine = summary.missingPhotos > 0
        ? `\n\nNote: ${summary.missingPhotos} photo(s) could not be found on this phone and are not in this copy. Everything else is included.`
        : `\n\n${summary.photos} photo(s) included.`;
      Alert.alert(
        result.shared ? 'Your copy is ready' : 'Copy saved in the app',
        `Your record book (${summary.customers} customers, ${summary.jobs} jobs) is in ${result.fileName}.` +
          (result.shared
            ? ' Keep that file somewhere safe — WhatsApp to yourself, Drive, or email. Anyone with the file can read your records, so keep it private.'
            : ' Sharing is not available on this device, so the file is saved inside the app only.') +
          photoLine
      );
      onDone?.();
    } catch (e: any) {
      Alert.alert('Copy not saved', plainError(e, 'Something went wrong. Your records are unchanged — please try again.'));
    } finally {
      setBusy(null);
    }
  }, [busy, onDone]);

  const doRestore = useCallback(async () => {
    if (busy) return;
    setBusy('restore');
    try {
      const picked = await pickBackupFile();
      if (!picked) return;
      const { backup, summary, fileName } = picked;
      Alert.alert(
        'Replace your records with this copy?',
        `${fileName}\nMade: ${formatDate(summary.exportedAt)}\n` +
          `Contains: ${summary.customers} customers, ${summary.jobs} jobs, ` +
          `${summary.measurements} measurements, ${summary.photos} photos.\n\n` +
          'This will remove the records currently on this phone and replace them with this copy. ' +
          'This cannot be undone. If you are not sure, cancel and save a fresh copy first.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace my records',
            style: 'destructive',
            onPress: async () => {
              setBusy('restore');
              try {
                await restoreBackup(backup);
                await initialize();
                Alert.alert(
                  'Your records are back',
                  `Your record book is back: ${summary.customers} customers and ${summary.jobs} jobs.`
                );
                onDone?.();
              } catch (e: any) {
                Alert.alert(
                  'Records not brought back',
                  `${plainError(e, 'Something went wrong.')}\n\nYour current records were not changed.`
                );
              } finally {
                setBusy(null);
              }
            },
          },
        ]
      );
    } catch (e: any) {
      Alert.alert('Could not use that file', plainError(e, 'That file is not a TailorBook copy. Pick the file you saved from TailorBook.'));
    } finally {
      setBusy(null);
    }
  }, [busy, initialize, onDone]);

  return { busy, doExport, doRestore };
}
