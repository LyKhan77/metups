import { ChunkUploader } from "@/lib/chunkUploader";

const blob = (s = "x") => new Blob([s]);

function failTimesThenOk(times: number, err: unknown = new Error("jaringan putus")) {
  let n = 0;
  return vi.fn(async () => {
    if (n++ < times) throw err;
  });
}

test("retries failed chunk then succeeds", async () => {
  const put = failTimesThenOk(2);
  const u = new ChunkUploader(1, put, { retries: 3, backoffMs: 0 });
  u.enqueue(0, blob());
  await u.flush();
  expect(put).toHaveBeenCalledTimes(3);
  expect(u.pending()).toBe(0);
});

test("flush rejects after retries are exhausted and keeps the chunk", async () => {
  const put = failTimesThenOk(99);
  const u = new ChunkUploader(1, put, { retries: 2, backoffMs: 0 });
  u.enqueue(0, blob());
  await expect(u.flush()).rejects.toThrow("jaringan putus");
  expect(put).toHaveBeenCalledTimes(3); // 1 percobaan + 2 ulang
  expect(u.pending()).toBe(1);
});

test("a later flush retries the chunk that failed and then succeeds", async () => {
  const put = failTimesThenOk(3);
  const u = new ChunkUploader(1, put, { retries: 2, backoffMs: 0 });
  u.enqueue(0, blob());
  await expect(u.flush()).rejects.toThrow();
  await u.flush();
  expect(u.pending()).toBe(0);
});

test("flush resolves immediately when nothing is queued", async () => {
  await expect(new ChunkUploader(1, vi.fn(), { backoffMs: 0 }).flush()).resolves.toBeUndefined();
});

test("flush waits for chunks that are still uploading", async () => {
  let release!: () => void;
  const put = vi.fn(() => new Promise<void>((res) => (release = res)));
  const u = new ChunkUploader(1, put, { backoffMs: 0 });
  u.enqueue(0, blob());
  let done = false;
  const f = u.flush().then(() => (done = true));
  await Promise.resolve();
  expect(done).toBe(false);
  release();
  await f;
  expect(done).toBe(true);
});

test("no duplicate chunk numbers are sent", async () => {
  const put = vi.fn(async () => {});
  const u = new ChunkUploader(1, put, { backoffMs: 0 });
  u.enqueue(0, blob("a"));
  u.enqueue(0, blob("b"));
  await u.flush();
  u.enqueue(0, blob("c")); // sudah terkirim
  await u.flush();
  expect(put).toHaveBeenCalledTimes(1);
});

test("chunks are sent one at a time, in the order they were enqueued", async () => {
  const order: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const put = vi.fn(async (n: number) => {
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    await new Promise((r) => setTimeout(r, 1));
    order.push(n);
    inFlight--;
  });
  const u = new ChunkUploader(1, put, { backoffMs: 0 });
  [0, 1, 2, 3].forEach((n) => u.enqueue(n, blob()));
  await u.flush();
  expect(order).toEqual([0, 1, 2, 3]);
  expect(maxInFlight).toBe(1);
});

test("a chunk enqueued while another is uploading is picked up by the same flush", async () => {
  const sent: number[] = [];
  const u = new ChunkUploader(1, async (n) => void (await Promise.resolve(), sent.push(n)), { backoffMs: 0 });
  u.enqueue(0, blob());
  const f = u.flush();
  u.enqueue(1, blob());
  await f;
  expect(sent).toEqual([0, 1]);
});

test("a permanent error is not retried", async () => {
  const put = failTimesThenOk(99, Object.assign(new Error("ditolak"), { status: 409 }));
  const u = new ChunkUploader(1, put, { retries: 5, backoffMs: 0, shouldRetry: (e) => (e as { status?: number }).status !== 409 });
  u.enqueue(0, blob());
  await expect(u.flush()).rejects.toThrow("ditolak");
  expect(put).toHaveBeenCalledTimes(1);
});

test("after a failure new chunks wait instead of hammering the server; flush resumes everything", async () => {
  let up = false;
  const put = vi.fn(async () => {
    if (!up) throw new Error("mati");
  });
  const u = new ChunkUploader(1, put, { retries: 0, backoffMs: 0 });
  u.enqueue(0, blob());
  await expect(u.flush()).rejects.toThrow();
  const callsAfterFailure = put.mock.calls.length;
  u.enqueue(1, blob());
  u.enqueue(2, blob());
  await new Promise((r) => setTimeout(r, 5));
  expect(put.mock.calls.length).toBe(callsAfterFailure);
  expect(u.pending()).toBe(3);
  up = true;
  await u.flush();
  expect(u.pending()).toBe(0);
});

test("the failed state is reported so the UI can say so", async () => {
  const states: string[] = [];
  const u = new ChunkUploader(1, failTimesThenOk(99), { retries: 0, backoffMs: 0, onChange: (s) => states.push(`${s.pending}${s.failed ? "!" : ""}`) });
  u.enqueue(0, blob());
  await expect(u.flush()).rejects.toThrow();
  expect(states.at(-1)).toBe("1!");
});

test("backoff grows between attempts", async () => {
  vi.useFakeTimers();
  const put = failTimesThenOk(99);
  const u = new ChunkUploader(1, put, { retries: 2, backoffMs: 100 });
  u.enqueue(0, blob());
  const f = u.flush().catch(() => {});
  await vi.advanceTimersByTimeAsync(0);
  expect(put).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(100);
  expect(put).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(150);
  expect(put).toHaveBeenCalledTimes(2); // jeda kedua 200 ms
  await vi.advanceTimersByTimeAsync(60);
  expect(put).toHaveBeenCalledTimes(3);
  await f;
  vi.useRealTimers();
});

// Potongan terakhir bisa masuk persis saat loop kirim berakhir (pengguna menekan selesai tepat ketika potongan sebelumnya rampung):
// antrean sudah kosong tetapi `running` belum dibersihkan. Jendelanya hanya beberapa microtask, jadi disapu dengan kedalaman 0..39.
// Potongan kedua sengaja tertahan (jaringan lambat) agar terlihat bila flush selesai terlalu cepat.
test.each(Array.from({ length: 40 }, (_, depth) => [depth]))("flush waits for a chunk that arrives %i microtasks after the previous one is acknowledged", async (depth) => {
  const sent: number[] = [];
  let release0!: () => void;
  let release1: (() => void) | undefined;
  const uploader = new ChunkUploader(1, async (n) => {
    sent.push(n);
    await new Promise<void>((resolve) => (n === 0 ? (release0 = resolve) : (release1 = resolve)));
  });
  const hop = (d: number, fn: () => void) => (d === 0 ? fn() : queueMicrotask(() => hop(d - 1, fn)));
  uploader.enqueue(0, blob("a"));
  let outcome: Promise<string> = Promise.resolve("belum dipanggil");
  release0();
  hop(depth, () => {
    uploader.enqueue(1, blob("b"));
    outcome = uploader.flush().then(
      () => "ok",
      (e: Error) => e.message,
    );
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 0)); // bila flush selesai terlalu cepat, hasilnya sudah ada di sini
  release1?.();
  expect(await outcome).toBe("ok");
  expect(sent).toEqual([0, 1]);
  expect(uploader.pending()).toBe(0);
});
