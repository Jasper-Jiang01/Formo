import { createAiServer } from "./http.ts";
import { apiPort } from "./port.ts";

const port = apiPort(process.env.ALTERA_API_PORT);
const env = Object.fromEntries(Object.entries(process.env).filter(
  (entry): entry is [string, string] => typeof entry[1] === "string",
));
const server = createAiServer(env);
server.listen(port, "127.0.0.1", () => console.log("Altera API http://127.0.0.1:" + port + "/api/v1"));
const shutdown = () => server.close();
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
