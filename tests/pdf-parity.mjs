import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

function inject(path, anchor, code) {
  const contents = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  if (contents.split(anchor).length !== 2) throw new Error("Missing unique test driver insertion point: " + path);
  writeFileSync(path, contents.replace(anchor, anchor + "\n" + code));
}

if (process.argv[2] === "prepare") {
  inject("src-tauri/src/pdf_export.rs", ") -> Result<bool, String> {", `
    if let Some(path) = std::env::var_os("QA_PDF_DESTINATION") {
        if name.starts_with("QA:") {
            eprintln!("{name}");
            return Ok(false);
        }
        eprintln!("QA: entered native PDF export");
        write_pdf(&window, Path::new(&path), capture_width.zip(capture_pages)).await.map_err(|error| {
            eprintln!("QA: native export failed: {error}");
            error
        })?;
        return Ok(true);
    }`);
  inject("src/main.ts", "  navigation.showDocument(path, filename);", `
  if (filename === "TABLE_SMOKE.md") void afterPaint().then(() => exportPdf.click());`);
  inject("src/main.ts", "    preview.after(printDocument);", `
    const diagramCount = printDocument.querySelectorAll(".pdf-diagram img").length;
    await invoke("export_pdf", { name: "QA: Mermaid images prepared " + diagramCount });`);
} else if (process.argv[2] === "export") {
  let executable = resolve("src-tauri/target/debug/shahsavar-markdown-reader-2500" + (process.platform === "win32" ? ".exe" : ""));
  if (process.platform === "darwin") {
    const directory = resolve("src-tauri/target/debug/bundle/macos");
    const app = readdirSync(directory).find(name => name.endsWith(".app"));
    if (!app) throw new Error("Built application was not found");
    const bundle = join(directory, app);
    const binary = execFileSync("plutil", ["-extract", "CFBundleExecutable", "raw", "-o", "-", join(bundle, "Contents/Info.plist")], {encoding: "utf8"}).trim();
    executable = join(bundle, "Contents/MacOS", binary);
  }
  const source = [
    "# PDF table smoke test",
    "This document contains a synthetic table for verifying page continuation.",
    "| Sample identifier | Expected result |\n| --- | --- |\n" +
      Array.from({ length: 95 }, (_, index) =>
        "| ROW-" + String(index + 1).padStart(3, "0") + " | " +
        "Each sample row has enough text to wrap and must stay readable. |").join("\n"),
    "## End of sample",
    "FINAL-SENTENCE-VERIFIED",
  ].join("\n\n");
  const workspace = mkdtempSync(join(tmpdir(), "shahsavar-pdf-"));
  const input = join(workspace, "TABLE_SMOKE.md");
  const output = join(workspace, "output.pdf");
  let reader;
  let diagnostics = "";
  try {
    writeFileSync(input, source, { mode: 0o600 });
    reader = spawn(executable, [input], {env: { ...process.env, QA_PDF_DESTINATION: output }, stdio: ["ignore", "ignore", "pipe"]});
    reader.stderr.setEncoding("utf8");
    reader.stderr.on("data", chunk => { diagnostics += chunk; });
    let launchError;
    reader.on("error", error => { launchError = error; });
    for (let attempt = 0; attempt < 240 && !existsSync(output); attempt++) {
      if (launchError || reader.exitCode !== null) throw new Error("Application launch or export failed");
      await sleep(500);
    }
    if (!existsSync(output)) throw new Error("The native PDF export did not finish in 120 seconds");
    const pdf = readFileSync(output);
    if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("The export is missing the PDF signature");
    mkdirSync("synthetic-pdf", { recursive: true });
    writeFileSync("synthetic-pdf/result.pdf", pdf);
  } finally {
    reader?.kill();
    for (const line of diagnostics.split("\n")) if (line.startsWith("QA:")) console.log(line);
    rmSync(workspace, { recursive: true, force: true });
  }
}
