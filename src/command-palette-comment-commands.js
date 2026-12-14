/**
 * Comment palette entries — split out of `command-palette-commands.js` to
 * keep that file under the 700-line cap: the builder returns plain
 * descriptors and the caller spreads them into its list in place.
 *
 * "Remove all Comments" strips the comment syntax (`{>…<id}` anchors and
 * `[>id]:` definitions) that documents pulled from Google Docs carry. The
 * Google Docs link itself was removed; the comments it brought in stay
 * readable and resolvable in Ennous.
 */

export function buildCommentCommands({ icons }) {
  return [
    { id: "remove-all-comments", section: "Document", label: "Remove all Comments", icon: icons.trash, shortcutKey: null, ctx: "doc",
      hiddenIf: (s) => !/\{>[\s\S]*?<[A-Za-z0-9]+\}|^\[>[A-Za-z0-9]+\]:/m.test(s.editor?.view?.state?.doc?.toString() || ""),
      action: async (s) => {
        const view = s.editor?.view;
        if (!view) return;
        const { stripCommentSyntax } = await import("./editor/comment-syntax.js");
        const text = view.state.doc.toString();
        const cleaned = stripCommentSyntax(text);
        if (cleaned === text) return;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: cleaned } });
        s.markDirty?.();
        await s.saveCurrentFile?.();
      } },
  ];
}
