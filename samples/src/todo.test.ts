// Sample tests for the todo module. These are illustrative content for a
// "second column" tab — they are not run by the extension's own test suite.

import * as assert from 'node:assert';
import { TodoList } from './todo';

const list = new TodoList();
const first = list.add('Write docs');
list.add('Ship release');

assert.strictEqual(list.remaining().length, 2);

list.complete(first.id);
assert.strictEqual(list.remaining().length, 1);
assert.strictEqual(list.render(), '[x] Write docs\n[ ] Ship release');

console.log('All sample todo tests passed.');
