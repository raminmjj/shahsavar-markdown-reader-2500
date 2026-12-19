use futures_channel::oneshot;
#[cfg(not(target_os = "macos"))]
use std::{cell::RefCell, rc::Rc};
use std::{io::Read, path::Path};
#[cfg(not(target_os = "macos"))]
use tauri::webview::PlatformWebview;
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

const MARGIN_MM: f64 = 14.0;
const A4_WIDTH_MM: f64 = 210.0;
const A4_HEIGHT_MM: f64 = 297.0;

type ExportResult = Result<(), String>;
type CapturePage = [f64; 4];

#[derive(Clone)]
#[cfg(not(target_os = "macos"))]
struct Completion(Rc<RefCell<Option<oneshot::Sender<ExportResult>>>>);

#[cfg(not(target_os = "macos"))]
impl Completion {
    fn finish(&self, result: ExportResult) {
        if let Some(sender) = self.0.borrow_mut().take() {
            let _ = sender.send(result);
        }
    }
}

fn destination_name(name: &str) -> String {
    let stem = Path::new(name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("document");
    let clean: String = stem
        .chars()
        .map(|ch| {
            if ch.is_control() || r#"<>:"/\|?*"#.contains(ch) {
                '_'
            } else {
                ch
            }
        })
        .take(100)
        .collect();
    let clean = clean.trim_matches([' ', '.']);
    format!("{}.pdf", if clean.is_empty() { "document" } else { clean })
}

#[tauri::command]
pub async fn export_pdf(
    window: WebviewWindow,
    name: String,
    capture_width: Option<f64>,
    capture_pages: Option<Vec<CapturePage>>,
) -> Result<bool, String> {
    let file = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("PDF", &["pdf"])
        .set_file_name(destination_name(&name))
        .blocking_save_file();
    let Some(file) = file else {
        return Ok(false);
    };
    let destination = file.into_path().map_err(|error| error.to_string())?;
    if !destination
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
    {
        return Err("invalid_extension".into());
    }
    write_pdf(&window, &destination, capture_width.zip(capture_pages)).await?;
    Ok(true)
}

pub(crate) async fn write_pdf(
    window: &WebviewWindow,
    destination: &Path,
    capture: Option<(f64, Vec<CapturePage>)>,
) -> ExportResult {
    let directory = destination.parent().ok_or("invalid_path")?;
    // Generate beside the destination, so a failed export cannot destroy an existing PDF.
    let staging = tempfile::Builder::new()
        .prefix(".shahsavar-pdf-")
        .tempdir_in(directory)
        .map_err(|error| error.to_string())?;
    let output = staging.path().join("document.pdf");
    #[cfg(target_os = "macos")]
    render_macos_pdf(window, &output, capture).await?;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = capture;
        let render_path = output.clone();
        let (sender, receiver) = oneshot::channel();
        window
            .with_webview(move |webview| {
                let complete = Completion(Rc::new(RefCell::new(Some(sender))));
                if let Err(error) = start_export(webview, &render_path, complete.clone()) {
                    complete.finish(Err(error));
                }
            })
            .map_err(|error| error.to_string())?;
        receiver.await.map_err(|_| "PDF renderer closed")??;
    }

    let mut signature = [0; 5];
    std::fs::File::open(&output)
        .and_then(|mut file| file.read_exact(&mut signature))
        .map_err(|error| error.to_string())?;
    if &signature != b"%PDF-" {
        return Err("invalid_pdf".into());
    }
    std::fs::rename(output, destination).map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn start_export(view: PlatformWebview, path: &Path, complete: Completion) -> ExportResult {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{Interface, HSTRING, PCWSTR};

    let setup = || -> windows_core::Result<()> {
        // Tauri runs this closure on the thread that owns the WebView2 controller.
        unsafe {
            let webview = view
                .controller()
                .CoreWebView2()?
                .cast::<ICoreWebView2_7>()?;
            let settings = view
                .environment()
                .cast::<ICoreWebView2Environment6>()?
                .CreatePrintSettings()?;
            settings.SetPageWidth(A4_WIDTH_MM / 25.4)?;
            settings.SetPageHeight(A4_HEIGHT_MM / 25.4)?;
            settings.SetMarginTop(MARGIN_MM / 25.4)?;
            settings.SetMarginBottom(MARGIN_MM / 25.4)?;
            settings.SetMarginLeft(MARGIN_MM / 25.4)?;
            settings.SetMarginRight(MARGIN_MM / 25.4)?;
            settings.SetShouldPrintHeaderAndFooter(false)?;
            settings.SetShouldPrintBackgrounds(true)?;
            let path = HSTRING::from(path.as_os_str());
            let callback = PrintToPdfCompletedHandler::create(Box::new(move |status, success| {
                let result = status.map_err(|error| error.to_string()).and_then(|_| {
                    if success {
                        Ok(())
                    } else {
                        Err("WebView2 could not write the PDF".into())
                    }
                });
                complete.finish(result);
                Ok(())
            }));
            webview.PrintToPdf(PCWSTR(path.as_ptr()), &settings, &callback)
        }
    };
    setup().map_err(|error| error.to_string())
}

