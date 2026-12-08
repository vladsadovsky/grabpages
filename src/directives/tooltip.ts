import type { ObjectDirective } from 'vue'

interface TooltipState {
  text: string
  tooltip?: HTMLDivElement
  timer?: ReturnType<typeof setTimeout>
  focused: boolean
  hovered: boolean
  pointerFocus: boolean
  pointerTimer?: ReturnType<typeof setTimeout>
  describedBy?: string | null
  tooltipId: string
}

const states = new WeakMap<HTMLElement, TooltipState>()
let nextId = 0

export const tooltipDirective: ObjectDirective<HTMLElement, string> = {
  mounted(element, binding) {
    const state: TooltipState = {
      text: binding.value,
      focused: false,
      hovered: false,
      pointerFocus: false,
      describedBy: element.getAttribute('aria-describedby'),
      tooltipId: `grabpages-tooltip-${++nextId}`,
    }
    states.set(element, state)
    element.classList.add('has-tooltip')
    element.addEventListener('mouseenter', onMouseEnter)
    element.addEventListener('mouseleave', onMouseLeave)
    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('focusin', onFocusIn)
    element.addEventListener('focusout', onFocusOut)
  },
  updated(element, binding) {
    const state = states.get(element)
    if (state) {
      state.text = binding.value
      if (state.tooltip) {
        state.tooltip.textContent = binding.value
      }
    }
  },
  unmounted(element) {
    const state = states.get(element)
    if (state?.pointerTimer) {
      clearTimeout(state.pointerTimer)
    }
    hideTooltip(element)
    element.removeEventListener('mouseenter', onMouseEnter)
    element.removeEventListener('mouseleave', onMouseLeave)
    element.removeEventListener('pointerdown', onPointerDown)
    element.removeEventListener('focusin', onFocusIn)
    element.removeEventListener('focusout', onFocusOut)
    element.classList.remove('has-tooltip')
    states.delete(element)
  },
}

function onMouseEnter(event: MouseEvent): void {
  const element = event.currentTarget as HTMLElement
  const state = states.get(element)
  if (!state) return
  state.hovered = true
  state.timer = setTimeout(() => showTooltip(element), 450)
}

function onMouseLeave(event: MouseEvent): void {
  const element = event.currentTarget as HTMLElement
  const state = states.get(element)
  if (!state) return
  state.hovered = false
  hideTooltip(element, true)
}

function onPointerDown(event: PointerEvent): void {
  const element = event.currentTarget as HTMLElement
  const state = states.get(element)
  if (!state) return
  state.pointerFocus = true
  if (state.pointerTimer) {
    clearTimeout(state.pointerTimer)
  }
  hideTooltip(element)
  state.pointerTimer = setTimeout(() => {
    state.pointerFocus = false
    state.pointerTimer = undefined
  }, 500)
}

function onFocusIn(event: FocusEvent): void {
  const element = event.currentTarget as HTMLElement
  const state = states.get(element)
  if (!state) return
  state.focused = !state.pointerFocus && element.matches(':focus-visible')
  if (!state.focused) return
  showTooltip(element)
}

function onFocusOut(event: FocusEvent): void {
  const element = event.currentTarget as HTMLElement
  const state = states.get(element)
  if (!state) return
  state.focused = false
  hideTooltip(element, true)
}

function showTooltip(element: HTMLElement): void {
  const state = states.get(element)
  if (!state || (!state.hovered && !state.focused) || state.tooltip) return

  const tooltip = document.createElement('div')
  tooltip.id = state.tooltipId
  tooltip.className = 'control-tooltip'
  tooltip.role = 'tooltip'
  tooltip.textContent = state.text
  const tooltipHost = element.closest('dialog[open]') ?? document.body
  tooltipHost.appendChild(tooltip)
  state.tooltip = tooltip

  const describedBy = [state.describedBy, state.tooltipId].filter(Boolean).join(' ')
  element.setAttribute('aria-describedby', describedBy)
  element.setAttribute('aria-description', state.text)
  positionTooltip(element, tooltip)
  requestAnimationFrame(() => tooltip.classList.add('visible'))
}

function hideTooltip(element: HTMLElement, waitForFocus = false): void {
  const state = states.get(element)
  if (!state) return
  if (state.timer) {
    clearTimeout(state.timer)
    state.timer = undefined
  }
  if (waitForFocus && (state.focused || state.hovered)) return
  state.tooltip?.remove()
  state.tooltip = undefined
  if (state.describedBy) {
    element.setAttribute('aria-describedby', state.describedBy)
  } else {
    element.removeAttribute('aria-describedby')
  }
}

function positionTooltip(element: HTMLElement, tooltip: HTMLElement): void {
  const margin = 10
  const rect = element.getBoundingClientRect()
  const tooltipRect = tooltip.getBoundingClientRect()
  const centeredLeft = rect.left + (rect.width - tooltipRect.width) / 2
  const left = Math.max(margin, Math.min(centeredLeft, window.innerWidth - tooltipRect.width - margin))
  const below = rect.bottom + 8
  const top =
    below + tooltipRect.height <= window.innerHeight - margin
      ? below
      : Math.max(margin, rect.top - tooltipRect.height - 8)
  tooltip.style.left = `${left}px`
  tooltip.style.top = `${top}px`
}
