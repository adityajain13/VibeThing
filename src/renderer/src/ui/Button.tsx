import React from 'react'

import styles from './ui.module.css'

type Variant = 'primary' | 'secondary' | 'danger' | 'delete' | 'icon'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  icon?: string
}

/**
 * primary: one per view. secondary: everything else. danger: a confirmed
 * destructive action. delete: an inline delete, red text. icon: 36px, needs an aria-label.
 */
const Button: React.FC<ButtonProps> = ({ variant = 'secondary', icon, children, className, type = 'button', ...rest }) => {
  const dataType = variant === 'primary' || variant === 'danger' ? variant : undefined
  return (
    <button
      {...rest}
      type={type}
      data-type={dataType}
      data-variant={variant}
      className={[styles.button, className].filter(Boolean).join(' ')}
    >
      {icon ? <span className="material-icons" aria-hidden="true">{icon}</span> : null}
      {children}
    </button>
  )
}

export default Button
