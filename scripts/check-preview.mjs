import { once } from "node:events";
import { createPreviewServer } from "../apps/web/scripts/serve.mjs";
import { verifyHost } from "../apps/web/scripts/verify-host.mjs";

const server = await createPreviewServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const count = await verifyHost(`http://127.0.0.1:${server.address().port}/`);
  console.log(`Verified ${count} files on an isolated local production preview.`);
} finally {
  server.close();
}
