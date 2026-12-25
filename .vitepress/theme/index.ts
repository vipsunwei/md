import { h, defineComponent } from 'vue'
import { useData } from 'vitepress'
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import './style.css'

const Layout = defineComponent({
  setup() {
    const { page } = useData()
    return () =>
      h(
        'div',
        { class: page.value.relativePath.startsWith('jianli/') ? 'resume-layout' : '' },
        [h(DefaultTheme.Layout)]
      )
  }
})

export default {
  extends: DefaultTheme,
  Layout
} satisfies Theme
