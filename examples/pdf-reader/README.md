# PDF Reader

Read PDF documents inside Gratux with a bundled, offline PDF.js renderer.

## Commands

| Command | What it does |
| --- | --- |
| `PDF: Read file` | Opens a tapped `.pdf` file in the reader |
| `PDF: Read active file` | Opens the active `.pdf` editor document |
| `PDF: Open reader` | Choose a PDF with Android's document picker |
| `PDF: Reload document` | Re-reads the current PDF |

The **PDF Reader** panel also has Open and Reload buttons.

## Features

- Page navigation (previous/next, direct page number, arrow keys, Page Up/Down).
- Zoom in/out (50%–400%) and fit-to-width.
- Bundled PDF.js, CMaps and standard fonts for non-Latin text and reliable
  rendering — no network request is made.
- Workspace and Android document-provider PDFs stream with HTTP Range requests instead of
  loading the entire file into memory.
- PDF data stays on the device.

## Permissions

| Permission | Why |
| --- | --- |
| `editor.read` | Read the active file path |
| `filesystem.read` | Read the selected PDF |
| `ui.sidebar`, `ui.panel` | Register and render the reader view |
| `ui.notifications` | Errors |
| `commands.register` | Contribute the three commands |
| `android.documents` | Pick a PDF from device storage |

## Third-party notice

PDF.js is distributed under the Apache License 2.0. Its license text is included
in the package as `PDFJS-LICENSE`.
