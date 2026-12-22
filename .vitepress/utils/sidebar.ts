import { readdirSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DefaultTheme } from 'vitepress'

type SidebarItem = DefaultTheme.SidebarItem

/** 目录名到侧边栏分组标题的映射，未声明的目录直接使用目录名 */
const DIR_TITLES: Record<string, string> = {
  docker: 'Docker',
  linux: 'Linux',
  nginx: 'Nginx',
  nodejs: 'Node.js'
}

/** 章节根目录下零散文章的分组标题 */
const ROOT_GROUP_TITLE = 'Examples'

interface DocItem {
  text: string
  link: string
  timestamp: number
}

function readFrontmatter(source: string): Record<string, string> {
  if (!source.startsWith('---')) return {}
  const end = source.indexOf('\n---', 3)
  if (end === -1) return {}

  const meta: Record<string, string> = {}
  for (const line of source.slice(3, end).split(/\r?\n/)) {
    const matched = /^([A-Za-z_][\w-]*):\s*(.+)$/.exec(line)
    if (matched) meta[matched[1]] = matched[2].trim().replace(/^['"]|['"]$/g, '')
  }
  return meta
}

function readFirstHeading(source: string): string | undefined {
  let inFence = false
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.startsWith('```')) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const matched = /^#\s+(.+)$/.exec(line)
    if (matched) return matched[1].trim()
  }
  return undefined
}

function collectDocs(dir: string, linkBase: string): DocItem[] {
  const docs: DocItem[] = readdirSync(dir)
    .filter((name) => name.endsWith('.md') && name !== 'index.md')
    .map((name) => {
      const source = readFileSync(join(dir, name), 'utf8')
      const meta = readFrontmatter(source)
      const fileName = basename(name, extname(name))

      return {
        text: meta.title || readFirstHeading(source) || fileName,
        link: `${linkBase}/${fileName}`,
        timestamp: Date.parse(meta.date ?? '') || 0
      }
    })

  // 有日期的按时间倒序，同日期或没有日期的按标题排序，保证每次构建顺序稳定
  docs.sort(
    (a, b) => b.timestamp - a.timestamp || a.text.localeCompare(b.text, 'zh')
  )
  return docs
}

function buildSection(dir: string, linkBase: string): SidebarItem[] {
  const subDirs = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  // 年份目录按新旧倒序，其余目录按名称正序
  const sorted = subDirs.every((name) => /^\d{4}$/.test(name))
    ? subDirs.sort((a, b) => Number(b) - Number(a))
    : subDirs.sort((a, b) => a.localeCompare(b))

  const groups: SidebarItem[] = sorted.map((name) => ({
    text: DIR_TITLES[name] ?? name,
    collapsed: true,
    items: collectDocs(join(dir, name), `${linkBase}/${name}`)
  }))

  const rootDocs = collectDocs(dir, linkBase)
  if (rootDocs.length > 0) {
    groups.push({ text: ROOT_GROUP_TITLE, collapsed: true, items: rootDocs })
  }
  return groups
}

/**
 * 依据 src 目录结构生成侧边栏，新增文章无需再改动配置
 */
export function generateSidebar(srcDir: string): DefaultTheme.SidebarMulti {
  return {
    '/frontend/': buildSection(join(srcDir, 'frontend'), '/frontend'),
    '/backend/': buildSection(join(srcDir, 'backend'), '/backend')
  }
}
