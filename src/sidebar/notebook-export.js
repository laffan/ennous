/** Export the open notebook, under the name it has in the tree. */
import { openNotebookExportModal } from "./notebook-export-modal.js";

export async function exportOpenNotebook(state) {
  const { getCanvasInstance } = await import("../notebook/notebook-bridge.js");
  const canvas = getCanvasInstance();
  if (!canvas) return;
  await openNotebookExportModal({
    canvas,
    name: notebookName(state),
    /** Land the exported PDF in the desk's PDFs folder instead of on
     *  disk. For a notebook this closes a loop the app otherwise can't:
     *  mark up a proof, export it, and have the result back in the desk
     *  ready to read — or to proofread again — without a trip through the
     *  file system. */
    async saveToDesk(bytes, name) {
      const { savePdfBytesToDesk } = await import("../pdf/save-pdf-to-desk.js");
      await savePdfBytesToDesk(state, bytes, name);
    },
  });
}

/** The tree node carries the user-facing name; files[].name is a mirror,
 *  but the tree wins when both exist. */
function notebookName(state) {
  const id = state.currentNotebookFileId;
  if (!id) return "";
  return findTreeNodeByFileId(state.fileTree, id)?.name || (state.files || []).find((x) => x.id === id)?.name || "";
}

function findTreeNodeByFileId(nodes, fileId) {
  if (!Array.isArray(nodes)) return null;
  for (const n of nodes) {
    if (n.fileId === fileId) return n;
    if (n.children) {
      const hit = findTreeNodeByFileId(n.children, fileId);
      if (hit) return hit;
    }
  }
  return null;
}
