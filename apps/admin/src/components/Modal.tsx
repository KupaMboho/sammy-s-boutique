import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Same external API as before this migration (title/onClose/children) —
 * deliberately not changed. All 8 call sites already used the same simple
 * shape, and there's no real benefit to forcing them onto Dialog's raw
 * open/onOpenChange API just for the sake of it. What genuinely changes is
 * internal: a real Radix Dialog underneath (focus trap, Escape-to-close,
 * overlay-click-to-close, open/close animation) instead of a hand-rolled
 * fixed-position div, via components/ui/dialog.tsx from the shadcn/ui
 * migration's foundation slice.
 */
export function Modal({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
