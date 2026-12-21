import assert from "node:assert/strict";

const response = await fetch("http://127.0.0.1:9222/json/list", { signal: AbortSignal.timeout(10000) });
assert.ok(response.ok, "Could not connect to the Android WebView debugger");
const target = (await response.json()).find(page => page.type === "page" && /Shahsavar/.test(page.title));
assert.ok(target?.webSocketDebuggerUrl, "Could not find the Shahsavar WebView");

const socket = new WebSocket(target.webSocketDebuggerUrl);
try {
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const evaluate = expression => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      socket.removeEventListener("message", receive);
      reject(new Error("Android WebView did not reply"));
    }, 10000);
    function receive(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener("message", receive);
      if (message.error || message.result.exceptionDetails) {
        reject(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
      } else {
        resolve(message.result.result.value);
      }
    }
    socket.addEventListener("message", receive);
    socket.send(JSON.stringify({
      id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true },
    }));
  });

  const geometry = `({
    scroll: window.scrollY,
    toolbar: document.querySelector(".app-bar").getBoundingClientRect().top,
    openButton: document.querySelector("#open-file").getBoundingClientRect().top,
    heading: document.querySelector("#preview h1").getBoundingClientRect().bottom
  })`;
  const before = await evaluate(geometry);
  const after = await evaluate(`(async () => {
    window.scrollBy(0, 900);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return ${geometry};
  })()`);
  assert.ok(after.scroll > before.scroll + 300 && after.heading < 0, JSON.stringify({ before, after }));
  assert.equal(after.toolbar, before.toolbar);
  assert.equal(after.openButton, before.openButton);
  console.log(`Android WebView scrolled from ${before.scroll}px to ${after.scroll}px. Toolbar stayed at ${after.toolbar}px.`);
} finally {
  socket.close();
}
