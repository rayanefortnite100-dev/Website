"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE_PATH = process.env.FFPROBE_PATH || "ffprobe";
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || os.tmpdir();
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const jobs = new Map();
const MAX_JOBS = 200;
const MAX_FILE_AGE_MS = 60 * 60 * 1000;

function safeName(value) {
  return path.basename(String(value || "rayko-video.mp4"))
    .replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "rayko-video.mp4";
}

function isHLS(url) {
  return /\.m3u8($|\?)/i.test(url);
}

function isMP4(url) {
  return /\.(mp4|m4v|mov)($|\?)/i.test(url);
}

function buildArgs(url, file, isHLSStream) {
  const args = [
    "-y", "-hide_banner", "-loglevel", "error",
    "-user_agent", USER_AGENT,
    "-i", url,
    "-map", "0:v:0?", "-map", "0:a:0?",
  ];

  if (isHLSStream) {
    args.push(
      "-c:v", "copy", "-c:a", "copy",
      "-bsf:a", "aac_adtstoasc",
      "-movflags", "+faststart",
      file
    );
  } else {
    args.push(
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart", "-progress", "pipe:1", "-nostats",
      file
    );
  }

  return args;
}

function startJob(url, filename) {
  const id = crypto.randomUUID();
  const ext = path.extname(filename) || ".mp4";
  const file = path.join(DOWNLOAD_DIR, `rayko-${id}${ext}`);
  const job = {
    id,
    file,
    filename: safeName(filename),
    state: "working",
    percent: 0,
    message: "Analyse de la vidéo…",
    error: null,
    process: null,
    duration: 0,
    startTime: Date.now(),
    hls: isHLS(url),
  };

  jobs.set(id, job);
  pruneJobs();

  const probe = spawn(FFPROBE_PATH, [
    "-v", "error",
    "-user_agent", USER_AGENT,
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    url
  ], { stdio: ["ignore", "pipe", "ignore"] });

  let probeOutput = "";
  probe.stdout.on("data", chunk => { probeOutput += chunk.toString(); });
  probe.on("close", () => {
    const duration = Number.parseFloat(probeOutput.trim());
    if (Number.isFinite(duration) && duration > 0) job.duration = duration;
    runFFmpeg(job, url);
  });
  probe.on("error", () => runFFmpeg(job, url));

  return job;
}

function runFFmpeg(job, url) {
  if (job.state === "cancelled") return;

  const args = buildArgs(url, job.file, job.hls);
  const child = spawn(FFMPEG_PATH, args, { stdio: ["ignore", "pipe", "pipe"] });
  job.process = child;

  let stderr = "";
  let progressBuffer = "";

  child.stdout.on("data", chunk => {
    progressBuffer += chunk.toString();
    const lines = progressBuffer.split(/\r?\n/);
    progressBuffer = lines.pop() || "";
    for (const line of lines) {
      const match = line.match(/^out_time_ms=(\d+)/);
      if (match && job.duration) {
        const seconds = Number(match[1]) / 1_000_000;
        job.percent = Math.min(99, Math.max(0, seconds / job.duration * 100));
      }
      if (line === "progress=end") {
        job.percent = 100;
        job.message = "Téléchargement terminé, préparation du fichier…";
      }
    }
  });

  child.stderr.on("data", chunk => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  });

  child.on("error", error => {
    job.state = "error";
    job.error = error.message.includes("ENOENT")
      ? "FFmpeg est introuvable. Installe FFmpeg puis relance le serveur."
      : error.message;
  });

  child.on("close", code => {
    job.process = null;
    if (job.state === "error" || job.state === "cancelled") return;

    if (code === 0 && fs.existsSync(job.file) && fs.statSync(job.file).size > 0) {
      job.state = "done";
      job.percent = 100;
      job.message = "Fichier prêt.";
    } else {
      job.state = "error";
      job.error = stderr.trim() || `FFmpeg a échoué (code ${code}).`;
    }
  });
}

function pruneJobs() {
  if (jobs.size <= MAX_JOBS) return;
  const oldest = jobs.keys().next().value;
  const oldestJob = jobs.get(oldest);
  if (oldestJob && oldestJob.process && !oldestJob.process.killed) {
    oldestJob.process.kill("SIGTERM");
  }
  if (oldestJob && oldestJob.file) fs.rm(oldestJob.file, { force: true }, () => {});
  jobs.delete(oldest);
}

function cleanOldFiles() {
  const cutoff = Date.now() - MAX_FILE_AGE_MS;
  for (const [id, job] of jobs) {
    if (job.startTime < cutoff && job.state === "done") {
      try { fs.rmSync(job.file, { force: true }); } catch (_) {}
      jobs.delete(id);
    }
  }
}

function getJob(id) {
  return jobs.get(id);
}

function cancelJob(id) {
  const job = jobs.get(id);
  if (!job) return false;
  job.state = "cancelled";
  if (job.process && !job.process.killed) job.process.kill("SIGTERM");
  if (job.file) fs.rm(job.file, { force: true }, () => {});
  jobs.delete(id);
  return true;
}

function getAllJobs() {
  return Array.from(jobs.values()).map(j => ({
    id: j.id,
    filename: j.filename,
    state: j.state,
    percent: j.percent,
    message: j.message,
    error: j.error,
    hls: j.hls,
  }));
}

setInterval(cleanOldFiles, 10 * 60 * 1000);

module.exports = {
  startJob,
  getJob,
  cancelJob,
  getAllJobs,
  safeName,
  isHLS,
  isMP4,
};
