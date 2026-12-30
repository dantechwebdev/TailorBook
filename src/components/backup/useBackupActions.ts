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

/** Shared export/restore actions with honest confirmations and errors. */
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
        ? `\n\nNote: ${summary.missingPhotos} photo(s) could not be found on this phone and are NOT in the backup. Everything else is included.`
        : `\n\n${summary.photos} photo(s) included.`;
      Alert.alert(
        result.shared ? 'Backup ready' : 'Backup saved in app',
        `Your record book (${summary.customers} customers, ${summary.jobs} jobs) is in ${result.fileName}.` +
          (result.shared
            ? ' Keep that file somewhere safe — WhatsApp to yourself, Drive, or email. Anyone with the file can read your records, so do not share it publicly.'
            : ' Sharing is not available on this device, so the file is saved inside the app only.') +
          photoLine
      );
      onDone?.();
    } catch (e: any) {
      Alert.alert('Backup failed', e?.message || 'Something went wrong. Your records are unchanged.');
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
        'Replace everything with this backup?',
        `${fileName}\nMade: ${formatDate(summary.exportedAt)}\n` +
          `Contains: ${summary.customers} customers, ${summary.jobs} jobs, ` +
          `${summary.measurements} measurements, ${summary.photos} photos.\n\n` +
          'This will DELETE the records currently on this phone and replace them with the backup. ' +
          'This cannot be undone. If you are not sure, cancel and export a fresh backup first.',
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
                  'Restore complete',
                  `Your record book is back: ${summary.customers} customers and ${summary.jobs} jobs.`
                );
                onDone?.();
              } catch (e: any) {
                Alert.alert(
                  'Restore failed',
                  `${e?.message || 'Something went wrong.'}\n\nYour current records were not changed.`
                );
              } finally {
                setBusy(null);
              }
            },
          },
        ]
      );
    } catch (e: any) {
      Alert.alert('Could not use that file', e?.message || 'That file could not be read as a TailorBook backup.');
    } finally {
      setBusy(null);
    }
  }, [busy, initialize, onDone]);

  return { busy, doExport, doRestore };
}
