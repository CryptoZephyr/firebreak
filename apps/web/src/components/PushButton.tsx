import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';

type Variant = 'volt' | 'violet' | 'cream' | 'outline-light';

interface PushButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant;
  size?: 'md' | 'sm';
  children: React.ReactNode;
}

const SPRING = { type: 'spring' as const, stiffness: 520, damping: 28, mass: 0.6 };

export function PushButton({
  variant = 'volt',
  size = 'md',
  className = '',
  disabled,
  children,
  ...rest
}: PushButtonProps) {
  return (
    <motion.button
      type="button"
      disabled={disabled}
      whileTap={
        disabled
          ? undefined
          : {
              x: 3,
              y: 3,
              boxShadow: '1px 1px 0 #171124',
            }
      }
      transition={SPRING}
      className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
