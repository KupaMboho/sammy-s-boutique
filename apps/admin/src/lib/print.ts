/**
 * Prints an HTML document from a hidden frame; the browser's print dialog is also
 * how it is saved as a PDF. The HTML comes from @sammys/core, which escapes every
 * name in it.
 */
export function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // Leave time for the dialog to take its copy before the frame goes.
    window.setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}
