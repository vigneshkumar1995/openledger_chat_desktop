/** Opens the built app against the mock backend, in a throwaway profile. No account needed. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { CODE, startMockBackend } from "../tests/mock-backend.mjs";
import { ROOT } from "./shared-resolver.mjs";

const server = await startMockBackend();
console.log(`Mock backend: ${server.origin}\nSign in with any email address and the code ${CODE}.`);
const env = { ...process.env, HEYOPEN_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), "heyopen-mock-")), HEYOPEN_WEB_ORIGIN: server.origin, NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL: `${server.origin}/studio`, NEXT_PUBLIC_BASE_SERVER_URL: `${server.origin}/base`, HEYOPEN_DEV_CLERK_URL: server.origin };
spawn(createRequire(import.meta.url)("electron"), [ROOT], { stdio: "inherit", env }).on("exit", (code) => process.exit(code ?? 0));
