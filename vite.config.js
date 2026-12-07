import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  /*
   * 相対パスで資産を読む（`./assets/...`）。
   *  - Vercel 本番はルート配信なのでそのままでOK
   *  - Pickle ミニアプリは同じフォルダに置いた index.html と assets/ を
   *    そのまま開くため、絶対パス（`/assets/...`）だと読めない
   */
  base: './',
  plugins: [react()],
})
