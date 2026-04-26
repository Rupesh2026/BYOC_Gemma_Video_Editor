import fs from "fs";
import path from "path";
import { JobManager } from "./services/jobManager";
import { ModelManager } from "./services/modelManager";
import { LifecycleController } from "./core/lifecycleController";
import { SysReporter } from "./services/sysReporter";
import { Renderer } from "./services/renderer";
import { TranscriptionService } from "./services/transcriptionService";
import { Segmenter } from "./services/segmenter";
import { AudioAnalyzer } from "./services/audioAnalyzer";
import { FastFilter } from "./services/fastFilter";
import { LLMService } from "./services/llmService";
import { Scorer } from "./services/scorer";
import { ClipPlanner } from "./services/clipPlanner";
import { VideoCutter } from "./services/videoCutter";
import { OutputMode, SourceType } from "./core/types";

const INPUT_DIR = "input";
const OUTPUT_DIR = "output";
const SUPPORTED_EXTENSIONS = new Set([".mp4", ".mov", ".mkv", ".m4v", ".avi"]);

function sanitizeName(filePath: string): string {
  return path.basename(filePath, path.extname(filePath)).replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function discoverInputVideos(argvPaths: string[]): string[] {
  if (argvPaths.length > 0) {
    return argvPaths.map((filePath) => path.resolve(filePath));
  }

  fs.mkdirSync(INPUT_DIR, { recursive: true });

  return fs.readdirSync(INPUT_DIR)
    .map((name) => path.join(INPUT_DIR, name))
    .filter((filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      return SUPPORTED_EXTENSIONS.has(ext) && fs.statSync(filePath).isFile();
    })
    .map((filePath) => path.resolve(filePath));
}

function parseFlags(argv: string[]): { outputMode: OutputMode; sourceType: SourceType; paths: string[] } {
  let outputMode: OutputMode = 'normal';
  let sourceType: SourceType = 'camera';
  const paths: string[] = [];

  for (const arg of argv) {
    if (arg === '--reels')                 { outputMode = 'reels'; }
    else if (arg === '--both')             { outputMode = 'both'; }
    else if (arg === '--normal')           { outputMode = 'normal'; }
    else if (arg === '--source-type=screen') { sourceType = 'screen'; }
    else if (arg === '--source-type=camera') { sourceType = 'camera'; }
    else                                   { paths.push(arg); }
  }

  return { outputMode, sourceType, paths };
}

async function main() {
  const sys = new SysReporter();
  const profile = sys.getSystemProfile();
  const recommendedMode = sys.recommendMode(profile);
  console.log("System Profile:", profile);
  console.log("Recommended Mode:", recommendedMode);
  console.log("----------------------------------");

  const { outputMode, sourceType, paths } = parseFlags(process.argv.slice(2));
  console.log(`Output mode: ${outputMode}, Source type: ${sourceType}`);

  const inputVideos = discoverInputVideos(paths);
  if (inputVideos.length === 0) {
    throw new Error(
      `No input videos found. Put video files in "${INPUT_DIR}/" or pass paths on the command line.`
    );
  }

  const jobManager = new JobManager();
  const modelManager = new ModelManager();
  const renderer = new Renderer();
  const transcriptionService = new TranscriptionService();
  const segmenter = new Segmenter();
  const audioAnalyzer = new AudioAnalyzer();
  const fastFilter = new FastFilter();
  const llmService = new LLMService();
  console.log("Warming up Gemma model...");
  await llmService.warmUp();
  const scorer = new Scorer(llmService);
  const clipPlanner = new ClipPlanner();
  const videoCutter = new VideoCutter();
  const controller = new LifecycleController(
    jobManager,
    modelManager,
    renderer,
    transcriptionService,
    segmenter,
    audioAnalyzer,
    fastFilter,
    scorer,
    clipPlanner,
    videoCutter
  );

  for (const videoPath of inputVideos) {
    const videoName = sanitizeName(videoPath);
    const outputDir = path.join(OUTPUT_DIR, videoName);
    const job = jobManager.createJob({
      initialStep: `Process ${path.basename(videoPath)}`,
      mode: recommendedMode,
      outputMode,
      sourceType,
      hardware: profile,
      inputVideoPath: videoPath,
      outputDir,
    });

    console.log(`Starting job: ${job.id} for ${videoPath}`);
    await controller.runJob(job.id, videoPath, outputDir);

    const finalJob = jobManager.getJob(job.id);
    console.log(
      `Final Job Status for ${path.basename(videoPath)}: ${finalJob?.status}, Progress: ${finalJob?.progress}%`
    );
  }
}

main().catch(console.error);
