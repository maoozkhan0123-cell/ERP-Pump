'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

export const inputClass =
  'flex h-10 w-full rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) => (
  <input type={type} className={cn(inputClass, type === 'file' && 'py-1.5 file:mr-2 file:border-0 file:bg-transparent file:text-sm file:font-medium', className)} ref={ref} {...props} />
));
Input.displayName = 'Input';

/** Decimal input: keeps the value as a string (never a float). */
export const DecimalInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { allowNegative?: boolean }>(
  ({ className, onChange, allowNegative, ...props }, ref) => (
    <Input
      ref={ref}
      inputMode="decimal"
      autoComplete="off"
      className={cn('text-right tabular-nums', className)}
      onChange={(e) => {
        const v = e.target.value.replace(/,/g, '');
        const re = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;
        if (!re.test(v)) return;
        e.target.value = v;
        onChange?.(e);
      }}
      {...props}
    />
  ),
);
DecimalInput.displayName = 'DecimalInput';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-16 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <select ref={ref} className={cn(inputClass, 'pr-7 cursor-pointer', className)} {...props}>
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium text-foreground/80', className)} {...props} />;
}

export function Field({
  label,
  error,
  hint,
  className,
  children,
  required,
}: {
  label?: React.ReactNode;
  error?: string;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  const generatedId = React.useId();
  const directControl = React.isValidElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>(children)
    && ([Input, DecimalInput, Textarea, Select, 'input', 'textarea', 'select'] as unknown[]).includes(children.type);
  const controlId = directControl ? children.props.id ?? generatedId : undefined;
  const describedBy = directControl
    ? [children.props['aria-describedby'], error ? `${controlId}-error` : hint ? `${controlId}-hint` : undefined].filter(Boolean).join(' ') || undefined
    : undefined;
  const control = directControl
    ? React.cloneElement(children, {
        id: controlId,
        'aria-invalid': error ? true : children.props['aria-invalid'],
        'aria-describedby': describedBy,
      })
    : children;
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {label && (
        <Label htmlFor={controlId}>
          {label}
          {required && <span className="text-destructive"> *</span>}
        </Label>
      )}
      {control}
      {error ? <p id={controlId ? `${controlId}-error` : undefined} className="text-xs text-destructive">{error}</p> : hint ? <p id={controlId ? `${controlId}-hint` : undefined} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
