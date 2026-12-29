// PDF.js bootstrap: ensure workerSrc is always configured before any getDocument call.
import * as pdfjs from "./pdf.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.mjs", import.meta.url).href;

export * from "./pdf.mjs";
