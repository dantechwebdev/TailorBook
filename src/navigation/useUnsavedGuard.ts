import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';

/**
 * Unsaved-work protection: leaving a form with changes (back button,
 * gesture, hardware back) asks in plain words instead of silently
 * throwing the tailor's typing away.
 *
 * `isDirty` is read live; call `allowLeave()` right before a deliberate
 * navigation after saving.
 */
export function useUnsavedGuard(
  navigation: any,
  isDirty: () => boolean,
  onSave?: () => Promise<boolean>,
) {
  const allowRef = useRef(false);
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
            const ok = await saveRef.current!().catch(() => false);
            if (ok) {
              allowRef.current = true;
              navigation.dispatch(e.data.action);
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
