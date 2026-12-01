import os from "node:os";
import path from "node:path";

process.env.BB_STORE = "memory";
process.env.BB_DATA_DIR = path.join(os.tmpdir(), `bb-vitest-${process.pid}`);
delete process.env.GEMINI_API_KEY;
delete process.env.GMAIL_REFRESH_TOKEN;
delete process.env.GMAIL_USER;
