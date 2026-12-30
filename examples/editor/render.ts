import { marked } from 'marked'

export function preview(source: string) {
  return marked.parse(source, { async: false })
}
export async function snippet(source: string) {
  const { colorize } = await import('./highlight')
  return colorize(source)
}
