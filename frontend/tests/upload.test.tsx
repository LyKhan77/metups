import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import UploadDrop from "@/components/UploadDrop";
import { setCsrfToken } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { FakeXhr } from "./helpers";

const audio = (name = "sinkron.m4a", bytes = 5 * 1024 * 1024, type = "audio/mp4") => new File([new Uint8Array(bytes)], name, { type });

beforeEach(() => {
  FakeXhr.instances = [];
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  setCsrfToken("tok");
});
afterEach(() => vi.unstubAllGlobals());

const input = () => document.querySelector<HTMLInputElement>("input[type=file]")!;

async function choose(file: File) {
  await userEvent.setup({ applyAccept: false }).upload(input(), file);
}

test("formatBytes uses an Indonesian decimal comma", () => {
  expect(formatBytes(0)).toBe("0 B");
  expect(formatBytes(1536)).toBe("1,5 KB");
  expect(formatBytes(5 * 1024 * 1024)).toBe("5,0 MB");
  expect(formatBytes(3 * 1024 ** 3)).toBe("3,0 GB");
});

test("idle state shows the drop zone, accepted types and a file button", () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  expect(screen.getByText(/Seret file rekaman ke sini/)).toBeInTheDocument();
  expect(screen.getByText(/mp3, wav, m4a, mp4, webm/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Pilih file" })).toBeEnabled();
});

test("the file button opens the hidden file input", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  const click = vi.spyOn(input(), "click");
  await userEvent.setup().click(screen.getByRole("button", { name: "Pilih file" }));
  expect(click).toHaveBeenCalled();
});

test("a chosen audio file is shown with name and size and waits for 'Mulai proses'", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio());
  expect(screen.getByText("sinkron.m4a")).toBeInTheDocument();
  expect(screen.getByText("5,0 MB")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Mulai proses" })).toBeEnabled();
  expect(FakeXhr.instances).toHaveLength(0);
});

test("a non-audio file is refused on the client with the supported list", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(new File(["halo"], "catatan.txt", { type: "text/plain" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/bukan audio yang didukung/i);
  expect(screen.queryByRole("button", { name: "Mulai proses" })).not.toBeInTheDocument();
});

test("an empty file is refused", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio("kosong.wav", 0, "audio/wav"));
  expect(screen.getByRole("alert")).toHaveTextContent(/kosong/i);
});

test("a file with an audio extension but no mime type is accepted (some browsers omit it)", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio("rekaman.mp3", 1000, ""));
  expect(screen.getByRole("button", { name: "Mulai proses" })).toBeEnabled();
});

test("starting uploads multipart to the meeting with credentials and csrf, and reports progress", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio());
  await userEvent.setup().click(screen.getByRole("button", { name: "Mulai proses" }));
  const x = FakeXhr.last;
  expect([x.method, x.url, x.withCredentials, x.headers["X-CSRF-Token"]]).toEqual(["POST", "/api/meetings/3/audio", true, "tok"]);
  expect((x.body as FormData).get("file")).toBeInstanceOf(File);
  act(() => x.progress(1024 * 1024, 4 * 1024 * 1024));
  const bar = screen.getByRole("progressbar", { name: "Progres upload" });
  expect(bar).toHaveAttribute("aria-valuenow", "25");
  expect(screen.getByText(/Mengunggah · 1,0 dari 4,0 MB/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Mulai proses" })).not.toBeInTheDocument();
});

test("success calls onUploaded once", async () => {
  const onUploaded = vi.fn();
  render(<UploadDrop meetingId={3} onUploaded={onUploaded} />);
  await choose(audio());
  await userEvent.setup().click(screen.getByRole("button", { name: "Mulai proses" }));
  act(() => FakeXhr.last.respond(202, { meeting_id: 3, job_id: 1, status: "queued" }));
  await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
});

test.each([
  [422, { detail: "Berkas ini bukan audio yang bisa dibaca." }, /bukan audio yang bisa dibaca/],
  [413, { detail: "Berkas melebihi batas 500 MB." }, /melebihi batas 500 MB/],
  [409, { detail: "Rapat ini sudah memiliki audio." }, /sudah memiliki audio/],
])("a %i answer shows the server's message and offers a retry", async (status, body, text) => {
  const onUploaded = vi.fn();
  render(<UploadDrop meetingId={3} onUploaded={onUploaded} />);
  await choose(audio());
  await userEvent.setup().click(screen.getByRole("button", { name: "Mulai proses" }));
  act(() => FakeXhr.last.respond(status, body));
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(screen.getByRole("button", { name: "Coba lagi" })).toBeEnabled();
  expect(onUploaded).not.toHaveBeenCalled();
});

test("retry sends the same file again", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Mulai proses" }));
  act(() => FakeXhr.last.respond(422, { detail: "x" }));
  await user.click(await screen.findByRole("button", { name: "Coba lagi" }));
  expect(FakeXhr.instances).toHaveLength(2);
  expect(((FakeXhr.last.body as FormData).get("file") as File).name).toBe("sinkron.m4a");
});

test("a dropped connection gives a recoverable message", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio());
  await userEvent.setup().click(screen.getByRole("button", { name: "Mulai proses" }));
  act(() => FakeXhr.last.fail());
  expect(await screen.findByRole("alert")).toHaveTextContent(/Periksa koneksi/);
});

test("cancel aborts the request and returns to the chosen-file state", async () => {
  const onUploaded = vi.fn();
  render(<UploadDrop meetingId={3} onUploaded={onUploaded} />);
  await choose(audio());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Mulai proses" }));
  await user.click(screen.getByRole("button", { name: "Batalkan" }));
  expect(FakeXhr.last.aborted).toBe(true);
  expect(await screen.findByRole("button", { name: "Mulai proses" })).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onUploaded).not.toHaveBeenCalled();
});

test("'Ganti file' lets the user pick another file before starting", async () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  await choose(audio("lama.m4a"));
  await userEvent.setup().click(screen.getByRole("button", { name: "Ganti file" }));
  await choose(audio("baru.m4a"));
  expect(screen.getByText("baru.m4a")).toBeInTheDocument();
  expect(screen.queryByText("lama.m4a")).not.toBeInTheDocument();
});

test("dropping a file selects it", () => {
  render(<UploadDrop meetingId={3} onUploaded={() => {}} />);
  const zone = screen.getByText(/Seret file rekaman ke sini/).closest("div")!;
  const file = audio("jatuh.wav", 100, "audio/wav");
  act(() => {
    zone.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files: [file] } }));
  });
  expect(screen.getByText("jatuh.wav")).toBeInTheDocument();
});
