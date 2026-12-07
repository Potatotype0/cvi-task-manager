import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

const buttonVariants = cva(
  'press inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // Main action: solid ink. Red is kept for late and stalled only.
        primary: 'bg-fg text-bg hover:bg-fg/85',
        ink: 'bg-fg text-bg hover:bg-fg/90',
        secondary: 'border border-line bg-surface hover:bg-raised',
        soft: 'bg-raised hover:bg-sand',
        ghost: 'hover:bg-raised',
        danger: 'bg-accent-soft text-accent-ink hover:bg-accent-soft/80',
        link: 'text-fg underline decoration-line underline-offset-4 hover:decoration-fg',
      },
      size: {
        sm: 'h-8 rounded-sm px-3 text-xs',
        md: 'h-9 rounded-md px-3.5 text-sm',
        lg: 'h-10 rounded-md px-5 text-sm',
        icon: 'h-9 w-9 rounded-md',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return <Comp ref={ref} type={asChild ? undefined : type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  },
)
Button.displayName = 'Button'