#[cfg(target_os = "linux")]
fn start_export(view: PlatformWebview, path: &Path, complete: Completion) -> ExportResult {
    use webkit2gtk::PrintOperationExt;

    let uri = tauri::Url::from_file_path(path).map_err(|_| "invalid_path")?;
    let settings = gtk::PrintSettings::new();
    // GTK's built-in file backend writes directly to disk. No CUPS printer is involved.
    settings.set_printer("Print to File");
    settings.set("output-file-format", Some("pdf"));
    settings.set("output-uri", Some(uri.as_str()));
    let size = gtk::PaperSize::new_custom("iso_a4", "A4", A4_WIDTH_MM, A4_HEIGHT_MM, gtk::Unit::Mm);
    settings.set_paper_size(&size);
    let page = gtk::PageSetup::new();
    page.set_paper_size(&size);
    page.set_top_margin(MARGIN_MM, gtk::Unit::Mm);
    page.set_bottom_margin(MARGIN_MM, gtk::Unit::Mm);
    page.set_left_margin(MARGIN_MM, gtk::Unit::Mm);
    page.set_right_margin(MARGIN_MM, gtk::Unit::Mm);

    let operation = webkit2gtk::PrintOperation::new(&view.inner());
    operation.set_print_settings(&settings);
    operation.set_page_setup(&page);
    let failure = Rc::new(RefCell::new(None));
    let operation_failure = failure.clone();
    operation
        .connect_failed(move |_, error| *operation_failure.borrow_mut() = Some(error.to_string()));
    // Keep ownership until WebKit emits finished, including after a failed signal.
    let running = RefCell::new(Some(operation.clone()));
    operation.connect_finished(move |_| {
        complete.finish(failure.borrow_mut().take().map_or(Ok(()), Err));
        running.borrow_mut().take();
    });
    operation.print();
    Ok(())
}

