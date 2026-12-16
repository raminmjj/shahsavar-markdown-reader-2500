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
        write_pdf(&window, Path::new(&path)).await?;
        return Ok(true);
    }`);
  inject("src/main.ts", "\n  if (path && request === documentRequest) await openPath(path);", `
  if (path && documentName.textContent === "ARCHITECTURE_DIAGRAMS.md") exportPdf.click();`);
  inject("src/main.ts", "preview.after(printDocument);", `
    if (documentName.textContent === "ARCHITECTURE_DIAGRAMS.md" &&
        printDocument.querySelectorAll(".pdf-diagram img").length !== 5) {
      throw new Error("The expected five diagrams were not prepared");
    }`);
} else if (process.argv[2] === "export") {
  const bundleDir = "src-tauri/target/release/bundle/macos";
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
  try {
    writeFileSync(input, Buffer.from(source, "base64"), { mode: 0o600 });
    reader = spawn(join(bundle, "Contents/MacOS", executable), [input], {
      env: { ...environment, QA_PDF_DESTINATION: output },
      stdio: "ignore",
    });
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
    rmSync(workspace, { recursive: true, force: true });
  }
} else {
  throw new Error("Specify prepare or export");
}
