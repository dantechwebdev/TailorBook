import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { runSaveFirst } from './unsavedGuardLogic';

/**
 * Unsaved-work protection: leaving a form with changes (back button,
 * gesture, hardware back) asks in plain words instead of silently
 * throwing the tailor's typing away.
 *
 * `isDirty` is read live; call `allowLeave()` right before a deliberate
 * navigation after saving.
 *
 * `onSave` must validate + persist WITHOUT navigating, returning false
 * when validation fails so the tailor stays on the form. The guard then
 * replays the original leave action exactly once — the save handler must
 * not also navigate, or the tailor gets popped two screens back.
 */
export function useUnsavedGuard(
  navigation: any,
  isDirty: () => boolean,
  onSave?: () => Promise<boolean>,
) {
  const allowRef = useRef(false);
  const savingRef = useRef(false);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      if (allowRef.current || !dirtyRef.current()) return;
      e.preventDefault();
      const buttons: any[] = [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Throw away changes',
          style: 'destructive',
          onPress: () => {
            allowRef.current = true;
            navigation.dispatch(e.data.action);
          },
        },
      ];
      if (saveRef.current) {
        buttons.unshift({
          text: 'Save first',
          onPress: async () => {
            if (savingRef.current) return;
            savingRef.current = true;
            try {
              await runSaveFirst(
                () => saveRef.current!(),
                () => {
                  allowRef.current = true;
                  navigation.dispatch(e.data.action);
                },
              );
            } finally {
              savingRef.current = false;
            }
          },
        });
      }
      Alert.alert(
        'Leave without saving?',
        'You have changes that are not saved yet.',
        buttons,
      );
    });
    return unsubscribe;
  }, [navigation]);

  return {
    allowLeave: () => { allowRef.current = true; },
  };
}
