import {defineConfig,mergeConfig} from 'vite'
import common from './vite.config.js'

// Separate target: never write to website dist or run the SEO generator.
export default defineConfig(mergeConfig(common,{
  base:'/',
  define:{'import.meta.env.VITE_API_URL':JSON.stringify('/api')},
  build:{outDir:'../android-professionals/app/build/generated/local/web',emptyOutDir:true,
    target:'chrome110',sourcemap:false},
  plugins:[{name:'local-shell',transformIndexHtml(html){
    return html.replace(/<link[^>]+rel="preconnect"[^>]*>/g,'')
      .replace("script-src 'self' https://accounts.google.com/gsi/client","script-src 'self'")
  }}]
}))
