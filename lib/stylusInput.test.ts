import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePointerInput, shouldAllowAnnotationPointer } from './stylusInput';

test('shouldAllowAnnotationPointer allows pen and mouse while blocking touch in stylusOnly mode', () => {
  assert.equal(shouldAllowAnnotationPointer('pen', true), true);
  assert.equal(shouldAllowAnnotationPointer('mouse', true), true);
  assert.equal(shouldAllowAnnotationPointer('touch', true), false);
  assert.equal(shouldAllowAnnotationPointer('TOUCH', true), false);
  assert.equal(shouldAllowAnnotationPointer('', true), true);
});

test('shouldAllowAnnotationPointer allows all pointer types when stylusOnly is disabled', () => {
  assert.equal(shouldAllowAnnotationPointer('pen', false), true);
  assert.equal(shouldAllowAnnotationPointer('mouse', false), true);
  assert.equal(shouldAllowAnnotationPointer('touch', false), true);
  assert.equal(shouldAllowAnnotationPointer('touch', undefined), true);
});

test('evaluatePointerInput leaves mouse untouched and routes finger touch to pan in stylusOnly mode', () => {
  assert.deepEqual(evaluatePointerInput('mouse', true, false), {
    allowAnnotate: true,
    shouldTouchPan: false,
  });
  assert.deepEqual(evaluatePointerInput('pen', true, false), {
    allowAnnotate: true,
    shouldTouchPan: false,
  });
  assert.deepEqual(evaluatePointerInput('touch', true, false), {
    allowAnnotate: false,
    shouldTouchPan: true,
  });
  assert.deepEqual(evaluatePointerInput('touch', false, false), {
    allowAnnotate: true,
    shouldTouchPan: false,
  });
  assert.deepEqual(evaluatePointerInput('pen', true, true), {
    allowAnnotate: false,
    shouldTouchPan: true,
  });
});
