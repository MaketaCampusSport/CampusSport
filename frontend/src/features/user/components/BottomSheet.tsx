import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
}

/**
 * Fereastra care urcă de jos din Figma (1.5 „Slot ocupat”, 2.4 „Locul a fost luat”):
 * fundal bleumarin, mâner, iconiță, titlu mare și butoanele dedesubt. Radix Dialog: focus blocat, Esc închide.
 */
export function BottomSheet({ open, onOpenChange, title, description, icon, children }: BottomSheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-navy/90 [animation:cs-fade-in_0.15s_ease-out]" />
        <Dialog.Content
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] pt-3 text-center shadow-pop',
            '[animation:cs-slide-in_0.18s_ease-out] focus:outline-none',
          )}
        >
          <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-line" aria-hidden />
          {icon && <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">{icon}</div>}
          <Dialog.Title className="heading text-3xl uppercase leading-none tracking-wide text-ink">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mx-auto mt-3 max-w-xs text-sm text-muted">{description}</Dialog.Description>
          ) : (
            <Dialog.Description className="sr-only">{title}</Dialog.Description>
          )}
          <div className="mt-5 space-y-2.5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
