// Domain policy helper. The API must load grants from the database and enforce
// tenant/branch-scoped queries before using this helper.
const GRANTS = Object.freeze({
  OPERATOR: ['operations.read', 'reading.write', 'receipt.draft'],
  CASHIER: ['operations.read', 'sale.write', 'cash.count'],
  SUPERVISOR: ['station.write', 'inventory.write', 'treasury.write', 'operations.read', 'shift.open', 'shift.close', 'reading.write', 'receipt.post', 'sale.write', 'cash.count', 'reconciliation.calculate', 'reconciliation.investigate'],
  BRANCH_MANAGER: ['station.write', 'inventory.write', 'treasury.write', 'operations.read', 'shift.open', 'shift.close', 'reading.write', 'receipt.post', 'sale.write', 'cash.count', 'reconciliation.calculate', 'reconciliation.investigate', 'reconciliation.approve'],
  ACCOUNTANT: ['treasury.write', 'operations.read', 'accounting.preview'],
  CFO: ['treasury.write', 'operations.read', 'accounting.preview', 'reconciliation.approve'],
  TENANT_ADMIN: ['station.write', 'inventory.write', 'treasury.write', 'operations.read', 'shift.open', 'shift.close', 'reading.write', 'receipt.post', 'sale.write', 'cash.count', 'reconciliation.calculate', 'reconciliation.investigate', 'reconciliation.approve', 'accounting.preview', 'admin.roles'],
  AUDITOR: ['operations.read', 'accounting.preview']
});

export function authorize({ actor, tenantId, branchId, action, record = null, at = new Date() }) {
  if (!actor?.id || !tenantId || !branchId || !action || !(at instanceof Date) || Number.isNaN(at.getTime())) {
    return { allowed: false, reason: 'invalid_context' };
  }
  if (actor.tenantId !== tenantId || (record && (record.tenantId !== tenantId || record.branchId !== branchId))) {
    return { allowed: false, reason: 'scope' };
  }
  if (record && ['LOCKED', 'POSTED', 'REVERSED'].includes(record.status) && isMutation(action)) {
    return { allowed: false, reason: 'immutable' };
  }
  const grants = actor.branchGrants ?? [];
  const activeRoles = grants.filter((grant) =>
    grant.branchId === branchId &&
    new Date(grant.validFrom).getTime() <= at.getTime() &&
    (grant.validTo === null || grant.validTo === undefined || at.getTime() < new Date(grant.validTo).getTime())
  ).map((grant) => grant.roleCode);
  if (!activeRoles.some((role) => GRANTS[role]?.includes(action))) return { allowed: false, reason: 'permission' };
  if (action === 'reconciliation.approve' && record?.risk === 'MATERIAL' && record.createdById === actor.id) {
    return { allowed: false, reason: 'self_approval' };
  }
  return { allowed: true, reason: null };
}

function isMutation(action) {
  return !action.endsWith('.read') && action !== 'accounting.preview';
}
