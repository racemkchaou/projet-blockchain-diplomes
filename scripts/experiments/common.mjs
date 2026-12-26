import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { hexlify } from "ethers";
import { ROOT, GETH_VERSION, CLIQUE_PERIOD, POW_DIFFICULTY } from "../network/config.mjs";
import { alivePid, sleep } from "../network/control.mjs";

export const RESULTS = path.join(ROOT, "results");
export const randomHash = () => hexlify(randomBytes(32));
export const save = (name, data) => {
  fs.mkdirSync(RESULTS, { recursive: true });
  fs.writeFileSync(path.join(RESULTS, name), typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n");
};
export function stats(xs) {
  const n = xs.length, mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const r = (x) => Math.round(x * 1000) / 1000;
  return { n, mean: r(mean), sd: r(sd), min: r(Math.min(...xs)), max: r(Math.max(...xs)) };
}
export const conditions = (net) => ({
  date: new Date().toISOString(), cpu: os.cpus()[0].model.trim(), logicalCores: os.cpus().length,
  ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), os: `${os.type()} ${os.release()}`, geth: GETH_VERSION, network: net.id,
  ...(net.id === "pow" ? { genesisDifficulty: POW_DIFFICULTY, minerThreadsPerMiner: 1, miners: 2 } : { cliquePeriod: CLIQUE_PERIOD, signers: 3 }),
});

/** Échantillonne le temps CPU cumulé des noeuds ; 100 % = un coeur logique occupé. */
export function cpuSampler(net, intervalMs = 5000) {
  const pids = net.nodes.map(alivePid), series = net.nodes.map(() => []), rss = net.nodes.map(() => []);
  let prev, child, timer, stopped = false;
  const push = (t, cur) => {
    if (prev && !stopped) cur.forEach(([cpu, mem], i) => { series[i].push(((cpu - prev.cur[i][0]) / (t - prev.t)) * 100); rss[i].push(mem / 2 ** 20); });
    prev = { t, cur };
  };
  if (process.platform === "win32") {
    const script = `while($true){$t=[DateTime]::UtcNow.Ticks/1e7;$o=@();foreach($i in ${pids.join(",")}){$p=[Diagnostics.Process]::GetProcessById($i);$o+=('{0}:{1}' -f [long]$p.TotalProcessorTime.TotalMilliseconds,$p.WorkingSet64)};[Console]::WriteLine(('{0} ' -f [long]($t*1000))+($o -join ' '));Start-Sleep -Milliseconds ${intervalMs}}`;
    child = spawn("powershell", ["-NoProfile", "-Command", script], { stdio: ["ignore", "pipe", "ignore"] });
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { const [t, ...v] = l.trim().split(" "); if (v.length === pids.length) push(Number(t) / 1000, v.map((x) => { const [c, m] = x.split(":").map(Number); return [c / 1000, m]; })); }
    });
  } else {
    const read = () => push(Date.now() / 1000, pids.map((p) => {
      const [cpu, mem] = execFileSync("ps", ["-o", "cputimes=,rss=", "-p", String(p)], { encoding: "utf8" }).trim().split(/\s+/).map(Number);
      return [cpu, mem * 1024];
    }));
    read(); timer = setInterval(read, intervalMs);
  }
  return () => { stopped = true; clearInterval(timer); child?.kill(); return net.nodes.map((n, i) => ({ node: n.name, cpu: stats(series[i]), samples: series[i].map((x) => +x.toFixed(2)), rssMB: Math.round(stats(rss[i]).mean) })); };
}
export { sleep };
