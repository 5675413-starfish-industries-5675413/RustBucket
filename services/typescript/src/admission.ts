export class Budget {
  count = 0;
  bytes = 0;
  constructor(
    readonly maxCount: number,
    readonly maxBytes = Number.MAX_SAFE_INTEGER,
  ) {}
  acquire(bytes = 0): (() => void) | undefined {
    if (!Number.isSafeInteger(bytes) || bytes < 0)
      throw new Error("Invalid byte charge");
    if (this.count >= this.maxCount || bytes > this.maxBytes - this.bytes)
      return;
    this.count++;
    this.bytes += bytes;
    let released = false;
    return () => {
      if (released) throw new Error("Double permit release");
      released = true;
      this.count--;
      this.bytes -= bytes;
    };
  }
}
