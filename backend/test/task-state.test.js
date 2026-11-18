import test from 'node:test'; import assert from 'node:assert/strict'; import { assertTransition, effectiveStatus } from '../src/lib/task-state.js';
test('allows pending to in progress', () => assert.doesNotThrow(() => assertTransition('PENDING','IN_PROGRESS')));
test('rejects completed transition', () => assert.throws(() => assertTransition('COMPLETED','PENDING'), { code: 'INVALID_TASK_TRANSITION' }));
test('computes overdue without overwriting stored state', () => assert.equal(effectiveStatus({status:'PENDING',due_at:'2020-01-01T00:00:00.000Z'},new Date('2021-01-01Z')),'OVERDUE'));
