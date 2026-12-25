import { afterEach } from 'vitest';

// happy-dom keeps every document that was searched with querySelectorAll
// alive through WeakRefs, which the engine only lets go of when the event loop
// turns. Tests that never wait for a timer or I/O therefore pile up all the
// DEXPI models they parse (about 3 GB in the larger suites), until a garbage
// collection takes longer than a test may run. One turn after each test
// releases them.
afterEach(() => new Promise<void>(resolve => setTimeout(resolve)));
