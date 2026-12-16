import { db, transaction } from './db.mjs';
import { reconcile } from '../../packages/reconciliation/src/index.mjs';

if (db.prepare("SELECT 1 FROM shifts WHERE number = 'DEMO-20261210'").get()) {
  console.log('Demo operating day already present.');
  process.exit(0);
}

const petrolInput = {
  opening: '10000.000', verifiedReceipts: '4000.000', netDispenserSales: '2980.000',
  approvedTestsOut: '20.000', physicalClosing: '10970.000', warningLiters: '25', warningPercent: '1'
};
const dieselInput = {
  opening: '10000.000', verifiedReceipts: '0.000', netDispenserSales: '500.000',
  approvedTestsOut: '0.000', physicalClosing: '9500.000', warningLiters: '25', warningPercent: '1'
};

transaction(() => {
  db.prepare('INSERT INTO shifts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'demo-shift-1', 'central', 'DEMO-20261210', 'CLOSED', 'supervisor',
    '2026-12-10T01:00:00.000Z', '2026-12-10T09:00:00.000Z', '5000.00'
  );
  const meter = db.prepare('INSERT INTO meter_readings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  meter.run('demo-shift-1', 'central-n1', '1000.000', '4000.000', '0.000', '20.000', 'MANUAL', 'operator', '2026-12-10T09:00:00.000Z');
  meter.run('demo-shift-1', 'central-n2', '2000.000', '2500.000', '0.000', '0.000', 'MANUAL', 'operator', '2026-12-10T09:00:00.000Z');
  const tank = db.prepare('INSERT INTO tank_readings VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [tankId, opening, closing] of [
    ['central-petrol', '10000.000', '10970.000'], ['central-diesel', '10000.000', '9500.000']
  ]) {
    tank.run('demo-shift-1', tankId, 'OPENING', opening, 'MANUAL', 'operator', '2026-12-10T01:00:00.000Z');
    tank.run('demo-shift-1', tankId, 'CLOSING', closing, 'MANUAL', 'operator', '2026-12-10T09:00:00.000Z');
  }
  db.prepare('INSERT INTO receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'demo-receipt-1', 'demo-shift-1', 'central-petrol', 'OMC-41092', '4000.000', 'POSTED', 'supervisor', '2026-12-10T04:00:00.000Z'
  );
  db.prepare('INSERT INTO cash_counts VALUES (?, ?, ?, ?, ?, ?)').run(
    'demo-shift-1', '5000.00', '5000.00', null, 'supervisor', '2026-12-10T09:00:00.000Z'
  );
  const rec = db.prepare('INSERT INTO reconciliations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  rec.run('demo-rec-petrol', 'demo-shift-1', 'central-petrol', 1, 'NEEDS_REVIEW',
    JSON.stringify(petrolInput), JSON.stringify(reconcile(petrolInput)), 'supervisor', '2026-12-10T09:03:00.000Z', null, null);
  rec.run('demo-rec-diesel', 'demo-shift-1', 'central-diesel', 1, 'APPROVED',
    JSON.stringify(dieselInput), JSON.stringify(reconcile(dieselInput)), 'supervisor', '2026-12-10T09:03:00.000Z', 'manager', '2026-12-10T09:20:00.000Z');
  db.prepare('INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'demo-audit-open', 'central', 'supervisor', 'Shift', 'demo-shift-1', 'OPEN', '{"source":"DEMO_SEED"}', '2026-12-10T01:00:00.000Z'
  );
  db.prepare('INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'demo-audit-close', 'central', 'supervisor', 'Shift', 'demo-shift-1', 'CLOSED', '{"source":"DEMO_SEED"}', '2026-12-10T09:00:00.000Z'
  );
});
console.log('Seeded one complete demo shift with a 30 L petrol variance.');
