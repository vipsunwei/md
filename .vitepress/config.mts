import { parseArgs } from 'node:util'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vitepress'
import { generateSidebar } from './utils/sidebar'

/** GitHub Pages 源站，未配置 VITE_SITE_URL 时作为默认站点地址的组成部分 */
const GH_ORIGIN = 'https://vipsunwei.github.io'

const srcDir = fileURLToPath(new URL('../src', import.meta.url))

/**
 * VitePress CLI 不解析 --mode，这里自行取出：
 * `vitepress build --mode=cloudflare` 会加载 .env.cloudflare（Cloudflare 部署用根路径）
 */
function resolveMode(): string {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { mode: { type: 'string' } },
    allowPositionals: true
  })
  return (
    values.mode ??
    (process.env.NODE_ENV === 'development' ? 'development' : 'production')
  )
}

const env = loadEnv(resolveMode(), process.cwd())
const base = env.VITE_PREFIX || '/md/'

// 站点完整访问地址（含子路径）：GitHub Pages 用默认值，Cloudflare 等平台用 VITE_SITE_URL 覆盖
const siteUrl = (env.VITE_SITE_URL || `${GH_ORIGIN}${base}`).replace(/\/+$/, '')
const sitemapHost = new URL(siteUrl).origin
/** 站点子路径，sitemap 的页面地址需要带上它 */
const sitemapPath = new URL(siteUrl).pathname.replace(/\/+$/, '')

const siteTitle = '我吃饱了'
const siteDescription = 'Blogs of SunWei'

// https://vitepress.dev/reference/site-config
export default defineConfig({
  base,
  srcDir,
  outDir: './md',
  title: siteTitle,
  description: siteDescription,
  cleanUrls: true,
  lastUpdated: true,
  sitemap: {
    hostname: sitemapHost,
    // VitePress 生成的 url 不含 base，这里补上站点子路径，并排除 404 页
    transformItems: (items) =>
      items
        .filter((item) => item.url !== '404')
        .map((item) => ({
          ...item,
          url: item.url
            ? `${sitemapPath}/${item.url.replace(/^\//, '')}`
            : `${sitemapPath}/`
        }))
  },
  head: [
    [
      'link',
      { rel: 'icon', type: 'image/svg+xml', href: `${base}chinese-zodiac/dragon.svg` }
    ],
    ['meta', { name: 'author', content: 'SunWei' }],
    ['meta', { name: 'theme-color', content: '#646cff' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: siteTitle }],
    ['meta', { property: 'og:description', content: siteDescription }],
    ['meta', { property: 'og:image', content: `${siteUrl}/background.jpg` }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }]
  ],
  themeConfig: {
    // https://vitepress.dev/reference/default-theme-config
    nav: [
      { text: '首页', link: '/' },
      {
        text: '前端',
        link: '/frontend/2023/vite+vue3+eslint+prettier',
        activeMatch: '/frontend/'
      },
      {
        text: '后端',
        link: '/backend/docker/docker命令',
        activeMatch: '/backend/'
      },
      { text: '简历', link: '/jianli/', activeMatch: '/jianli/' }
    ],
    sidebar: generateSidebar(srcDir),
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
          modal: {
            noResultsText: '没有找到相关内容',
            resetButtonTitle: '清除查询条件',
            footer: {
              selectText: '选择',
              navigateText: '切换',
              closeText: '关闭'
            }
          }
        }
      }
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/vipsunwei' },
      {
        icon: {
          svg: `<svg role="img" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" width="20">
        <path d="M874.666667 375.189333V746.666667a64 64 0 0 1-64 64H213.333333a64 64 0 0 1-64-64V375.189333l266.090667 225.6a149.333333 149.333333 0 0 0 193.152 0L874.666667 375.189333zM810.666667 213.333333a64.789333 64.789333 0 0 1 22.826666 4.181334 63.616 63.616 0 0 1 26.794667 19.413333 64.32 64.32 0 0 1 9.344 15.466667c2.773333 6.570667 4.48 13.696 4.906667 21.184L874.666667 277.333333v21.333334L553.536 572.586667a64 64 0 0 1-79.893333 2.538666l-3.178667-2.56L149.333333 298.666667v-21.333334a63.786667 63.786667 0 0 1 35.136-57.130666A63.872 63.872 0 0 1 213.333333 213.333333h597.333334z" ></path>
        </svg>`
        },
        link: 'mailto:908241555@qq.com'
      }
    ]
  },
  markdown: {
    lineNumbers: true
  },
  vite: {
    server: { host: true, open: true }
  }
})
