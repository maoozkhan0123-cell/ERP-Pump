'use client';
import * as React from 'react';
import { Calculator, Delete, X } from 'lucide-react';
import { D, fmtMoney } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/input';
import { cn } from '@/lib/utils';

function evalSafe(expr: string): string {
  const cleaned = expr.replace(/[^0-9+\-*/.() ]/g, '').trim();
  if (!cleaned) return '0';
  try {
    // Simple safe recursive-descent arithmetic evaluator (no eval / Function)
    const tokens = cleaned.match(/\d+(\.\d+)?|[+\-*/()]/g);
    if (!tokens) return '0';
    let pos = 0;
    const parseExpr = (): number => {
      let left = parseTerm();
      while (tokens[pos] === '+' || tokens[pos] === '-') {
        const op = tokens[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const parseTerm = (): number => {
      let left = parseFactor();
      while (tokens[pos] === '*' || tokens[pos] === '/') {
        const op = tokens[pos++];
        const right = parseFactor();
        left = op === '*' ? left * right : (right === 0 ? NaN : left / right);
      }
      return left;
    };
    const parseFactor = (): number => {
      const t = tokens[pos++];
      if (t === '(') {
        const val = parseExpr();
        pos++; // ')'
        return val;
      }
      if (t === '-') return -parseFactor();
      return Number(t);
    };
    const result = parseExpr();
    if (!Number.isFinite(result)) return 'Error';
    return D(result).toDecimalPlaces(4).toString();
  } catch {
    return 'Error';
  }
}

export function QuickCalculatorButton() {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<'bill' | 'calc'>('bill');

  // Auto Bill Calculator state
  const [qty, setQty] = React.useState('');
  const [rate, setRate] = React.useState('');
  const [discPct, setDiscPct] = React.useState('');
  const [paid, setPaid] = React.useState('');

  // Standard calculator state
  const [expr, setExpr] = React.useState('');
  const [history, setHistory] = React.useState<{ expr: string; res: string }[]>([]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const gross = D(qty || 0).times(D(rate || 0));
  const discAmt = gross.times(D(discPct || 0)).div(100);
  const net = gross.minus(discAmt);
  const paidDec = D(paid || 0);
  const diff = paidDec.minus(net); // +ve = change back, -ve = due remaining

  const pushKey = (k: string) => setExpr((e) => e + k);
  const solve = () => {
    if (!expr.trim()) return;
    const res = evalSafe(expr);
    if (res !== 'Error') setHistory((h) => [{ expr, res }, ...h.slice(0, 4)]);
    setExpr(res === 'Error' ? '' : res);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        title="Quick Calculator (Alt+C)"
        className="gap-1.5"
      >
        <Calculator className="size-4 text-primary" />
        <span className="hidden lg:inline">Calculator</span>
      </Button>

      {open && (
        <div className="fixed bottom-4 right-4 z-50 w-80 overflow-hidden rounded-2xl border bg-card shadow-2xl">
          <div className="flex items-center justify-between border-b bg-muted/50 px-4 py-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Calculator className="size-4 text-primary" /> Auto Calculator
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close calculator"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 border-b text-xs font-medium">
            <button
              type="button"
              onClick={() => setTab('bill')}
              className={cn('py-2 transition', tab === 'bill' ? 'border-b-2 border-primary bg-primary/5 text-primary' : 'text-muted-foreground')}
            >
              Qty × Rate
            </button>
            <button
              type="button"
              onClick={() => setTab('calc')}
              className={cn('py-2 transition', tab === 'calc' ? 'border-b-2 border-primary bg-primary/5 text-primary' : 'text-muted-foreground')}
            >
              Standard
            </button>
          </div>

          {tab === 'bill' ? (
            <div className="space-y-3 p-4">
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Quantity">
                  <Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" autoFocus />
                </Field>
                <Field label="Rate (PKR)">
                  <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="0.00" />
                </Field>
                <Field label="Discount (%)">
                  <Input inputMode="decimal" value={discPct} onChange={(e) => setDiscPct(e.target.value)} placeholder="0" />
                </Field>
                <Field label="Paid / Received">
                  <Input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0.00" />
                </Field>
              </div>
              <div className="space-y-1.5 rounded-xl bg-muted/60 p-3 text-sm">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Gross Amount</span>
                  <span className="tabular-nums">{fmtMoney(gross.toFixed(2))}</span>
                </div>
                {discAmt.gt(0) && (
                  <div className="flex justify-between text-xs text-amber-600">
                    <span>Discount ({discPct}%)</span>
                    <span className="tabular-nums">− {fmtMoney(discAmt.toFixed(2))}</span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-1.5 text-base font-bold">
                  <span>Net Total</span>
                  <span className="tabular-nums text-primary">Rs {fmtMoney(net.toFixed(2))}</span>
                </div>
                {paidDec.gt(0) && (
                  <div className={cn('flex justify-between text-xs font-semibold', diff.gte(0) ? 'text-emerald-600' : 'text-destructive')}>
                    <span>{diff.gte(0) ? 'Return / Change' : 'Balance Due'}</span>
                    <span className="tabular-nums">Rs {fmtMoney(diff.abs().toFixed(2))}</span>
                  </div>
                )}
              </div>
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => { setQty(''); setRate(''); setDiscPct(''); setPaid(''); }}>
                Clear
              </Button>
            </div>
          ) : (
            <div className="space-y-2.5 p-3">
              <div className="rounded-xl bg-muted/70 px-3 py-2 text-right">
                <div className="truncate text-[11px] text-muted-foreground">{expr || '0'}</div>
                <div className="text-xl font-bold tabular-nums">{expr ? evalSafe(expr) : '0'}</div>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {['C', '(', ')', '/','7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', 'DEL', '='].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      if (k === 'C') setExpr('');
                      else if (k === 'DEL') setExpr((e) => e.slice(0, -1));
                      else if (k === '=') solve();
                      else pushKey(k);
                    }}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-lg border text-sm font-semibold transition hover:bg-muted',
                      k === '=' && 'bg-primary text-primary-foreground hover:bg-primary/90',
                      ['/', '*', '-', '+'].includes(k) && 'bg-primary/10 text-primary',
                      k === 'C' && 'text-destructive',
                    )}
                  >
                    {k === 'DEL' ? <Delete className="size-4" /> : k}
                  </button>
                ))}
              </div>
              {history.length > 0 && (
                <div className="max-h-20 space-y-0.5 overflow-y-auto border-t pt-1.5 text-[11px] text-muted-foreground">
                  {history.map((h, i) => (
                    <button key={i} type="button" onClick={() => setExpr(h.res)} className="flex w-full justify-between rounded px-1 hover:bg-muted">
                      <span className="truncate">{h.expr}</span>
                      <span className="font-semibold tabular-nums text-foreground">= {h.res}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
