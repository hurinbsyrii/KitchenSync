import { useRef, type MouseEvent, type PointerEvent } from "react";

function isOutsideDialog(
  event: MouseEvent<HTMLDialogElement> | PointerEvent<HTMLDialogElement>,
) {
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

// A backdrop click must both start and end outside the dialog.
export function useDialogBackdrop(onClose: () => void) {
  const startedOutside = useRef(false);
  return {
    onPointerDown(event: PointerEvent<HTMLDialogElement>) {
      startedOutside.current =
        event.target === event.currentTarget && isOutsideDialog(event);
    },
    onPointerCancel() {
      startedOutside.current = false;
    },
    onClick(event: MouseEvent<HTMLDialogElement>) {
      const shouldClose =
        startedOutside.current &&
        event.target === event.currentTarget &&
        isOutsideDialog(event);
      startedOutside.current = false;
      if (shouldClose) onClose();
    },
  };
}
