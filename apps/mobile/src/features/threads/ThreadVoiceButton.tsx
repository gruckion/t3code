import {
  createContext,
  use,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactElement,
} from "react";

type VoiceView = "transcript" | "work";

// The native toolbar renders outside the screen tree and retains elements whose
// props look unchanged. Keep the current composer handlers in a per-screen slot.
export function createThreadVoiceSlot() {
  let select: ((view: VoiceView) => void) | undefined;
  let button: ReactElement | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    visible: () => button !== null,
    read: () => button,
    show: (view: VoiceView) => select?.(view),
    publish(next: ReactElement | null, onSelect?: (view: VoiceView) => void) {
      select = next ? onSelect : undefined;
      if (button === next) return;
      button = next;
      for (const notify of listeners) notify();
    },
  };
}

type VoiceSlot = ReturnType<typeof createThreadVoiceSlot>;
export const ThreadVoiceSlot = createContext<VoiceSlot | null>(null);

export function usePublishThreadVoiceButton(
  button: ReactElement | null,
  onSelect: (view: VoiceView) => void,
) {
  const slot = use(ThreadVoiceSlot);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish committed controls to the native header
  useLayoutEffect(() => {
    slot?.publish(button, onSelect);
  }, [slot, button, onSelect]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remove the header control when the composer unmounts
  useLayoutEffect(() => () => slot?.publish(null), [slot]);
}

function VoiceButton({ slot }: { readonly slot: VoiceSlot }) {
  return useSyncExternalStore(slot.subscribe, slot.read);
}

export function useThreadVoiceMenu() {
  return use(ThreadVoiceSlot)!.show;
}

export function useThreadVoiceButton() {
  const slot = use(ThreadVoiceSlot)!;
  const visible = useSyncExternalStore(slot.subscribe, slot.visible);
  return visible ? <VoiceButton slot={slot} /> : null;
}
