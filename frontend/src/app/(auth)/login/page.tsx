'use client';
import * as React from 'react';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { setStation } from '@/lib/session';
import type { Me } from '@/lib/types';
import { Compass, Eye, EyeOff, LockKeyhole } from 'lucide-react';

const schema = z.object({ username: z.string().trim().min(1, 'Username is required'), password: z.string().min(1, 'Password is required') });
type Form = z.infer<typeof schema>;

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } });

  const onSubmit = handleSubmit(async (v) => {
    setError('');
    try {
      const res = await api.post<{ accessToken: string; user: Me }>('/auth/login', v, { noStation: true, silent: true });
      qc.clear();
      qc.setQueryData(['me'], res.user);
      setStation(null);
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/businesses');
    } catch (e: any) {
      setError(e?.message || 'Login failed');
    }
  });

  return (
    <main className="grid min-h-screen bg-card lg:grid-cols-[minmax(360px,0.9fr)_minmax(480px,1.1fr)]">
      <section className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
        <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-white/10"><Compass className="size-5" /></span><span className="text-xl font-semibold tracking-tight">Northstar ERP</span></div>
        <div className="max-w-lg space-y-5"><p className="section-eyebrow !text-blue-200/70">One workspace · Separate businesses</p><h1 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Your operations, accounts and decisions in one place.</h1><p className="max-w-md text-sm leading-7 text-sidebar-foreground/70">Open the business and branch you are authorized to use. Work with the same records across daily operations, inventory and accounting.</p></div>
        <p className="text-xs text-sidebar-foreground/50">Northstar ERP · Business workspace</p>
      </section>
      <section className="flex min-h-screen items-center justify-center bg-background px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Logo className="mb-10 lg:hidden" />
          <div className="mb-7"><p className="section-eyebrow">Secure sign in</p><h2 className="mt-1 text-[30px] font-semibold tracking-tight">Welcome back</h2><p className="mt-1 text-sm text-muted-foreground">Sign in to your Northstar business workspace.</p></div>
          <Card className="p-6 sm:p-7">
            <form onSubmit={onSubmit} className="space-y-4">
              <Field label="Username" error={formState.errors.username?.message}>
                <Input autoFocus autoComplete="username" {...register('username')} />
              </Field>
              <Field label="Password" error={formState.errors.password?.message}>
                <div className="relative"><Input type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="pr-11" {...register('password')} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div>
              </Field>
              {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
              <Button type="submit" className="mt-2 h-10 w-full" loading={formState.isSubmitting}><LockKeyhole className="size-4" /> Sign in</Button>
            </form>
          </Card>
          <p className="mt-5 text-center text-xs text-muted-foreground">Use the account assigned by your business administrator.</p>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
