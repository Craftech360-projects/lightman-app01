// Moved to a shared location so both app03-touch-carousel and app06-media-browser
// can use the splitscreen document reader. Kept here as a thin re-export shim so
// existing imports (`./DocumentViewer`) keep working.
export { DocumentViewer, groupIntoDocuments } from '@/components/interactive/DocumentViewer';
export type { DocumentViewerProps, DocumentGroup, ViewState } from '@/components/interactive/DocumentViewer';
