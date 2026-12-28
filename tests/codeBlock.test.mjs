import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let getCodeBlock;
let renderCodeBlock;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ getCodeBlock, renderCodeBlock } = await server.ssrLoadModule("/src/codeBlock.ts"));
});

after(async () => { await server?.close(); });

test("code block artwork escapes markup and displays indentation and line numbers", () => {
  const code = "  <script>alert('hi')</script>\n\tprint(\"ಸರಿ\")\n";
  const block = { version: 1, language: "Python", code };
  const { svg, height } = renderCodeBlock(block);
  assert.ok(svg.includes("&lt;script&gt;alert(&apos;hi&apos;)&lt;/script&gt;"));
  assert.ok(svg.includes('    print(&quot;ಸರಿ&quot;)'));
  assert.ok(svg.includes(">3</text>"));
  assert.ok(!svg.includes("<script>"));
  assert.equal(height, 68 + 3 * 25);
  assert.equal(getCodeBlock({ customData: { itkCodeBlock: block } }).code, code);
});

test("invalid or unsupported code block metadata is rejected", () => {
  assert.equal(getCodeBlock({ customData: { itkCodeBlock: { version: 2, language: "Python", code: "" } } }), null);
  assert.equal(getCodeBlock({ customData: { itkCodeBlock: { version: 1, language: "Unknown", code: "" } } }), null);
  assert.equal(getCodeBlock({}), null);
});

test("resized artwork fits long code within the chosen dimensions", () => {
  const { svg, width, height } = renderCodeBlock(
    { version: 1, language: "Python", code: "x".repeat(200) + "\nsecond line" },
    { width: 500, height: 100 },
  );
  assert.equal(width, 500);
  assert.equal(height, 100);
  const scale = Number(svg.match(/transform="scale\(([^)]+)\)"/)[1]);
  assert.ok(scale > 0 && scale < 1);
  assert.ok(svg.includes("second line"));
});
