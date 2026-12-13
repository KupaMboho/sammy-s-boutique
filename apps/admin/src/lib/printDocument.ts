/**
 * Opens a rendered document in its own window and offers the print dialog,
 * which is also how the browser saves it as a PDF.
 *
 * The document is written into a blank window rather than a hidden iframe so
 * the customer-facing artefact is visible before it is committed to paper or
 * email — a quotation with the wrong figure is worth catching in the second it
 * takes to look.
 *
 * No new dependency: this is the same "print to PDF" route the reports already
 * use, and the platform does it well (CLAUDE.md — prefer the platform).
 */
export function printDocument(html: string, title: string): void {
  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=1000");
  if (!win) {
    // Almost always a pop-up blocker. Say what happened, since a silently
    // missing document reads as a broken button.
    window.alert("Your browser blocked the document window. Allow pop-ups for this site and try again.");
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.title = title;
  win.document.close();

  // Wait for layout before printing, or the dialog can open on a blank page.
  win.onload = () => win.focus();
}
