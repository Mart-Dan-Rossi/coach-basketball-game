import { startGameServer } from "./server.js";

const port = Number(process.env.PORT ?? 3001);
const server = await startGameServer({ port });
console.log(`Server listening on http://localhost:${server.port}`);
