import { h, render } from 'preact'
import { preview, snippet } from './render'

const input = document.querySelector('textarea')!
const output = document.querySelector('article')!
function update() {
  render(h('pre', null, preview(input.value)), output)
}
input.oninput = update
document.querySelector('button')!.onclick = async () => {
  const html = await snippet(input.value)
  render(h('pre', null, html), output)
}
update()
