import { spawn, spawnSync } from "node:child_process";
import process from "node:process";

const isWin = process.platform === "win32";
const children = [];
let shuttingDown = false;

function start(name, command, args) {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: isWin,
    env: process.env,
  });
  children.push(child);
  child.on("exit", (code) => {
    if (!shuttingDown) {
      console.log(`[dev] ${name} exited with code ${code ?? 0}`);
      shutdown(code ?? 0);
    }
  });
  return child;
}

function killTree(pid) {
  if (!pid) return;
  if (isWin) {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already exited
      }
    }
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    killTree(child.pid);
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("api", "npx", ["tsx", "watch", "server/index.ts"]);
start("web", "npx", ["vite", "--config", "web/vite.config.ts"]);
