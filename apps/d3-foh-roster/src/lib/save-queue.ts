export class SaveQueue {
  private jobs: Array<() => Promise<unknown>> = [];
  private running?: Promise<boolean>;
  failed = false;
  get size() {
    return this.jobs.length;
  }
  push(job: () => Promise<unknown>) {
    this.jobs.push(job);
  }
  async drain(): Promise<boolean> {
    while (this.jobs.length) {
      if (this.failed) return false;
      if (!this.running)
        this.running = Promise.resolve()
          .then(this.jobs[0])
          .then(
            () => {
              this.jobs.shift();
              return true;
            },
            () => {
              this.failed = true;
              return false;
            },
          )
          .finally(() => {
            this.running = undefined;
          });
      if (!(await this.running)) return false;
    }
    return true;
  }
  retry() {
    this.failed = false;
    return this.drain();
  }
}
