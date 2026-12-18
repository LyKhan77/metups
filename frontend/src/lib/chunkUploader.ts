import { t } from "@/i18n/core";
export type UploaderState = { pending: number; failed: boolean };

type Options = {
  /** Percobaan ulang setelah yang pertama gagal (bawaan 5). */
  retries?: number;
  /** Jeda awal; berlipat dua tiap percobaan ulang (bawaan 1000 ms). */
  backoffMs?: number;
  /** Galat permanen (mis. 4xx) tak perlu dicoba ulang. */
  shouldRetry?: (error: unknown) => boolean;
  onChange?: (state: UploaderState) => void;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Antrean unggah potongan rekaman: satu per satu menurut urutan masuk, tiap potongan dicoba ulang dengan jeda
 * yang membesar, nomor yang sama tak pernah dikirim dua kali. Setelah satu potongan gagal total, pengiriman
 * berhenti (tak membombardir server) sampai `flush()` dipanggil lagi; potongan yang gagal tetap di antrean.
 */
export class ChunkUploader {
  private queue: { n: number; blob: Blob }[] = [];
  private seen = new Set<number>();
  private running: Promise<void> | null = null;
  private halted = false;
  private lastError: unknown = null;

  constructor(
    readonly meetingId: number,
    private readonly put: (n: number, blob: Blob) => Promise<void>,
    private readonly opts: Options = {},
  ) {}

  enqueue(n: number, blob: Blob): void {
    if (this.seen.has(n)) return;
    this.seen.add(n);
    this.queue.push({ n, blob });
    this.notify();
    if (!this.halted) void this.kick();
  }

  pending(): number {
    return this.queue.length;
  }

  /** Selesai hanya bila semua potongan terkirim; menolak (dengan galat terakhir) bila ada yang tetap gagal. */
  async flush(): Promise<void> {
    this.halted = false;
    this.lastError = null;
    this.notify();
    // Ulangi selama ada yang menunggu: potongan yang masuk persis saat loop berakhir dikirim oleh putaran `kick` berikutnya,
    // bukan oleh promise yang baru saja kita tunggu.
    do await this.kick();
    while (this.queue.length > 0 && !this.halted);
    if (this.queue.length > 0) throw this.lastError ?? new Error(t("uploader.chunk_unsent"));
  }

  private notify(): void {
    this.opts.onChange?.({ pending: this.queue.length, failed: this.halted });
  }

  private kick(): Promise<void> {
    if (!this.running) {
      this.running = this.drain().finally(() => {
        this.running = null;
        if (this.queue.length > 0 && !this.halted) void this.kick(); // potongan yang masuk persis saat loop berakhir
      });
    }
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const item = this.queue[0];
      try {
        await this.send(item.n, item.blob);
        this.queue.shift();
        this.notify();
      } catch (e) {
        this.lastError = e;
        this.halted = true;
        this.notify();
        return;
      }
    }
  }

  private async send(n: number, blob: Blob): Promise<void> {
    const retries = this.opts.retries ?? 5;
    const backoff = this.opts.backoffMs ?? 1000;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.put(n, blob);
      } catch (e) {
        if (attempt >= retries || (this.opts.shouldRetry && !this.opts.shouldRetry(e))) throw e;
        await sleep(backoff * 2 ** attempt);
      }
    }
  }
}
