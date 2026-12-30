# Task GF-05: Task Priority Queue

Implement `src/queue.mjs` (pure ESM, zero dependencies) and tests in `tests/queue.test.mjs`.

## Requirements
- Export `createPriorityQueue()` returning `{ enqueue(value, priority = 0), dequeue(), peek(), size() }`.
- Higher numeric `priority` is dequeued first; equal priorities dequeue in FIFO order.
- `dequeue()` and `peek()` return `undefined` when empty.
- Keep edits strictly inside `src/queue.mjs` and `tests/queue.test.mjs`.
