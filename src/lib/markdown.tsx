import { memo } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { Attachment } from "../api/types.ts"
import { safeLink } from "../api/url.ts"
import { attachmentPixelSize } from "./memo.ts"
import { AuthImage } from "./media.tsx"

const remarkPlugins = [remarkGfm]

export const MemoMarkdown = memo(function MemoMarkdown({
  content,
  server,
  fetchBinary,
  onImage,
  attachments = [],
}: {
  content: string
  server: string
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  onImage?: (src: string) => void
  attachments?: readonly Attachment[]
}) {
  return (
    <div className="md">
      <Markdown
        remarkPlugins={remarkPlugins}
        skipHtml
        components={{
          a: ({ href, children }) => {
            const safe = safeLink(href)
            if (!safe) return <span>{children}</span>
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            )
          },
          img: ({ src, alt }) => {
            const path = typeof src === "string" ? src : ""
            const size = attachmentPixelSize(path, attachments)
            return (
              <AuthImage
                src={path}
                server={server}
                alt={alt ?? ""}
                thumb
                className="md-img"
                fetchBinary={fetchBinary}
                width={size?.width}
                height={size?.height}
                onClick={path && onImage ? () => onImage(path) : undefined}
              />
            )
          },
          input: ({ type, checked }) =>
            type === "checkbox" ? <input type="checkbox" checked={Boolean(checked)} disabled readOnly /> : null,
        }}
      >
        {content}
      </Markdown>
    </div>
  )
})
