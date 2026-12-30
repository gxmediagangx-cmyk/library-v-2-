import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyOutboxTombstones,
  coalesceOutboxEntry,
  createOutboxEntry,
  makeOutboxKey,
  sortOutboxForReplay,
} from './syncOutbox.ts';

test('makeOutboxKey isolates entries by owner, entity, and id', () => {
  assert.equal(makeOutboxKey('u1', 'book', 'b1'), 'u1:book:b1');
  assert.notEqual(
    makeOutboxKey('u1', 'book', 'b1'),
    makeOutboxKey('u2', 'book', 'b1')
  );
  assert.notEqual(
    makeOutboxKey('u1', 'book', 'b1'),
    makeOutboxKey('u1', 'page', 'b1')
  );
});

test('coalesceOutboxEntry lets newer delete override older upsert and newer upsert clear tombstone', () => {
  const upsertOld = createOutboxEntry({
    ownerId: 'u1',
    entity: 'book',
    entityId: 'b1',
    op: 'upsert',
    updatedAt: 100,
  });
  const deleteNew = createOutboxEntry({
    ownerId: 'u1',
    entity: 'book',
    entityId: 'b1',
    op: 'delete',
    updatedAt: 200,
  });
  const coalescedDelete = coalesceOutboxEntry(upsertOld, deleteNew);
  assert.equal(coalescedDelete.op, 'delete');
  assert.equal(coalescedDelete.updatedAt, 200);
  assert.equal(coalescedDelete.attempts, 0);

  // Stale upsert arriving out of order must NOT wipe a newer delete tombstone
  const staleUpsert = createOutboxEntry({
    ownerId: 'u1',
    entity: 'book',
    entityId: 'b1',
    op: 'upsert',
    updatedAt: 150,
  });
  assert.equal(coalesceOutboxEntry(coalescedDelete, staleUpsert).op, 'delete');

  // Restoring from trash creates a newer upsert that clears the tombstone
  const restoreUpsert = createOutboxEntry({
    ownerId: 'u1',
    entity: 'book',
    entityId: 'b1',
    op: 'upsert',
    updatedAt: 300,
  });
  const restored = coalesceOutboxEntry(coalescedDelete, restoreUpsert);
  assert.equal(restored.op, 'upsert');
  assert.equal(restored.updatedAt, 300);
});

test('applyOutboxTombstones prevents deleted items from resurrecting during remote pull', () => {
  const remoteBooks = [
    { id: 'b1', title: 'Keep me' },
    { id: 'b2', title: 'Deleted offline' },
    { id: 'b3', title: 'Also keep' },
  ];
  const entries = [
    createOutboxEntry({ ownerId: 'u1', entity: 'book', entityId: 'b2', op: 'delete', updatedAt: 50 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'subject', entityId: 'b1', op: 'delete', updatedAt: 50 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'book', entityId: 'b3', op: 'upsert', updatedAt: 50 }),
  ];

  const filtered = applyOutboxTombstones(remoteBooks, 'book', entries);
  assert.deepEqual(
    filtered.map((b) => b.id),
    ['b1', 'b3']
  );
});

test('sortOutboxForReplay replays upserts top-down and deletes bottom-up', () => {
  const entries = [
    createOutboxEntry({ ownerId: 'u1', entity: 'sheet', entityId: 'sh1', op: 'upsert', updatedAt: 10 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'subject', entityId: 's1', op: 'delete', updatedAt: 5 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'book', entityId: 'b1', op: 'upsert', updatedAt: 20 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'subject', entityId: 's2', op: 'upsert', updatedAt: 30 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'page', entityId: 'p1', op: 'delete', updatedAt: 12 }),
    createOutboxEntry({ ownerId: 'u1', entity: 'sheet', entityId: 'sh2', op: 'delete', updatedAt: 14 }),
  ];

  const ordered = sortOutboxForReplay(entries);
  assert.deepEqual(
    ordered.map((e) => `${e.op}:${e.entity}:${e.entityId}`),
    [
      'upsert:subject:s2',
      'upsert:book:b1',
      'upsert:sheet:sh1',
      'delete:sheet:sh2',
      'delete:page:p1',
      'delete:subject:s1',
    ]
  );
});
