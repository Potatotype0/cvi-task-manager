import * as D from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
}

export function Dialog({ open, onOpenChange, title, children, footer, className }: Props) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/30 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          className={cn(
            'fixed left-1/2 z-50 flex max-w-lg -translate-x-1/2 flex-col rounded-[14px] border border-border bg-surface shadow-[0_24px_60px_rgba(0,0,0,.22)]',
            // Phone: nearly the whole screen, and only the part above the keyboard (lib/viewport.ts), so the buttons stay in reach.
            'top-[calc(var(--vvt,0px)+max(8px,env(safe-area-inset-top)))] max-h-[calc(var(--vvh,100dvh)-16px-env(safe-area-inset-top))] w-[calc(100vw-16px)]',
            'md:top-[8vh] md:max-h-[84vh] md:w-[calc(100vw-32px)]',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            className,
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2 md:px-5 md:py-3.5">
            <D.Title className="text-base font-semibold">{title}</D.Title>
            <D.Close className="-me-2 grid size-10 shrink-0 place-items-center rounded text-muted hover:bg-raised hover:text-fg md:me-0 md:size-6"><X className="size-5 md:size-4" /></D.Close>
          </div>
          <D.Description className="sr-only">{title}</D.Description>
          <div className="scrollbar-thin min-h-0 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">{children}</div>
          {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-4 py-2.5 md:px-5 md:py-3 [&>button]:min-h-11 md:[&>button]:min-h-0">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

/**
 * A task opens as a full page over the whole tab (the sidebar included). It rises in from the bottom with
 * a short fade and eases out the same way when closed. Skipped when the person asked for less motion.
 */
export function Sheet({ open, onOpenChange, title, children, className }: Omit<Props, 'footer'>) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Content
          className={cn(
            'safe-x fixed inset-x-0 top-[var(--vvt,0px)] z-50 flex h-[var(--vvh,100dvh)] flex-col overflow-hidden bg-surface pb-[env(safe-area-inset-bottom)] md:top-0 md:h-dvh',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-8 data-[state=open]:zoom-in-[0.985] data-[state=open]:duration-300 data-[state=open]:ease-out',
            'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-4 data-[state=closed]:duration-200 data-[state=closed]:ease-in',
            'motion-reduce:!animate-none',
            className,
          )}
        >
          <D.Title className="sr-only">{title}</D.Title>
          <D.Description className="sr-only">{title}</D.Description>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

export const SheetClose = D.Close