#[cfg(target_os = "macos")]
async fn render_macos_pdf(
    window: &WebviewWindow,
    destination: &Path,
    capture: Option<(f64, Vec<CapturePage>)>,
) -> ExportResult {
    let (width, slices) = capture
        .filter(|(width, slices)| {
            width.is_finite()
                && *width > 0.0
                && !slices.is_empty()
                && slices.iter().all(|slice| {
                    slice.iter().all(|value| value.is_finite() && *value >= 0.0) && slice[1] > 0.0
                })
        })
        .ok_or("Invalid PDF page bounds")?;
    let mut pages = Vec::with_capacity(slices.len());
    for [top, height, header_top, header_height] in slices {
        let header = if header_height > 0.0 {
            Some(capture_macos_page(window, width, header_top, header_height).await?)
        } else {
            None
        };
        pages.push((
            header,
            capture_macos_page(window, width, top, height).await?,
        ));
    }
    let destination = destination.to_owned();
    tauri::async_runtime::spawn_blocking(move || assemble_macos_pages(&destination, pages))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
async fn capture_macos_page(
    window: &WebviewWindow,
    width: f64,
    top: f64,
    height: f64,
) -> Result<Vec<u8>, String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_foundation::{NSData, NSError, NSPoint, NSRect, NSSize};
    use objc2_web_kit::{WKPDFConfiguration, WKWebView};
    use std::cell::RefCell;

    let (sender, receiver) = oneshot::channel();
    window
        .with_webview(move |view| {
            let Some(mtm) = MainThreadMarker::new() else {
                let _ = sender.send(Err("PDF export requires the AppKit main thread".into()));
                return;
            };
            let sender = RefCell::new(Some(sender));
            // The WebKit callback runs on the main thread and supplies one PDF page.
            unsafe {
                let webview = &*view.inner().cast::<WKWebView>();
                let configuration = WKPDFConfiguration::new(mtm);
                configuration.setRect(NSRect::new(
                    NSPoint::new(0.0, top),
                    NSSize::new(width, height),
                ));
                let callback = RcBlock::new(move |data: *mut NSData, error: *mut NSError| {
                    let result = if let Some(data) = data.as_ref() {
                        Ok(data.to_vec())
                    } else if let Some(error) = error.as_ref() {
                        Err(error.localizedDescription().to_string())
                    } else {
                        Err("WebKit returned no PDF".into())
                    };
                    if let Some(sender) = sender.borrow_mut().take() {
                        let _ = sender.send(result);
                    }
                });
                webview
                    .createPDFWithConfiguration_completionHandler(Some(&configuration), &callback);
            }
        })
        .map_err(|error| error.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(60), receiver)
        .await
        .map_err(|_| "WebKit PDF export timed out")?
        .map_err(|_| "PDF renderer closed")?
}

#[cfg(target_os = "macos")]
fn assemble_macos_pages(
    destination: &Path,
    pages: Vec<(Option<Vec<u8>>, Vec<u8>)>,
) -> ExportResult {
    use objc2_core_foundation::{CFData, CGPoint, CGRect, CGSize, CFURL};
    use objc2_core_graphics::{
        CGContext, CGDataProvider, CGPDFBox, CGPDFContextBeginPage, CGPDFContextClose,
        CGPDFContextCreateWithURL, CGPDFContextEndPage, CGPDFDocument, CGPDFPage,
    };

    let points_per_mm = 72.0 / 25.4;
    let width = A4_WIDTH_MM * points_per_mm;
    let height = A4_HEIGHT_MM * points_per_mm;
    let margin = MARGIN_MM * points_per_mm;
    let paper = CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(width, height));
    let url = CFURL::from_file_path(destination).ok_or("Invalid PDF destination")?;
    let context = unsafe { CGPDFContextCreateWithURL(Some(&url), &paper, None) }
        .ok_or("Could not create the PDF file")?;
    let output = Some(&*context);

    fn draw_section(
        output: Option<&CGContext>,
        width: f64,
        margin: f64,
        top: f64,
        bytes: &[u8],
    ) -> Result<f64, String> {
        let data = CFData::from_bytes(bytes);
        let provider =
            CGDataProvider::with_cf_data(Some(&data)).ok_or("Invalid WebKit PDF data")?;
        let document =
            CGPDFDocument::with_provider(Some(&provider)).ok_or("Invalid WebKit PDF page")?;
        let page = CGPDFDocument::page(Some(&document), 1).ok_or("Missing WebKit PDF page")?;
        let bounds = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
        if bounds.size.width <= 0.0 || bounds.size.height <= 0.0 {
            return Err("Invalid WebKit PDF page size".into());
        }
        let scale = (width / bounds.size.width).min((top - margin) / bounds.size.height);
        let bottom = top - bounds.size.height * scale;
        CGContext::save_g_state(output);
        CGContext::translate_ctm(output, 0.0, bottom);
        CGContext::scale_ctm(output, scale, scale);
        CGContext::translate_ctm(output, -bounds.origin.x, -bounds.origin.y);
        CGContext::clip_to_rect(output, bounds);
        CGContext::draw_pdf_page(output, Some(&page));
        CGContext::restore_g_state(output);
        Ok(bottom)
    }
    for (header, bytes) in pages {
        unsafe { CGPDFContextBeginPage(output, None) };
        let mut top = height - margin;
        for bytes in header.iter().chain(std::iter::once(&bytes)) {
            top = draw_section(output, width, margin, top, bytes)?;
        }
        CGPDFContextEndPage(output);
    }
    CGPDFContextClose(output);
    Ok(())
}
