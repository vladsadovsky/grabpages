import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { tooltipDirective } from './directives/tooltip'

createApp(App).directive('tooltip', tooltipDirective).mount('#app')
