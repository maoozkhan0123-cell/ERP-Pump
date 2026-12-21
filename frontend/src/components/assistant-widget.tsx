'use client';

import * as React from 'react';
import Image from 'next/image';
import { Check, Copy, RotateCcw, Send, X } from 'lucide-react';
import { api } from '@/lib/api';

type Message = { role: 'user' | 'assistant'; content: string };
type AssistantWidgetProps = (
  | { scope: 'help' }
  | { scope: 'station' }
  | { scope: 'company'; companyId: string }
) & { hidden?: boolean };

const SUGGESTIONS = {
  help: ['How do I set up a business?', 'How do I move paper records into the ERP?'],
  station: ['How do I set up this pump?', 'What should a worker enter each shift?', 'How do opening balances work?'],
  company: ['How do I use this business workspace?', 'How do I add staff access?', 'How do I record opening balances?'],
};

export function AssistantWidget(props: AssistantWidgetProps) {
  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<Message[]>([]);
  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [copied, setCopied] = React.useState<number | null>(null);
  const bottom = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const launcherRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  React.useEffect(() => {
    if (props.scope !== 'station') return;
    const show = () => setOpen(true);
    window.addEventListener('northstar:assistant-open', show);
    return () => window.removeEventListener('northstar:assistant-open', show);
  }, [props.scope]);
  React.useEffect(() => bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), [messages, busy]);
  React.useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [open]);

  const endpoint = props.scope === 'company' ? `/assistant/company/${props.companyId}` : props.scope === 'station' ? '/assistant/station' : '/assistant/help';

  async function send(question = input) {
    const text = question.trim();
    if (busy || text.length < 2) return;
    const previous = messages;
    setMessages([...previous, { role: 'user', content: text }]);
    setInput('');
    setError('');
    setBusy(true);
    try {
      const result = await api.post<{ reply: string }>(endpoint, { message: text, history: previous.slice(-8) }, { noStation: props.scope !== 'station', silent: true });
      setMessages((current) => [...current, { role: 'assistant', content: result.reply }]);
    } catch (err) {
      setMessages(previous);
      setInput(text);
      setError(err instanceof Error ? err.message : 'Could not reach the assistant.');
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  return (
    <div className={`no-print fixed bottom-6 right-6 z-50 ${props.hidden ? 'hidden' : ''}`}>
      {open && (
        <section id="northstar-ai-dialog" role="dialog" aria-label="Northstar AI assistant" className="mb-3 flex h-[min(34rem,calc(100dvh-7rem))] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-xl border bg-card shadow-[0_16px_48px_rgba(15,23,42,0.18)]">
          <div className="flex items-center gap-3 border-b bg-sidebar px-4 py-3 text-sidebar-foreground">
            <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15"><Image src="/northstar-robot.png" alt="" fill sizes="40px" className="object-contain" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">Northstar AI</h2>
              <p className="text-[11px] opacity-75">Workspace guidance</p>
            </div>
            <button type="button" onClick={() => { setMessages([]); setError(''); }} aria-label="Clear chat" title="Clear chat" className="rounded-md p-1.5 hover:bg-white/15"><RotateCcw className="size-4" /></button>
            <button type="button" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} aria-label="Close assistant" className="rounded-md p-1.5 hover:bg-white/15"><X className="size-4" /></button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Ask how to use the ERP. I can guide you through setup and daily work. I cannot change records or see live balances.</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS[props.scope].map((question) => (
                    <button type="button" key={question} onClick={() => send(question)} className="rounded-lg border bg-muted/40 px-2.5 py-1.5 text-left text-xs hover:border-primary hover:bg-primary-soft/50">{question}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message, index) => (
              <div key={index} className={`max-w-[92%] rounded-xl px-3 py-2 text-sm leading-relaxed ${message.role === 'user' ? 'ml-auto bg-primary text-primary-foreground' : 'border bg-muted/40 text-foreground'}`}>
                <div className="whitespace-pre-wrap">{message.content}</div>
                {message.role === 'assistant' && <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(message.content); setCopied(index); } catch { setError('Clipboard access is unavailable in this browser.'); } }} className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary" aria-label="Copy assistant response">{copied === index ? <Check className="size-3" /> : <Copy className="size-3" />}{copied === index ? 'Copied' : 'Copy'}</button>}
              </div>
            ))}
            {busy && <p className="text-xs text-muted-foreground">Assistant is thinking…</p>}
            <div ref={bottom} />
          </div>

          {error && <p role="alert" className="mx-4 mb-2 text-xs text-destructive">{error}</p>}
          <div className="border-t p-3">
            <form onSubmit={(event) => { event.preventDefault(); send(); }} className="flex gap-2">
              <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} maxLength={700} disabled={busy} placeholder="Ask about this ERP…" aria-label="Message the ERP assistant" className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30" />
              <button type="submit" disabled={busy || input.trim().length < 2} aria-label="Send message" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-4" /></button>
            </form>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">Questions and limited setup context go to Groq. Do not enter passwords or private IDs. Verify guidance before posting.</p>
          </div>
        </section>
      )}
      <button ref={launcherRef} type="button" onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close Northstar AI' : 'Open Northstar AI'} aria-controls="northstar-ai-dialog" aria-expanded={open} className="group relative ml-auto block size-[60px] rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:scale-105 sm:size-[76px]">
        <span className="northstar-robot-float relative block size-full"><Image src="/northstar-robot.png" alt="" fill sizes="(max-width: 639px) 60px, 76px" priority className="object-contain [filter:drop-shadow(0_10px_13px_rgba(15,23,42,0.28))]" /></span>
        <span role="tooltip" className="pointer-events-none absolute right-[calc(100%+0.75rem)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg border bg-card/95 px-3 py-2 text-xs font-semibold text-foreground opacity-0 shadow-lg backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Ask Northstar AI</span>
      </button>
    </div>
  );
}
