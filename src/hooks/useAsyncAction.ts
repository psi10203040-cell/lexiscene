import { useRef, useState } from 'react';
import { Alert } from 'react-native';

// Share one guard across mutually exclusive actions, including keyboard submission.
export function useAsyncAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert('처리하지 못했습니다', error instanceof Error ? error.message : String(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
}
