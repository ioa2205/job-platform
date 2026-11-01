/** Stop queue polling after visitor activity ends; timers themselves produce no network traffic. */
export function createIdleWorkers(options: {
  idleMs: number;
  start: () => Promise<() => Promise<void>>;
  onIdle?: () => Promise<void>;
  onError: (error: unknown) => void;
}) {
  let wanted = false;
  let closed = false;
  let stop: (() => Promise<void>) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serial = Promise.resolve();

  // Serialize transitions, including activity arriving while an old batch is draining.
  // Requests only signal activity; they never wait for extraction, collection or draining.
  function reconcile() {
    const next = serial.then(async () => {
      if (wanted && !closed) {
        stop ??= await options.start();
      } else if (stop) {
        await stop();
        stop = undefined;
      } else {
        // A request can enqueue work and then fail before a successful response signals activity.
        // Dispose that producer-only queue too, without starting workers or paid collection.
        await options.onIdle?.();
      }
    });
    serial = next.catch(options.onError);
    return next;
  }

  function armTimer() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      wanted = false;
      void reconcile().catch(() => {});
    }, options.idleMs);
    timer.unref();
  }

  return {
    observe() {
      if (!closed && !wanted) armTimer();
    },
    touch() {
      if (closed) return;
      wanted = true;
      armTimer();
      void reconcile().catch(() => {});
    },
    async close() {
      closed = true;
      wanted = false;
      clearTimeout(timer);
      await reconcile();
    },
  };
}
