import { createCipheriv, randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

function inject(path, anchor, code) {
  const contents = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  if (contents.split(anchor).length !== 2) throw new Error("Missing unique test driver insertion point: " + path);
  writeFileSync(path, contents.replace(anchor, anchor + "\n" + code));
}

if (process.argv[2] === "prepare") {
  inject("src-tauri/src/pdf_export.rs", "pub async fn export_pdf(window: WebviewWindow, name: String) -> Result<bool, String> {", `
    if let Some(path) = std::env::var_os("QA_PDF_DESTINATION") {
        if let Some(stage) = name.strip_prefix("QA:") {
            eprintln!("PDF QA stage: {stage}");
            return Ok(false);
        }
        if let Some(dimensions) = name.strip_prefix("QA-CAPTURE:") {
            let (width, height) = dimensions.split_once('x').ok_or("Missing capture dimensions")?;
            let width = width.parse::<f64>().map_err(|_| "Invalid capture width")?;
            let height = height.parse::<f64>().map_err(|_| "Invalid capture height")?;
            eprintln!("PDF QA: capturing the full document with WebKit");
            capture_webkit_pdf(&window, Path::new(&path), width, height).await.map_err(|error| {
                eprintln!("PDF QA capture failed: {error}");
                error
            })?;
            return Ok(true);
        }
        eprintln!("PDF QA: starting the native print operation");
        if let Err(error) = write_pdf(&window, Path::new(&path)).await {
            eprintln!("PDF QA native export failed: {error}");
            return Err(error);
        }
        return Ok(true);
    }`);
  inject("src/main.ts", "await initializeInterfaceLanguage(desktop);", `
if (desktop) void invoke("export_pdf", { name: "QA: interface initialized" });`);
  inject("src/main.ts", "  navigation.showDocument(path, filename);", `
  if (filename === "ARCHITECTURE_DIAGRAMS.md") void afterPaint().then(async () => {
    await invoke("export_pdf", { name: "QA: test document displayed" });
    exportPdf.click();
  });`);
  inject("src/main.ts", 'exportPdf.addEventListener("click", async () => {', `
  await invoke("export_pdf", { name: "QA: export handler triggered" });`);
  inject("src/main.ts", 'const { preparePrintDiagrams } = await import("./diagrams");', `
      await invoke("export_pdf", { name: "QA: starting Mermaid rendering" });`);
  inject("src/main.ts", "preview.after(printDocument);", `
    const diagramCount = printDocument.querySelectorAll(".pdf-diagram img").length;
    await invoke("export_pdf", { name: diagramCount === 5 ? "QA: all five Mermaid images prepared" : "QA: one or more diagrams failed" });`);
  const entry = "src/main.ts";
  const frontend = readFileSync(entry, "utf8");
  writeFileSync(entry, frontend.replace('if (await invoke<boolean>("export_pdf", { name })) {', `
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSMediaRule && rule.media.mediaText === "print") rule.media.mediaText = "all";
      }
    }
    document.body.style.cssText = "width:794px;padding:53px;margin-left:0;margin-right:auto;box-sizing:border-box";
    window.scrollTo(0, 0);
    await afterPaint();
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (await invoke<boolean>("export_pdf", { name: "QA-CAPTURE:794x" + height })) {`));
} else if (process.argv[2] === "export") {
  const bundleDir = "src-tauri/target/debug/bundle/macos";
  const app = readdirSync(bundleDir).find(name => name.endsWith(".app"));
  if (!app) throw new Error("Built application was not found");
  const bundle = join(bundleDir, app);
  const executable = execFileSync("plutil", ["-extract", "CFBundleExecutable", "raw", "-o", "-", join(bundle, "Contents/Info.plist")], {encoding: "utf8"}).trim();
  const { PDF_FIXTURE: secret, ...environment } = process.env;
  if (!secret) throw new Error("The private fixture secret is unavailable");
  const { source, key } = JSON.parse(secret);
  const workspace = mkdtempSync(join(tmpdir(), "shahsavar-pdf-"));
  const input = join(workspace, "ARCHITECTURE_DIAGRAMS.md");
  const output = join(workspace, "output.pdf");
  let reader;
  let diagnostics = "";
  try {
    writeFileSync(input, Buffer.from(source, "base64"), { mode: 0o600 });
    reader = spawn(join(bundle, "Contents/MacOS", executable), [input], {
      env: { ...environment, QA_PDF_DESTINATION: output },
      stdio: ["ignore", "ignore", "pipe"],
    });
    reader.stderr.setEncoding("utf8");
    reader.stderr.on("data", chunk => { diagnostics += chunk; });
    let launchError;
    reader.on("error", error => { launchError = error; });
    for (let attempt = 0; attempt < 120 && !existsSync(output); attempt++) {
      if (launchError || reader.exitCode !== null) throw new Error("Application launch or export failed");
      await sleep(500);
    }
    if (!existsSync(output)) throw new Error("The native PDF export did not finish in 60 seconds");
    const pdf = readFileSync(output);
    if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("The export is missing the PDF signature");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
    const encrypted = Buffer.concat([cipher.update(pdf), cipher.final()]);
    mkdirSync("encrypted-pdf", { recursive: true });
    writeFileSync("encrypted-pdf/result.bin", Buffer.concat([iv, cipher.getAuthTag(), encrypted]));
    console.log("The native PDF was exported and encrypted.");
  } finally {
    reader?.kill();
    for (const line of diagnostics.split("\n")) {
      if (line.startsWith("PDF QA")) console.log(line);
    }
    rmSync(workspace, { recursive: true, force: true });
  }
} else {
  throw new Error("Specify prepare or export");
}
