import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import './style.css'

// https://vitepress.dev/guide/custom-theme
export default {
  extends: DefaultTheme
} satisfies Theme
