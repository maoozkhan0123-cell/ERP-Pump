import test from 'node:test';
import assert from 'node:assert/strict';
import { meterSales, reconcile } from '../src/index.mjs';

test('worked example preserves physical test issue once', () => {
  const result = reconcile({
    opening: '10000', verifiedReceipts: '4000', netDispenserSales: '3000',
    approvedTestsOut: '20', physicalClosing: '10950', warningLiters: '25'
  });
  assert.deepEqual(result, {
    ruleVersion: 'wet-stock/1', bookClosing: '10980.000', physicalClosing: '10950.000',
    varianceLiters: '-30.000', throughputLiters: '3020.000',
    variancePercent: '-0.9934', needsReview: true
  });
});

test('meter sales removes approved non-sale movements once', () => {
  assert.deepEqual(meterSales({ opening: '1200', closing: '1300', approvedTests: '5', approvedNonSale: '2' }), {
    grossLiters: '100.000', netSaleLiters: '93.000'
  });
});

test('rollover requires approval and valid modulus', () => {
  assert.throws(() => meterSales({ opening: '9995', closing: '5' }), /approved rollover/);
  assert.deepEqual(meterSales({ opening: '9995', closing: '5', rolloverModulus: '10000', rolloverApproved: true }), {
    grossLiters: '10.000', netSaleLiters: '10.000'
  });
});

test('zero throughput has no percentage and still checks liters', () => {
  const result = reconcile({ opening: '100', physicalClosing: '99', warningLiters: '0.5', warningPercent: '1' });
  assert.equal(result.variancePercent, null);
  assert.equal(result.needsReview, true);
});

test('percent threshold compares unrounded exact values', () => {
  const result = reconcile({ opening: '100', netDispenserSales: '10', physicalClosing: '89.999', warningPercent: '0.0099' });
  assert.equal(result.variancePercent, '-0.0100');
  assert.equal(result.needsReview, true);
});

test('missing closing or unknown test disposition blocks calculation', () => {
  assert.throws(() => reconcile({ opening: '100' }), /physicalClosing/);
  assert.throws(() => reconcile({ opening: '100', physicalClosing: '100', hasUnknownTestDisposition: true }), /unclassified/);
});

test('binary floating point and negative input are rejected', () => {
  assert.throws(() => reconcile({ opening: 0.1, physicalClosing: '0' }), /decimal string/);
  assert.throws(() => reconcile({ opening: '-1', physicalClosing: '0' }), /decimal string/);
});
