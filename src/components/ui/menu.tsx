import * as DM from '@radix-ui/react-dropdown-menu'
import * as P from '@radix-ui/react-popover'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

const panel = 'z-50 max-w-[calc(100vw-16px)] min-w-[180px] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-1.5 shadow-pop data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95'

export function Menu({ trigger, children, align = 'end' }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' }) {
  return (
    <DM.Root>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content align={align} sideOffset={4} collisionPadding={8} className={cn(panel, 'max-h-[var(--radix-dropdown-menu-content-available-height)]')}>{children}</DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

export function MenuItem({ children, onSelect, danger, active }: { children: ReactNode; onSelect?: () => void; danger?: boolean; active?: boolean }) {
  return (
    <DM.Item
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 min-h-11 rounded-sm px-2.5 py-2 text-sm outline-none md:min-h-0 data-[highlighted]:bg-raised [&_svg]:size-4',
        danger && 'text-accent-ink',
        active && 'font-semibold',
      )}
    >
      {children}
    </DM.Item>
  )
}

export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-border" />

export function Popover({ trigger, children, open, onOpenChange, className, align = 'start', modal, onOpenAutoFocus }: {
  trigger: ReactNode; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; className?: string; align?: 'start' | 'end'
  /** Needed for a long list opened from inside a dialog: the dialog blocks scrolling outside itself. */
  modal?: boolean; onOpenAutoFocus?: (e: Event) => void
}) {
  return (
    <P.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content align={align} sideOffset={4} collisionPadding={8} onOpenAutoFocus={onOpenAutoFocus} className={cn(panel, 'max-h-[var(--radix-popover-content-available-height)] p-2', className)}>{children}</P.Content>
      </P.Portal>
    </P.Root>
  )
}
