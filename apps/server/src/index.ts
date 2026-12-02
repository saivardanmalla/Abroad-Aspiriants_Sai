import { config } from "./config.ts";
import { ensureSchema } from "./db/client.ts";
import { createApp } from "./app.ts";

await ensureSchema();
const app = createApp();

app.listen(config.port, "0.0.0.0", () => {
  console.log(`PERN Express+PostgreSQL server listening on http://0.0.0.0:${config.port}`);
});
