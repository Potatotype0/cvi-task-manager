import Placeholder from '@tiptap/extension-placeholder'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Heading2, Italic, List, ListOrdered } from 'lucide-react'
import { useEffect } from 'react'
import { cn } from '@/lib/cn'

/** Rich text stored as tiptap JSON. Saves when the editor loses focus. */
export function RichText({ value, onSave, editable, placeholder }: {
  value: unknown; onSave: (json: unknown) => void; editable: boolean; placeholder: string
}) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] } }), Placeholder.configure({ placeholder })],
    content: (value as object) ?? '',
    editable,
    // Empty: the page's own direction, so the grey hint starts on the right in Arabic.
    editorProps: { attributes: (state): Record<string, string> => (state.doc.textContent ? { dir: 'auto', class: 'bidi' } : {}) },
    onBlur: ({ editor: e }) => {
      const json = e.isEmpty ? null : e.getJSON()
      if (JSON.stringify(json) !== JSON.stringify(value ?? null)) onSave(json)
    },
  })

  useEffect(() => { editor?.setEditable(editable) }, [editor, editable])
  useEffect(() => {
    if (editor && !editor.isFocused && JSON.stringify(editor.getJSON()) !== JSON.stringify(value)) {
      editor.commands.setContent((value as object) ?? '', false)
    }
  }, [editor, value])

  if (!editor) return null
  const btn = (active: boolean, run: () => void, icon: JSX.Element) => (
    <button type="button" onMouseDown={(e) => { e.preventDefault(); run() }}
      className={cn('tap rounded p-1 text-muted hover:bg-raised hover:text-fg', active && 'bg-raised text-fg')}>{icon}</button>
  )

  return (
    <div className="prose-task rounded-md border border-transparent px-1 transition-colors focus-within:border-border hover:border-border/60">
      {editable && (
        <div className="flex gap-0.5 pt-1 [&_svg]:size-3.5">
          {btn(editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), <Bold />)}
          {btn(editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), <Italic />)}
          {btn(editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), <Heading2 />)}
          {btn(editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), <List />)}
          {btn(editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), <ListOrdered />)}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
