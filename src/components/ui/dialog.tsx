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
        <D.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          className={cn(
            'fixed left-1/2 top-[8vh] z-50 flex max-h-[84vh] w-[calc(100vw-32px)] max-w-lg -translate-x-1/2 flex-col rounded-[22px] border border-border bg-surface shadow-2xl',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            className,
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <D.Title className="text-base font-semibold">{title}</D.Title>
            <D.Close className="rounded p-1 text-muted hover:bg-raised hover:text-fg"><X className="size-4" /></D.Close>
          </div>
          <D.Description className="sr-only">{title}</D.Description>
          <div className="scrollbar-thin overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

/** Side panel. Opens from the left in English and the right in Arabic (the reading start). */
export function Sheet({ open, onOpenChange, title, children, className }: Omit<Props, 'footer'>) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          className={cn(
            'fixed inset-y-0 start-0 z-50 flex w-full max-w-[1000px] flex-col overflow-hidden bg-surface shadow-2xl sm:rounded-e-[28px]',
            'data-[state=open]:animate-in data-[state=open]:duration-200 ltr:data-[state=open]:slide-in-from-left rtl:data-[state=open]:slide-in-from-right',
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
