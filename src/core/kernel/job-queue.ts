export interface JobQueue {
  readonly wake: () => void;
  readonly enqueue: (jobIds: ReadonlyArray<number>, delayMs: number) => Promise<void>;
}
