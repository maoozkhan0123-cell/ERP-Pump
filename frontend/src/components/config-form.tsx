'use client';
import * as React from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { cn } from '@/lib/utils';
import { navKeyDown, useSaveShortcut } from '@/lib/hooks';
import { Button } from './ui/button';
import { DecimalInput, Field, Input, Select, Textarea } from './ui/input';
import { CheckboxField } from './ui/checkbox';
import { Combobox, type ComboOption } from './ui/combobox';
import { DialogFooter } from './ui/dialog';

export type FieldType = 'text' | 'decimal' | 'int' | 'select' | 'combobox' | 'checkbox' | 'date' | 'datetime' | 'textarea' | 'time' | 'password' | 'file';

export interface FieldDef {
  name: string;
  label: string;
  type?: FieldType;
  required?: boolean;
  options?: ComboOption[] | ((v: Record<string, any>) => ComboOption[]);
  placeholder?: string;
  hint?: React.ReactNode | ((v: Record<string, any>) => React.ReactNode);
  span?: 1 | 2 | 3;
  hidden?: (v: Record<string, any>) => boolean;
  disabled?: boolean | ((v: Record<string, any>) => boolean);
  allowNegative?: boolean;
  onChangeSet?: (value: any, v: Record<string, any>) => Record<string, any> | void;
}

function buildSchema(fields: FieldDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    const t = f.type ?? 'text';
    if (t === 'checkbox') shape[f.name] = z.boolean().optional();
    else if (t === 'file') shape[f.name] = z.any().optional();
    else {
      let s = z.string();
      if (t === 'decimal') s = s.regex(f.allowNegative ? /^(-?\d+(\.\d+)?)?$/ : /^(\d+(\.\d+)?)?$/, 'Enter a valid number');
      if (t === 'int') s = s.regex(/^(\d+)?$/, 'Enter a whole number');
      shape[f.name] = s;
    }
  }
  return z.object(shape).passthrough();
}

export function ConfigForm({
  fields,
  defaultValues,
  onSubmit,
  onCancel,
  submitLabel = 'Save',
  columns = 2,
  children,
  footerExtra,
  formRef,
}: {
  fields: FieldDef[];
  defaultValues: Record<string, any>;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
  onCancel?: () => void;
  submitLabel?: string;
  columns?: 1 | 2 | 3;
  children?: (form: UseFormReturn<any>) => React.ReactNode;
  footerExtra?: React.ReactNode;
  formRef?: React.MutableRefObject<UseFormReturn<any> | null>;
}) {
  const schema = React.useMemo(() => buildSchema(fields), [fields]);
  const form = useForm<Record<string, any>>({ resolver: zodResolver(schema), defaultValues });
  if (formRef) formRef.current = form;
  // lookups (open shift, default cash account…) may arrive after mount: re-apply defaults while untouched
  const defaultsKey = JSON.stringify(defaultValues, (_k, v) => (v instanceof File ? undefined : v));
  React.useEffect(() => {
    if (!form.formState.isDirty) form.reset(JSON.parse(defaultsKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultsKey]);
  const values = form.watch();
  const [busy, setBusy] = React.useState(false);

  const submit = form.handleSubmit(async (v) => {
    for (const f of fields) {
      if (f.required && !(f.hidden?.(v) ?? false) && (f.type ?? 'text') !== 'checkbox' && (v[f.name] === '' || v[f.name] == null)) {
        form.setError(f.name, { message: `${f.label} is required` });
        return;
      }
    }
    setBusy(true);
    try {
      await onSubmit(v);
    } catch {
      /* toasted by api */
    } finally {
      setBusy(false);
    }
  });
  useSaveShortcut(() => submit(), true);

  const grid = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }[columns];

  return (
    <form
      data-nav-root
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className={cn('grid grid-cols-1 gap-3', grid)}>
        {fields.map((f) => {
          if (f.hidden?.(values)) return null;
          const t = f.type ?? 'text';
          const err = form.formState.errors[f.name]?.message as string | undefined;
          const disabled = typeof f.disabled === 'function' ? f.disabled(values) : f.disabled;
          const opts = typeof f.options === 'function' ? f.options(values) : (f.options ?? []);
          const hint = typeof f.hint === 'function' ? f.hint(values) : f.hint;
          const span = f.span === 3 ? 'sm:col-span-3' : f.span === 2 ? 'sm:col-span-2' : '';
          return (
            <Field key={f.name} label={t === 'checkbox' ? undefined : f.label} required={f.required} error={err} hint={hint} className={cn(span, t === 'checkbox' && 'justify-end pb-1')}>
              <Controller
                control={form.control}
                name={f.name}
                render={({ field }) => {
                  const change = (v: any) => {
                    field.onChange(v);
                    const extra = f.onChangeSet?.(v, { ...form.getValues(), [f.name]: v });
                    if (extra) for (const [k, val] of Object.entries(extra)) form.setValue(k, val, { shouldDirty: true });
                  };
                  const common = { 'data-nav': true, disabled, onKeyDown: navKeyDown, 'aria-invalid': !!err || undefined } as any;
                  switch (t) {
                    case 'checkbox':
                      return <CheckboxField label={f.label} checked={!!field.value} onChange={change} disabled={disabled} />;
                    case 'decimal':
                    case 'int':
                      return <DecimalInput {...common} allowNegative={f.allowNegative} placeholder={f.placeholder} value={field.value ?? ''} onChange={(e) => change(e.target.value)} />;
                    case 'select':
                      return (
                        <Select {...common} value={field.value ?? ''} onChange={(e) => change(e.target.value)}>
                          <option value="">{f.placeholder ?? 'Select…'}</option>
                          {opts.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </Select>
                      );
                    case 'combobox':
                      return <Combobox options={opts} value={field.value} onChange={(v) => change(v)} placeholder={f.placeholder} disabled={disabled} invalid={!!err} clearable={!f.required} />;
                    case 'textarea':
                      return <Textarea disabled={disabled} value={field.value ?? ''} onChange={(e) => change(e.target.value)} placeholder={f.placeholder} />;
                    case 'file':
                      return <Input type="file" disabled={disabled} accept="image/*,application/pdf" onChange={(e) => change(e.target.files?.[0] ?? null)} />;
                    default:
                      return (
                        <>
                        <Input
                          {...common}
                          type={t === 'datetime' ? 'datetime-local' : t === 'text' ? 'text' : t}
                          placeholder={f.placeholder}
                          value={field.value ?? ''}
                          onChange={(e) => change(e.target.value)}
                          list={opts.length ? `dl-${f.name}` : undefined}
                        />
                        {opts.length > 0 && (
                          <datalist id={`dl-${f.name}`}>
                            {opts.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </datalist>
                        )}
                        </>
                      );
                  }
                }}
              />
            </Field>
          );
        })}
      </div>
      {children?.(form)}
      <DialogFooter>
        {footerExtra}
        {onCancel && (
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={busy}>
          {submitLabel} <span className="text-xs opacity-70">(Ctrl+S)</span>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Convert '' → null for optional fields before sending. */
export function blanksToNull<T extends Record<string, any>>(v: T, keep: string[] = []): T {
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v)) out[k] = val === '' && !keep.includes(k) ? null : val;
  return out as T;
}

/** Remove keys whose value is null/'' (for optional non-nullable API fields). */
export function dropEmpty<T extends Record<string, any>>(v: T, keys: string[]): T {
  const out: Record<string, any> = { ...v };
  for (const k of keys) if (out[k] === null || out[k] === '' || out[k] === undefined) delete out[k];
  return out as T;
}
