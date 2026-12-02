'use client';

import * as React from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  useEditor,
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import { Highlight } from '@tiptap/extension-highlight';
import { Placeholder } from '@tiptap/extension-placeholder';
import {
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  Table as TableIcon,
  Plus,
  Minus,
  Trash2,
  Undo2,
  Redo2,
  RemoveFormatting,
  Highlighter,
  Palette,
  ImagePlus,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

function ResizableImageView({
  node,
  updateAttributes,
  deleteNode,
  selected,
  editor,
}: NodeViewProps) {
  const imgRef = React.useRef<HTMLImageElement>(null);
  const isEditable = editor.isEditable;
  const widthAttr = node.attrs.width as string | null;

  const handleResizeStart = (e: React.MouseEvent) => {
    if (!isEditable || !imgRef.current) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = imgRef.current.getBoundingClientRect().width;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const diff = moveEvent.clientX - startX;
      const nextWidth = Math.max(60, Math.round(startWidth + diff));
      updateAttributes({ width: `${nextWidth}px` });
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  return (
    <NodeViewWrapper className="my-2 block">
      <div
        className={cn(
          'relative inline-block max-w-full group',
          selected && isEditable && 'ring-2 ring-primary ring-offset-1 rounded-sm'
        )}
      >
        <img
          ref={imgRef}
          src={node.attrs.src}
          alt={node.attrs.alt || ''}
          style={{
            width: widthAttr || 'auto',
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
          }}
          className="rounded-sm"
        />

        {selected && isEditable && (
          <>
            {/* 빠른 크기 조절 바 */}
            <div className="absolute -top-8 left-0 z-10 flex items-center gap-0.5 rounded-md border bg-background/95 px-1 py-0.5 shadow-md text-[11px]">
              {(['25%', '50%', '75%', '100%'] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => updateAttributes({ width: pct })}
                  className={cn(
                    'px-1.5 py-0.5 rounded hover:bg-muted font-medium',
                    widthAttr === pct && 'bg-primary text-primary-foreground hover:bg-primary'
                  )}
                >
                  {pct}
                </button>
              ))}
              <button
                type="button"
                onClick={deleteNode}
                className="px-1.5 py-0.5 rounded text-destructive hover:bg-destructive/10 ml-0.5"
                title="그림 삭제"
              >
                삭제
              </button>
            </div>

            {/* 우측 하단 드래그 리사이즈 핸들 */}
            <div
              onMouseDown={handleResizeStart}
              title="드래그하여 크기 조절"
              className="absolute bottom-1 right-1 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-primary shadow"
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
}

const ResizableImage = Node.create({
  name: 'image',
  group: 'block',
  draggable: true,
  atom: true,

  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      width: {
        default: null,
        parseHTML: (element) =>
          element.getAttribute('width') || element.style.width || null,
      },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const width = HTMLAttributes.width as string | null;
    const style = width
      ? `width: ${width}; max-width: 100%; height: auto;`
      : 'max-width: 100%; height: auto;';

    return [
      'img',
      mergeAttributes(HTMLAttributes, {
        style,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageView);
  },
});

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  placeholder?: string;
  onUploadImage?: (file: File) => Promise<string>;
}

const TEXT_COLORS = [
  { label: '기본', value: '#111827' },
  { label: '파랑', value: '#2563eb' },
  { label: '빨강', value: '#dc2626' },
  { label: '초록', value: '#16a34a' },
  { label: '주황', value: '#ea580c' },
];

export function RichTextEditor({
  value,
  onChange,
  disabled = false,
  placeholder = '전달사항을 입력하세요. 표 삽입, 서식 지정, 사진 삽입 및 크기 조절이 가능합니다.',
  onUploadImage,
}: RichTextEditorProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [isUploadingImg, setIsUploadingImg] = React.useState(false);

  const handleImageFileRef = React.useRef<(file: File) => Promise<void>>(async () => {});

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [3, 4] },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      ResizableImage,
      Placeholder.configure({ placeholder }),
    ],
    content: value || '',
    editorProps: {
      attributes: {
        class:
          'weekly-prose min-h-[260px] max-h-[460px] overflow-y-auto px-3.5 py-3 text-sm focus:outline-none',
      },
      handlePaste: (_view, event) => {
        const items = event.clipboardData?.items;
        if (items && onUploadImage) {
          for (let i = 0; i < items.length; i++) {
            if (items[i].type.startsWith('image/')) {
              const file = items[i].getAsFile();
              if (file) {
                event.preventDefault();
                void handleImageFileRef.current(file);
                return true;
              }
            }
          }
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = event.dataTransfer?.files;
        if (files && files.length > 0 && onUploadImage) {
          const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (imgFile) {
            event.preventDefault();
            void handleImageFileRef.current(imgFile);
            return true;
          }
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
  });

  handleImageFileRef.current = async (file: File) => {
    if (!onUploadImage || !editor || disabled) return;
    try {
      setIsUploadingImg(true);
      const imageUrl = await onUploadImage(file);
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: { src: imageUrl, alt: file.name, width: '360px' },
        })
        .run();
    } finally {
      setIsUploadingImg(false);
    }
  };

  React.useEffect(() => {
    if (!editor) return;
    const current = editor.getHTML();
    if (value !== current) {
      editor.commands.setContent(value || '', { emitUpdate: false });
    }
  }, [value, editor]);

  React.useEffect(() => {
    if (editor) {
      editor.setEditable(!disabled);
    }
  }, [disabled, editor]);

  if (!editor) {
    return (
      <div className="h-[310px] rounded-md border bg-muted/20 animate-pulse" />
    );
  }

  const inTable = editor.isActive('table');

  return (
    <div className="rounded-md border bg-background overflow-hidden">
      {/* 툴바 */}
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 px-2 py-1.5">
        <ToolbarBtn
          active={editor.isActive('bold')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="굵게"
        >
          <Bold className="h-3.5 w-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          active={editor.isActive('italic')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title="기울임"
        >
          <Italic className="h-3.5 w-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          active={editor.isActive('strike')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          title="취소선"
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </ToolbarBtn>

        <div className="mx-1 h-4 w-px bg-border" />

        <ToolbarBtn
          active={editor.isActive('bulletList')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="글머리 기호 목록"
        >
          <List className="h-3.5 w-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          active={editor.isActive('orderedList')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          title="번호 매기기 목록"
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolbarBtn>

        <div className="mx-1 h-4 w-px bg-border" />

        {/* 글자 색상 */}
        <div className="flex items-center gap-0.5" title="글자 색상">
          <Palette className="h-3.5 w-3.5 text-muted-foreground mr-0.5" />
          {TEXT_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              disabled={disabled}
              onClick={() => editor.chain().focus().setColor(c.value).run()}
              className={cn(
                'h-4 w-4 rounded-full border border-border/80 transition-transform hover:scale-110',
                editor.isActive('textStyle', { color: c.value }) &&
                  'ring-2 ring-primary ring-offset-1'
              )}
              style={{ backgroundColor: c.value }}
              title={c.label}
            />
          ))}
        </div>

        <ToolbarBtn
          active={editor.isActive('highlight')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
          title="형광펜"
        >
          <Highlighter className="h-3.5 w-3.5" />
        </ToolbarBtn>

        <div className="mx-1 h-4 w-px bg-border" />

        {/* 그림 삽입 */}
        {onUploadImage && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || isUploadingImg}
              onClick={() => fileInputRef.current?.click()}
              className="h-7 px-2 text-xs gap-1"
              title="본문에 사진 삽입 (붙여넣기/드래그도 가능)"
            >
              {isUploadingImg ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5 text-blue-600" />
              )}
              <span>사진</span>
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.gif,.webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImageFileRef.current(file);
                }
                e.target.value = '';
              }}
            />
          </>
        )}

        {/* 표 삽입/편집 */}
        <ToolbarBtn
          active={inTable}
          disabled={disabled}
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 4, withHeaderRow: true }).run()
          }
          title="표 삽입 (3×4)"
        >
          <TableIcon className="h-3.5 w-3.5" />
        </ToolbarBtn>

        {inTable && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="h-7 px-1.5 text-[11px]"
              title="행 추가"
            >
              <Plus className="h-3 w-3 mr-0.5" />행
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="h-7 px-1.5 text-[11px]"
              title="행 삭제"
            >
              <Minus className="h-3 w-3 mr-0.5" />행
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="h-7 px-1.5 text-[11px]"
              title="열 추가"
            >
              <Plus className="h-3 w-3 mr-0.5" />열
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="h-7 px-1.5 text-[11px]"
              title="열 삭제"
            >
              <Minus className="h-3 w-3 mr-0.5" />열
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="h-7 px-1.5 text-[11px] text-destructive hover:text-destructive"
              title="표 삭제"
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </>
        )}

        <div className="ml-auto flex items-center gap-0.5">
          <ToolbarBtn
            disabled={disabled}
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
            title="서식 지우기"
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            disabled={disabled || !editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
            title="실행 취소"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            disabled={disabled || !editor.can().redo()}
            onClick={() => editor.chain().focus().redo().run()}
            title="다시 실행"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </ToolbarBtn>
        </div>
      </div>

      {/* 본문 */}
      <EditorContent editor={editor} />

      <style jsx global>{`
        .weekly-prose p {
          margin: 0.25rem 0;
        }
        .weekly-prose ul {
          list-style-type: disc;
          padding-left: 1.25rem;
          margin: 0.25rem 0;
        }
        .weekly-prose ol {
          list-style-type: decimal;
          padding-left: 1.25rem;
          margin: 0.25rem 0;
        }
        .weekly-prose table {
          border-collapse: collapse;
          width: 100%;
          margin: 0.5rem 0;
          table-layout: auto;
        }
        .weekly-prose th,
        .weekly-prose td {
          border: 1px solid #cbd5e1;
          padding: 0.35rem 0.5rem;
          vertical-align: top;
          font-size: 0.8125rem;
          min-width: 48px;
        }
        .weekly-prose th {
          background-color: #f1f5f9;
          font-weight: 600;
          text-align: center;
        }
        .weekly-prose .selectedCell {
          background-color: rgba(59, 130, 246, 0.12);
        }
        .weekly-prose p.is-editor-empty:first-child::before {
          color: #94a3b8;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
      `}</style>
    </div>
  );
}

function ToolbarBtn({
  children,
  active,
  disabled,
  onClick,
  title,
}: {
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="sm"
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={cn('h-7 w-7 p-0', active && 'bg-primary/15 text-primary')}
    >
      {children}
    </Button>
  );
}
