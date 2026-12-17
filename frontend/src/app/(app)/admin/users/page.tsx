'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { KeyRound, Pencil, Plus, UserX } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe, useStationRef } from '@/lib/auth';
import { PERMISSION_ACTIONS, PERMISSION_MODULES, OPERATOR_MODULES } from '@/lib/nav';
import { asArray } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { DataTable } from '@/components/data-table';
import { EmptyState, PageHeader } from '@/components/common';
import { ConfigForm } from '@/components/config-form';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Checkbox, CheckboxField } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm';

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: string;
  active: boolean;
  stations: { stationId: string; permissions: Record<string, string[]> | null }[];
}
interface StationRow {
  id: string;
  code: string;
  name: string;
}

const ROLE_DEFAULT: Record<string, string[]> = { ADMIN: [...PERMISSION_ACTIONS], MANAGER: [...PERMISSION_ACTIONS], ACCOUNTANT: ['view', 'add', 'edit', 'print'], OPERATOR: ['view', 'add'] };

function PermDialog({ user, stations, onClose }: { user: UserRow; stations: StationRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const userStations = stations.filter((s) => user.stations.some((us) => us.stationId === s.id));
  const [sid, setSid] = React.useState(userStations[0]?.id ?? '');
  const current = user.stations.find((s) => s.stationId === sid)?.permissions ?? null;
  const [perms, setPerms] = React.useState<Record<string, string[]>>({});
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    const p: Record<string, string[]> = {};
    for (const m of PERMISSION_MODULES) {
      const allowedByRole = user.role !== 'OPERATOR' || OPERATOR_MODULES.has(m.key);
      p[m.key] = current?.[m.key] ?? (allowedByRole ? ROLE_DEFAULT[user.role] : []);
    }
    setPerms(p);
  }, [sid, current, user.role]);
  const toggle = (m: string, a: string) => setPerms((p) => ({ ...p, [m]: p[m]?.includes(a) ? p[m].filter((x) => x !== a) : [...(p[m] ?? []), a] }));
  const save = async () => {
    if (!sid) return;
    setBusy(true);
    try {
      await api.put(`/users/${user.id}/permissions/${sid}`, perms, { noStation: true });
      toast.success('Permissions saved');
      qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(save, true);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Permissions · ${user.name}`} description={user.role === 'ADMIN' ? 'Admins always have full access.' : 'Per-station, per-module permissions. Unticked = denied.'} size="lg">
        {userStations.length === 0 ? (
          <EmptyState title="User has no station access" description="Edit the user to grant station access first." />
        ) : (
          <>
            <Field label="Station" className="mb-3 w-64">
              <Select value={sid} onChange={(e) => setSid(e.target.value)}>
                {userStations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-1.5 text-left">Module</th>
                    {PERMISSION_ACTIONS.map((a) => (
                      <th key={a} className="px-3 py-1.5 text-center capitalize">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_MODULES.map((m) => {
                    const blocked = user.role === 'OPERATOR' && !OPERATOR_MODULES.has(m.key);
                    return (
                      <tr key={m.key} className="border-t">
                        <td className="px-3 py-1">
                          {m.label}
                          {blocked && <span className="ml-1 text-xs text-muted-foreground">(not for operators)</span>}
                        </td>
                        {PERMISSION_ACTIONS.map((a) => (
                          <td key={a} className="px-3 py-1 text-center">
                            <Checkbox disabled={blocked || user.role === 'ADMIN'} checked={!!perms[m.key]?.includes(a)} onCheckedChange={() => toggle(m.key, a)} />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={!sid || user.role === 'ADMIN'}>
            Save permissions
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function UsersPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const selectedStation = useStationRef();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserRow[]>('/users', undefined, { noStation: true }), select: (r) => asArray<UserRow>(r) });
  const stations = useQuery({ queryKey: ['stations-mine'], queryFn: () => api.get<StationRow[]>('/stations', undefined, { noStation: true }), select: (r) => asArray<StationRow>(r) });
  const [edit, setEdit] = React.useState<{ row: UserRow | null } | null>(null);
  const [perm, setPerm] = React.useState<UserRow | null>(null);
  const [deact, setDeact] = React.useState<UserRow | null>(null);
  const [stationIds, setStationIds] = React.useState<string[]>([]);
  const stName = (id: string) => stations.data?.find((s) => s.id === id)?.name ?? id.slice(0, 8);

  const cols: ColumnDef<UserRow, any>[] = [
    { header: 'Username', accessorKey: 'username', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
    { header: 'Name', accessorKey: 'name' },
    { header: 'Role', accessorKey: 'role', cell: (c) => <Badge variant={c.getValue() === 'ADMIN' ? 'default' : 'secondary'}>{c.getValue()}</Badge> },
    { header: 'Stations', id: 'st', accessorFn: (r) => r.stations.map((s) => stName(s.stationId)).join(', ') },
    { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="destructive">Inactive</Badge>) },
    {
      id: 'a',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setPerm(row.original)}>
            <KeyRound /> Permissions
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            aria-label="Edit"
            onClick={() => {
              setStationIds(row.original.stations.map((s) => s.stationId));
              setEdit({ row: row.original });
            }}
          >
            <Pencil />
          </Button>
          {row.original.active && row.original.id !== me?.id && (
            <Button variant="ghost" size="iconSm" aria-label="Deactivate" onClick={() => setDeact(row.original)}>
              <UserX className="text-destructive" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Users & Permissions"
        description="Roles: Admin, Manager, Accountant, Operator (shift data entry only)."
        actions={
          <Button
            onClick={() => {
              setStationIds(selectedStation ? [selectedStation.id] : []);
              setEdit({ row: null });
            }}
          >
            <Plus /> New user
          </Button>
        }
      />
      <Card>
        <DataTable columns={cols} data={users.data} loading={users.isLoading} emptyTitle="No users" />
      </Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.row ? `Edit ${edit.row.username}` : 'New user'} size="md">
            <ConfigForm
              fields={[
                { name: 'username', label: 'Username', required: true },
                { name: 'name', label: 'Full name', required: true },
                { name: 'password', label: edit.row ? 'New password (leave blank to keep)' : 'Password', type: 'password', required: !edit.row, hint: 'Minimum 6 characters' },
                { name: 'role', label: 'Role', type: 'select', required: true, options: ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR'].map((r) => ({ value: r, label: r })) },
                { name: 'active', label: 'Active', type: 'checkbox' },
              ]}
              defaultValues={{ username: edit.row?.username ?? '', name: edit.row?.name ?? '', password: '', role: edit.row?.role ?? 'OPERATOR', active: edit.row?.active ?? true }}
              onCancel={() => setEdit(null)}
              onSubmit={async (v) => {
                if (!stationIds.length) { toast.error('Select at least one station for this login ID'); return; }
                const body: any = { ...v, stationIds };
                if (!body.password) delete body.password;
                if (edit.row) await api.put(`/users/${edit.row.id}`, body, { noStation: true });
                else await api.post('/users', body, { noStation: true });
                toast.success('User saved');
                qc.invalidateQueries({ queryKey: ['users'] });
                setEdit(null);
              }}
            >
              {() => (
                <Field label="Station access" className="mt-3">
                  <div className="grid gap-1.5 rounded-md border p-2 sm:grid-cols-2">
                    {stations.data?.map((s) => (
                      <CheckboxField
                        key={s.id}
                        label={`${s.name} (${s.code})`}
                        checked={stationIds.includes(s.id)}
                        onChange={(on) => setStationIds(on ? [...stationIds, s.id] : stationIds.filter((x) => x !== s.id))}
                      />
                    ))}
                  </div>
                </Field>
              )}
            </ConfigForm>
          </DialogContent>
        )}
      </Dialog>
      {perm && <PermDialog user={perm} stations={stations.data ?? []} onClose={() => setPerm(null)} />}
      <ConfirmDialog
        open={!!deact}
        onOpenChange={(o) => !o && setDeact(null)}
        title={`Deactivate ${deact?.username}?`}
        description="The user is logged out everywhere and can no longer sign in."
        confirmLabel="Deactivate"
        onConfirm={async () => {
          await api.del(`/users/${deact!.id}`, undefined, { noStation: true });
          toast.success('User deactivated');
          qc.invalidateQueries({ queryKey: ['users'] });
        }}
      />
    </div>
  );
}
