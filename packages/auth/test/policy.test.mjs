import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize } from '../src/policy.mjs';

const tenantId = 'tenant-a';
const branchId = 'branch-1';
const actor = {
  id: 'manager-1', tenantId,
  branchGrants: [{ branchId, roleCode: 'BRANCH_MANAGER', validFrom: '2026-01-01T00:00:00Z', validTo: null }]
};
const at = new Date('2026-12-11T12:00:00Z');

test('assigned manager can calculate for own branch', () => {
  assert.deepEqual(authorize({ actor, tenantId, branchId, action: 'reconciliation.calculate', at }), { allowed: true, reason: null });
});

test('cross-tenant and cross-branch access are denied', () => {
  assert.equal(authorize({ actor, tenantId: 'tenant-b', branchId, action: 'operations.read', at }).reason, 'scope');
  assert.equal(authorize({ actor, tenantId, branchId: 'branch-2', action: 'operations.read', at }).reason, 'permission');
  assert.equal(authorize({ actor, tenantId, branchId, action: 'operations.read', record: { tenantId, branchId: 'branch-2', status: 'OPEN' }, at }).reason, 'scope');
});

test('material adjustment creator cannot approve it', () => {
  const record = { tenantId, branchId, status: 'NEEDS_REVIEW', risk: 'MATERIAL', createdById: actor.id };
  assert.equal(authorize({ actor, tenantId, branchId, action: 'reconciliation.approve', record, at }).reason, 'self_approval');
});

test('expired assignment and locked mutation are denied', () => {
  const expired = { ...actor, branchGrants: [{ branchId, roleCode: 'BRANCH_MANAGER', validFrom: '2026-01-01T00:00:00Z', validTo: '2026-12-01T00:00:00Z' }] };
  assert.equal(authorize({ actor: expired, tenantId, branchId, action: 'shift.close', at }).reason, 'permission');
  assert.equal(authorize({ actor, tenantId, branchId, action: 'reading.write', record: { tenantId, branchId, status: 'LOCKED' }, at }).reason, 'immutable');
});
