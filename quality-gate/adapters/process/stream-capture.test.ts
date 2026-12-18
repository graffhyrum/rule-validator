import { expect, test } from "bun:test";
import { startStreamCapture , readStreamCapture, readStreamCaptureResultU0} from "./stream-capture.ts";

test("startStreamCapture returns partial output and cancels the reader when wait times out", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("partial "));
    },
  });

  const capture = startStreamCapture(stream);
  expect(await readStreamCapture(capture)[0](5)).toEqual({ ok: true, text: "partial " });
});

test("startStreamCapture waits for the full stream when no timeout is set", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("one "));
      controller.enqueue(encoder.encode("two"));
      controller.close();
    },
  });

  const capture = startStreamCapture(stream);
  expect(await readStreamCapture(capture)[0](null)).toEqual({ ok: true, text: "one two" });
});

test("startStreamCapture reports a read error with the text read so far", async () => {
  const encoder = new TextEncoder();
  let firstRead = true;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (firstRead) {
        firstRead = false;
        controller.enqueue(encoder.encode("before "));
        return;
      }
      controller.error(new Error("read failed"));
    },
  });

  const capture = startStreamCapture(stream);
  const result = await readStreamCapture(capture)[0](null);
  expect(readStreamCaptureResultU0(result)[0]).toBe(false);
  expect(readStreamCaptureResultU0(result)[1]).toBe("before ");
});
