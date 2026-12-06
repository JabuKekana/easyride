import type { PayfastCheckout } from './types'

export function submitPayfast(checkout: PayfastCheckout) {
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = checkout.process_url
  form.hidden = true
  for (const [name, value] of Object.entries(checkout.fields)) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }
  document.body.appendChild(form)
  form.submit()
}
