import { expect, test } from "bun:test";
import { startStreamCapture } from "./stream-capture.ts";

test("startStreamCapture returns partial output and cancels the reader when wait times out", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("partial "));
    },
  });

  const capture = startStreamCapture(stream);
  expect(await capture.wait(5)).toEqual({ ok: true, text: "partial " });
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
  expect(await capture.wait(null)).toEqual({ ok: true, text: "one two" });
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
  const result = await capture.wait(null);
  expect(result).toEqual({
    ok: false,
    text: "before ",
    error: expect.any(Error),
  });
});
